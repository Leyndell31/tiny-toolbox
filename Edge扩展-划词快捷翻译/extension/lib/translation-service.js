import {
  detectTargetLanguage,
  findEnglishWord,
  isTranslatableText,
  MAX_TEXT_LENGTH,
  normalizeText,
  textLength
} from './text.js';
import { hasCredentials, PROVIDERS } from './settings.js';
import { TranslateError, errorPayload } from './errors.js';
import { lookupInDictionary } from './dictionary.js';
import { lookupInCedict } from './cedict.js';
import { volcengineTranslate } from './volcengine.js';
import { baiduTranslate } from './baidu.js';

const MAX_CACHE_ENTRIES = 150;

const TRANSLATORS = Object.freeze({
  volcengine: volcengineTranslate,
  baidu: baiduTranslate
});

function providerLabel(provider) {
  return PROVIDERS[provider] || '在线翻译源';
}

function enabledProviderList(settings) {
  const enabled = Array.isArray(settings?.enabledProviders)
    ? settings.enabledProviders.filter((provider) => TRANSLATORS[provider])
    : [];
  if (!Array.isArray(settings?.enabledProviders) && TRANSLATORS[settings?.provider]) {
    enabled.push(settings.provider);
  }
  return [...new Set(enabled)];
}

function missingCredentials(enabled = []) {
  const providers = enabled.filter((provider) => TRANSLATORS[provider]);
  const message = providers.length
    ? `还没有配置可用的在线翻译源：已启用的（${providers.map(providerLabel).join('、')}）凭据还没填完整。请打开扩展设置填写后再翻译。`
    : '还没有配置可用的在线翻译源：还没有启用在线翻译源。请打开扩展设置，至少启用一个并填好凭据后再翻译。';
  return new TranslateError('NO_CREDENTIALS', message, {
    provider: providers.length === 1 ? providers[0] : null
  });
}

function allProvidersFailed(attempts) {
  if (attempts.length === 1) return attempts[0].error;
  const summary = attempts
    .map(({ provider, error }) => `${providerLabel(provider)}：${error?.message || '未知错误'}`)
    .join('；');
  const detail = attempts
    .map(({ provider, error }) => {
      const code = error?.code || 'UNKNOWN';
      return `${provider}: ${code}${error?.detail ? ` (${error.detail})` : ''}`;
    })
    .join(' | ');
  return new TranslateError('ALL_PROVIDERS_FAILED', `已启用的在线翻译源都没有成功。${summary}`, {
    detail: detail.slice(0, 500)
  });
}

/**
 * Translation orchestration, independent from chrome.* APIs so it can be
 * tested in Node with an injected dictionary loader and fetch implementation.
 *
 * Enabled, configured online sources are queried concurrently and every
 * successful translation (and every per-provider failure) is returned so the
 * popup/overlay can show them together. There is no primary/backup order.
 */
