/**
 * Pure helpers for the browser's built-in SpeechSynthesis read-aloud feature.
 * No network requests, no API keys: the browser uses voices installed locally.
 */

const REGION_BY_LANGUAGE = Object.freeze({
  en: 'en-US',
  zh: 'zh-CN',
  ja: 'ja-JP',
  ko: 'ko-KR',
  de: 'de-DE',
  fr: 'fr-FR',
  es: 'es-ES',
  ru: 'ru-RU',
  it: 'it-IT',
  pt: 'pt-BR',
  ar: 'ar-SA',
  th: 'th-TH',
  vi: 'vi-VN',
  id: 'id-ID',
  nl: 'nl-NL',
  pl: 'pl-PL',
  tr: 'tr-TR',
  uk: 'uk-UA',
  hi: 'hi-IN'
});

/** A rough script-based language guess, only used when the provider gave no detected language. */
export function guessSpeechLang(text) {
  const value = String(text || '');
  if (/[\u3040-\u30ff\u31f0-\u31ff]/u.test(value)) return 'ja-JP';
  if (/[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/u.test(value)) return 'ko-KR';
  if (/\p{Script=Han}/u.test(value)) return 'zh-CN';
  if (/[\u0400-\u04ff]/u.test(value)) return 'ru-RU';
  if (/[\u0600-\u06ff]/u.test(value)) return 'ar-SA';
  return 'en-US';
}

/** Normalize a provider language code to a BCP-47 tag that a speech voice can match. */
export function normalizeSpeechLang(code, fallback = 'en-US') {
  const raw = String(code || '').trim();
  if (!raw) return fallback;
  const lower = raw.toLowerCase();
// Providers may return zh-Hans/zh-Hant or bare two-letter language codes.
  if (lower.startsWith('zh')) return 'zh-CN';
  const base = lower.split('-')[0];
  if (REGION_BY_LANGUAGE[base] && !lower.includes('-')) return REGION_BY_LANGUAGE[base];
  if (/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(raw)) return raw;
  return REGION_BY_LANGUAGE[base] || fallback;
}

/**
 * Decide what buttons to render and what each one reads.
 *
 * - Dictionary cards: one "word" entry for the English headword.
 * - Translation cards: a "source" entry after the original text and a "target"
 *   entry after the translation. Source/target use their own language voices.
 */
export function getSpeechEntries(result) {
  if (!result || typeof result !== 'object') return [];

  if (result.kind === 'combined') {
    const dictionary = result.dictionary && typeof result.dictionary === 'object' ? result.dictionary : {};
    const entries = [];
    const word = String(dictionary.headword || result.headword || result.query || '').trim();
    if (word) {
      entries.push(
        dictionary.kind === 'cedict'
          ? { role: 'word', text: word, lang: 'zh-CN', label: '朗读原文' }
          : { role: 'word', text: word, lang: 'en-US', label: '朗读单词' }
      );
    }
    const translations = Array.isArray(result.onlineTranslations)
      ? result.onlineTranslations
      : result.onlineTranslation
        ? [result.onlineTranslation]
        : [];
    for (const online of translations) {
      const onlineText = String(online?.translatedText || online?.translation || '').trim();
      if (!online || !onlineText) continue;
      const lang = online.targetLanguage
        ? normalizeSpeechLang(online.targetLanguage, guessSpeechLang(onlineText))
        : guessSpeechLang(onlineText);
      entries.push({ role: 'target', text: onlineText, lang, label: '朗读译文', provider: online.source || '' });
    }
    return entries;
  }

  if (result.kind === 'dictionary') {
    const word = String(result.headword || result.query || '').trim();
    if (!word) return [];
    return [{ role: 'word', text: word, lang: 'en-US', label: '朗读单词' }];
  }

  const entries = [];
  const sourceText = String(result.query || '').trim();
  if (sourceText) {
    entries.push({
      role: 'source',
      text: sourceText,
      lang: normalizeSpeechLang(result.detectedLanguage, guessSpeechLang(sourceText)),
      label: '朗读原文'
    });
  }

  if (Array.isArray(result.translations)) {
    for (const translation of result.translations) {
      const targetText = String(translation?.translatedText || translation?.translation || '').trim();
      if (!targetText) continue;
      const lang = translation.targetLanguage
        ? normalizeSpeechLang(translation.targetLanguage, guessSpeechLang(targetText))
        : guessSpeechLang(targetText);
      entries.push({ role: 'target', text: targetText, lang, label: '朗读译文', provider: translation.source || '' });
    }
  } else {
    const targetText = String(result.translatedText || result.translation || '').trim();
    if (targetText) {
      const lang = result.targetLanguage
        ? normalizeSpeechLang(result.targetLanguage, guessSpeechLang(targetText))
        : guessSpeechLang(targetText);
      entries.push({ role: 'target', text: targetText, lang, label: '朗读译文', provider: result.source || '' });
    }
  }
  return entries;
}

function baseLanguage(lang) {
  return String(lang || '').toLowerCase().split('-')[0];
}

/** List installed voices whose primary language matches (en -> en-US, en-GB, ...). */
export function voicesForLanguage(voices, lang) {
  if (!Array.isArray(voices)) return [];
  const base = baseLanguage(lang);
  return voices
    .filter((voice) => baseLanguage(voice?.lang) === base)
    .slice()
    .sort((a, b) => Number(Boolean(b?.default)) - Number(Boolean(a?.default)) || String(a?.name || '').localeCompare(String(b?.name || '')));
}

/** Which saved preference applies to a speech language tag. */
export function preferredVoiceFor(lang, speech) {
  const base = baseLanguage(lang);
  if (base === 'en') return speech?.englishVoice || '';
  if (base === 'zh') return speech?.chineseVoice || '';
  return '';
}

/**
 * Pick the user's saved voice for this language when it is still installed;
 * otherwise fall back to an exact language voice, then any voice for the same
 * base language. `preferred` is a SpeechSynthesisVoice voiceURI or name.
 */
export function pickVoice(voices, lang, preferred = '') {
  if (!Array.isArray(voices) || !voices.length) return null;
  const wanted = String(lang || '').toLowerCase();
  const base = baseLanguage(wanted);

  if (preferred) {
    const chosen = voices.find((voice) => {
      const matches = voice?.voiceURI === preferred || voice?.name === preferred;
      return matches && baseLanguage(voice?.lang) === base;
    });
    if (chosen) return chosen;
  }

  const exact = voices.find((voice) => String(voice?.lang || '').toLowerCase() === wanted);
  if (exact) return exact;

  const sameBase = voices.find((voice) => String(voice?.lang || '').toLowerCase().split('-')[0] === base);
  return sameBase || null;
}