export function createTranslationService({
  loadDictionary,
  loadCedict,
  fetchImpl = (...args) => fetch(...args)
} = {}) {
  const cache = new Map();

  function remember(key, value) {
    if (cache.has(key)) cache.delete(key);
    cache.set(key, value);
    while (cache.size > MAX_CACHE_ENTRIES) {
      cache.delete(cache.keys().next().value);
    }
  }

  async function translateAll(providers, text, settings, target) {
    const outcomes = await Promise.all(
      providers.map(async (provider) => {
        try {
          const result = await TRANSLATORS[provider](text, settings, { fetchImpl, target });
          return { provider, result };
        } catch (error) {
          return { provider, error };
        }
      })
    );
    const translations = outcomes.filter((item) => item.result).map((item) => item.result);
    const errors = outcomes
      .filter((item) => item.error)
      .map((item) => ({ ...errorPayload(item.error), provider: item.error?.provider || item.provider }));
    const attempts = outcomes
      .filter((item) => item.error)
      .map((item) => ({ provider: item.provider, error: item.error }));
    return { translations, errors, attempts };
  }

  function multiTranslationResult(text, target, translations, errors) {
    const first = translations[0] || {};
    return {
      kind: 'multi',
      source: 'multi',
      query: text,
      targetLanguage: target,
      translations,
      errors,
      translation: first.translation || first.translatedText || '',
      translatedText: first.translatedText || first.translation || '',
      detectedLanguage: first.detectedLanguage || null
    };
  }

  async function translate(rawText, settings) {
    const text = normalizeText(rawText);
    if (!text) {
      throw new TranslateError('EMPTY', '请先选中或输入要翻译的内容。');
    }
    if (textLength(text) > MAX_TEXT_LENGTH) {
      throw new TranslateError('TOO_LONG', `内容有点长，请控制在 ${MAX_TEXT_LENGTH} 个字符以内。`);
    }
    if (!isTranslatableText(text)) {
      throw new TranslateError('UNSUPPORTED_TEXT', '没有检测到可翻译的文字。');
    }

    const enabled = enabledProviderList(settings);
    const candidates = enabled.filter((provider) => hasCredentials(settings, provider));
    // Direction is chosen automatically: Chinese (Han) -> English; everything else -> Chinese.
    const target = detectTargetLanguage(text);
    // Key by the usable provider set, so enabling/disabling sources or adding
    // credentials never serves a result produced for a different set.
    const resultKey = `${candidates.join('+') || 'none'}|${target}|${text}`;
    if (cache.has(resultKey)) return cache.get(resultKey);

    // 1) Dictionary lookup for English single words (English -> Chinese only).
    let dictionaryResult = null;
    const english = target === 'zh' ? findEnglishWord(text) : null;
    if (english) {
      const localKey = `local|${english.key}`;
      if (cache.has(localKey)) {
        dictionaryResult = cache.get(localKey);
      } else if (typeof loadDictionary === 'function') {
        try {
          const downloaded = await loadDictionary();
          const local = lookupInDictionary(downloaded, text);
          if (local) {
            remember(localKey, local);
            dictionaryResult = local;
          }
        } catch (error) {
          // The offline dictionary is an optimization; online sources may still work.
          console.warn('[划词快捷翻译] ECDICT 词典加载失败：', error?.message || error);
        }
      }
    }

    // 2) Chinese -> English dictionary lookup: CC-CEDICT (CC BY-SA 4.0).
    // Exact simplified/traditional headwords only; missing entries still go online.
    if (target === 'en' && typeof loadCedict === 'function') {
      try {
        const downloadedCedict = await loadCedict();
        dictionaryResult = lookupInCedict(downloadedCedict, text);
      } catch (error) {
        console.warn('[划词快捷翻译] CC-CEDICT 词典加载失败：', error?.message || error);
      }
    }

    // 3) Query every enabled+configured online source in parallel. Each source's
    // translation (or error) is kept separately for simultaneous display.
    let onlineTranslations = [];
    let onlineErrors = [];
    let attempts = [];
    if (candidates.length) {
      const outcome = await translateAll(candidates, text, settings, target);
      onlineTranslations = outcome.translations;
      onlineErrors = outcome.errors;
      attempts = outcome.attempts;
      if (!onlineTranslations.length) {
        const error = allProvidersFailed(attempts);
        if (!dictionaryResult) throw error;
      }
    } else {
      const error = missingCredentials(enabled);
      if (!dictionaryResult) throw error;
      onlineErrors = [errorPayload(error)];
    }

    if (dictionaryResult) {
      const summaryError =
        onlineTranslations.length === 0
          ? candidates.length
            ? errorPayload(allProvidersFailed(attempts))
            : errorPayload(missingCredentials(enabled))
          : null;
      const combined = {
        kind: 'combined',
        source: 'combined',
        query: text,
        headword: dictionaryResult.headword || dictionaryResult.query || text,
        phonetic: dictionaryResult.phonetic || '',
        lemma: dictionaryResult.lemma || '',
        senses: Array.isArray(dictionaryResult.senses) ? dictionaryResult.senses : [],
        dictionary: dictionaryResult,
        onlineTranslations,
        onlineErrors,
        // Single-provider compatibility fields. New UI uses the arrays above.
        onlineTranslation: onlineTranslations[0] || null,
        translationError: summaryError,
        // Top-level translation/translatedText are used by the popup copy button.
        translation: onlineTranslations.length
          ? onlineTranslations[0].translation || onlineTranslations[0].translatedText || ''
          : dictionaryResult.translation || '',
        translatedText: onlineTranslations[0]?.translatedText || '',
        targetLanguage: target
      };
      // Cache only complete successes: a partial result/failure should retry the failed source next time.
      if (onlineTranslations.length && onlineTranslations.length === candidates.length) {
        remember(resultKey, combined);
      }
      return combined;
    }

    if (onlineTranslations.length) {
      const result =
        candidates.length === 1 && !onlineErrors.length
          ? onlineTranslations[0]
          : multiTranslationResult(text, target, onlineTranslations, onlineErrors);
      if (onlineTranslations.length === candidates.length) remember(resultKey, result);
      return result;
    }
    throw allProvidersFailed(attempts);
  }

  /** Fixed test phrase, bypasses the local dictionary and the cache. */
  async function testProvider(settings, text = 'Hello', target = 'zh') {
    const enabled = enabledProviderList(settings);
    const candidates = enabled.filter((provider) => hasCredentials(settings, provider));
    if (!candidates.length) throw missingCredentials(enabled);
    const outcome = await translateAll(candidates, text, settings, target);
    if (!outcome.translations.length) throw allProvidersFailed(outcome.attempts);
    if (candidates.length === 1 && !outcome.errors.length) return outcome.translations[0];
    return multiTranslationResult(text, target, outcome.translations, outcome.errors);
  }

  return {
    translate,
    testProvider,
    clearCache: () => cache.clear()
  };
}
