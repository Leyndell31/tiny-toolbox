import { normalizeText } from './lib/text.js';
import { hasCredentials, loadSettings, mergeSettings } from './lib/settings.js';
import { getSpeechEntries, pickVoice, preferredVoiceFor } from './lib/speech.js';

const SOURCE_LABELS = {
  local: 'ECDICT 离线词典',
  volcengine: '火山引擎文本翻译',
  baidu: '百度翻译'
};

const form = document.getElementById('translate-form');
const input = document.getElementById('translate-input');
const button = document.getElementById('translate-button');
const resultRegion = document.getElementById('result-region');
const resultSource = document.getElementById('result-source');
const resultContent = document.getElementById('result-content');
const copyButton = document.getElementById('copy-button');
const setupHint = document.getElementById('setup-hint');

let seq = 0;
let lastResult = null;
let copyTimer = 0;
let activeSpeechButton = null;
let speechToken = 0;
let speechPreferences = { englishVoice: '', chineseVoice: '' };

const SPEAK_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">'
  + '<path d="M4 9.4h3.4L12 5.5v13l-4.6-3.9H4z" fill="currentColor"/>'
  + '<path d="M15.2 8.6a4.9 4.9 0 0 1 0 6.8M17.8 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'
  + '</svg>';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function openOptions() {
  Promise.resolve(chrome.runtime.openOptionsPage()).catch(() => {});
}

function refreshSetupHint(settings) {
  const configured = settings.enabledProviders.some((provider) => hasCredentials(settings, provider));
  setupHint.hidden = configured;
  setupHint.replaceChildren();
  if (configured) return;

  setupHint.appendChild(
    document.createTextNode('尚未配置在线翻译源。英汉/汉英词典仍可离线查词；在线对照、句子翻译需要 ')
  );
  const buttonNode = el('button', '', '去设置');
  buttonNode.type = 'button';
  buttonNode.addEventListener('click', openOptions);
  setupHint.appendChild(buttonNode);
  setupHint.appendChild(document.createTextNode('。'));
}

function syncButton() {
  button.disabled = normalizeText(input.value) === '';
}

function autoGrow() {
  input.style.height = 'auto';
  input.style.height = `${Math.min(Math.max(input.scrollHeight, 38), 116)}px`;
}

function resetCopyLabel() {
  clearTimeout(copyTimer);
  copyTimer = 0;
  copyButton.textContent = '复制';
}

function updateSpeechButton(button, speaking) {
  if (!button) return;
  const label = speaking ? '停止朗读' : button.dataset.speechLabel || '朗读';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-pressed', speaking ? 'true' : 'false');
  button.classList.toggle('is-speaking', speaking);
}

/** Stop browser speech and reset the button that started it. */
function cancelSpeech() {
  speechToken += 1;
  try {
    window.speechSynthesis?.cancel();
  } catch {
    // speechSynthesis can be unavailable in a stripped-down browser.
  }
  if (activeSpeechButton) updateSpeechButton(activeSpeechButton, false);
  activeSpeechButton = null;
}

function createSpeechButton(spec) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'speak-button';
  button.dataset.role = spec.role;
  button.dataset.lang = spec.lang;
  if (spec.provider) button.dataset.provider = spec.provider;
  button.dataset.speechLabel = spec.label;
  button.title = spec.label;
  button.setAttribute('aria-label', spec.label);
  button.setAttribute('aria-pressed', 'false');
  button.innerHTML = SPEAK_ICON;
  button.addEventListener('click', () => toggleSpeech(button, spec));
  return button;
}

function toggleSpeech(button, spec) {
  const synth = window.speechSynthesis;
  const Utterance = window.SpeechSynthesisUtterance;
  if (!synth || typeof Utterance !== 'function') {
    button.title = '当前浏览器不支持语音朗读';
    button.setAttribute('aria-label', '当前浏览器不支持语音朗读');
    return;
  }

  // Clicking the active speaker again stops it.
  if (activeSpeechButton === button) {
    cancelSpeech();
    return;
  }

  // Starting another source/translation read-aloud stops the previous one.
  if (activeSpeechButton) updateSpeechButton(activeSpeechButton, false);
  const token = ++speechToken;
  try {
    synth.cancel(); // clear any leftover utterance from another page/result
  } catch {
    // ignore
  }
  activeSpeechButton = button;

  const utterance = new Utterance(spec.text);
  utterance.lang = spec.lang;
  utterance.rate = 1;
  const voice = pickVoice(
    typeof synth.getVoices === 'function' ? synth.getVoices() : [],
    spec.lang,
    preferredVoiceFor(spec.lang, speechPreferences)
  );
  if (voice) utterance.voice = voice;

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    if (token !== speechToken) return;
    updateSpeechButton(button, false);
    if (activeSpeechButton === button) {
      activeSpeechButton = null;
    }
  };
  utterance.onend = finish;
  utterance.onerror = finish;

  try {
    synth.speak(utterance);
  } catch {
    finish();
    return;
  }
  updateSpeechButton(button, true);
}

function showLoading() {
  cancelSpeech();
  lastResult = null;
  resultRegion.hidden = false;
  resultSource.textContent = '正在翻译…';
  copyButton.hidden = true;
  resultContent.replaceChildren();
  const row = el('div', 'loading');
  row.appendChild(el('span', 'spinner'));
  row.appendChild(el('span', '', '正在翻译，请稍候'));
  resultContent.appendChild(row);
}

function showError(error) {
  cancelSpeech();
  lastResult = null;
  resultRegion.hidden = false;
  resultSource.textContent = '翻译未完成';
  copyButton.hidden = true;
  resultContent.replaceChildren();

  const box = el('div', 'error');
  box.appendChild(el('div', '', error?.message || '翻译失败，请稍后再试。'));
  if (error?.detail) box.appendChild(el('div', 'error-detail', error.detail));

  if (['NO_CREDENTIALS', 'AUTH', 'BAD_REQUEST', 'UNSUPPORTED_TEXT', 'ALL_PROVIDERS_FAILED'].includes(error?.code)) {
    const actions = el('div', 'error-actions');
    const action = el('button', 'link-button', '打开设置');
    action.type = 'button';
    action.addEventListener('click', openOptions);
    actions.appendChild(action);
    box.appendChild(actions);
  }
  resultContent.appendChild(box);
}

function appendDictionary(result, container, entries = []) {
  const row = el('div', 'word-row');
  row.appendChild(el('span', 'headword', result.headword || result.query));
  const wordEntry = entries.find((entry) => entry.role === 'word');
  if (wordEntry) row.appendChild(createSpeechButton(wordEntry));
  if (result.phonetic) row.appendChild(el('span', 'phonetic', result.phonetic));
  container.appendChild(row);
  if (result.lemma) container.appendChild(el('div', 'lemma', `原形：${result.lemma}`));

  const list = el('ul', 'senses');
  for (const sense of result.senses || []) {
    const item = el('li', 'sense');
    if (sense.pos) item.appendChild(el('span', 'pos', sense.pos));
    const def = el('span', 'def', sense.text);
    if (sense.alternatives?.length) {
      def.appendChild(el('span', 'alts', `近义/相关：${sense.alternatives.join('、')}`));
    }
    item.appendChild(def);
    list.appendChild(item);
  }
  container.appendChild(list);
}

function appendCedictDictionary(dictionary, container, entries = []) {
  const headword = String(dictionary.headword || dictionary.query || '').trim();
  if (headword) {
    const row = el('div', 'word-row');
    row.appendChild(el('span', 'headword', headword));
    const wordEntry = entries.find((entry) => entry.role === 'word');
    if (wordEntry) row.appendChild(createSpeechButton(wordEntry));
    container.appendChild(row);
  }
  const blocks = Array.isArray(dictionary.entries) ? dictionary.entries : [];
  for (const item of blocks) {
    const block = el('div', 'cedict-entry');
    if (item.pinyin) block.appendChild(el('div', 'cedict-pinyin', item.pinyin));
    const list = el('ul', 'cedict-definitions');
    for (const definition of item.definitions || []) {
      list.appendChild(el('li', 'cedict-definition', definition));
    }
    block.appendChild(list);
    container.appendChild(block);
  }
}

function onlineCollections(result) {
  const translations = Array.isArray(result.translations)
    ? result.translations
    : Array.isArray(result.onlineTranslations)
      ? result.onlineTranslations
      : result.onlineTranslation
        ? [result.onlineTranslation]
        : [];
  const errors = Array.isArray(result.errors)
    ? result.errors
    : Array.isArray(result.onlineErrors)
      ? result.onlineErrors
      : result.translationError
        ? [result.translationError]
        : [];
  return { translations, errors };
}

function onlineLabelForSummary(translations, errors) {
  const parts = translations.map((item) => SOURCE_LABELS[item.source] || '在线翻译');
  for (const error of errors) {
    parts.push(error?.provider ? `${SOURCE_LABELS[error.provider] || '在线翻译'}未完成` : '在线翻译未完成');
  }
  return parts.length ? parts.join(' + ') : '在线翻译未完成';
}

function sourceLabelForResult(result) {
  if (result.kind === 'combined') {
    const dictionaryLabel = result.dictionary?.kind === 'cedict' ? 'CC-CEDICT 词典' : 'ECDICT 离线词典';
    const { translations, errors } = onlineCollections(result);
    return translations.length
      ? `${dictionaryLabel} + ${onlineLabelForSummary(translations, errors)}`
      : `${dictionaryLabel} · 在线翻译未完成`;
  }
  if (result.kind === 'multi') {
    // A multi result may have one success and one per-provider error.
    const { translations, errors } = onlineCollections(result);
    return onlineLabelForSummary(translations, errors);
  }
  return SOURCE_LABELS[result.source] || '翻译结果';
}

function appendOnlineTranslation(result, container, entries) {
  const { translations, errors } = onlineCollections(result);
  const targetEntries = entries.filter((entry) => entry.role === 'target');

  translations.forEach((online, index) => {
    const panel = el('div', 'online-panel');
    panel.dataset.provider = online.source || '';
    panel.appendChild(el('div', 'online-label', `在线翻译 · ${SOURCE_LABELS[online.source] || '在线翻译'}`));
    const text = el('div', 'online-text', online.translatedText || online.translation || '');
    const targetEntry = targetEntries[index];
    if (targetEntry) text.appendChild(createSpeechButton(targetEntry));
    panel.appendChild(text);
    container.appendChild(panel);
  });

  for (const error of errors) {
    const panel = el('div', 'online-panel online-panel-error');
    if (error?.provider) panel.dataset.provider = error.provider;
    const label = error?.provider
      ? `${SOURCE_LABELS[error.provider] || '在线翻译'} · 翻译未完成`
      : '在线翻译未完成';
    panel.appendChild(el('div', 'online-label', label));
    panel.appendChild(el('div', 'online-error', error?.message || '在线翻译暂时不可用。'));
    if (error?.detail) panel.appendChild(el('div', 'online-error-detail', error.detail));
    if (['NO_CREDENTIALS', 'AUTH', 'BAD_REQUEST', 'UNSUPPORTED_TEXT', 'ALL_PROVIDERS_FAILED'].includes(error?.code)) {
      const action = el('button', 'link-button', '去设置');
      action.type = 'button';
      action.addEventListener('click', openOptions);
      panel.appendChild(action);
    }
    container.appendChild(panel);
  }
}

function showResult(result) {
  cancelSpeech();
  lastResult = result;
  resetCopyLabel();
  copyButton.hidden = false;
  resultRegion.hidden = false;
  resultSource.textContent = sourceLabelForResult(result);
  resultContent.replaceChildren();
  resultContent.scrollTop = 0;
  const entries = getSpeechEntries(result);

  if (result.kind === 'combined') {
    const dictionary = result.dictionary || result;
    if (dictionary.kind === 'cedict') appendCedictDictionary(dictionary, resultContent, entries);
    else appendDictionary(dictionary, resultContent, entries);
    appendOnlineTranslation(result, resultContent, entries);
  } else if (result.kind === 'multi') {
    const sourceEntry = entries.find((entry) => entry.role === 'source');
    const sourceLine = el('p', 'source-preview');
    sourceLine.appendChild(el('span', 'source-text', result.query));
    if (sourceEntry) sourceLine.appendChild(createSpeechButton(sourceEntry));
    resultContent.appendChild(sourceLine);
    appendOnlineTranslation(result, resultContent, entries);
  } else if (result.kind === 'dictionary') {
    appendDictionary(result, resultContent, entries);
  } else {
    const sourceEntry = entries.find((entry) => entry.role === 'source');
    const targetEntry = entries.find((entry) => entry.role === 'target');
    if (result.query && result.query !== result.translatedText) {
      const sourceLine = el('p', 'source-preview');
      sourceLine.appendChild(el('span', 'source-text', result.query));
      if (sourceEntry) sourceLine.appendChild(createSpeechButton(sourceEntry));
      resultContent.appendChild(sourceLine);
    }
    const translation = el('div', 'translation', result.translatedText || result.translation || '');
    if (targetEntry) translation.appendChild(createSpeechButton(targetEntry));
    resultContent.appendChild(translation);
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for browsers/profiles where the async clipboard is unavailable.
  }
  const helper = document.createElement('textarea');
  helper.value = text;
  helper.setAttribute('readonly', '');
  helper.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
  document.body.appendChild(helper);
  helper.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  helper.remove();
  return ok;
}

async function submit() {
  const text = normalizeText(input.value);
  if (!text) {
    input.focus({ preventScroll: true });
    return;
  }
  if (text !== input.value) {
    input.value = text;
    autoGrow();
    syncButton();
  }

  const current = ++seq;
  showLoading();

  let response;
  try {
    response = await chrome.runtime.sendMessage({ type: 'translate', text, origin: 'popup' });
  } catch {
    response = { ok: false, error: { message: '扩展后台暂时不可用，请重新加载扩展后再试。' } };
  }
  if (current !== seq) return;

  if (response?.ok) showResult(response.result);
  else showError(response?.error);
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  submit();
});

input.addEventListener('input', () => {
  syncButton();
  autoGrow();
});

input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault();
    form.requestSubmit();
  }
});

copyButton.addEventListener('click', async () => {
  if (!lastResult) return;
  clearTimeout(copyTimer);
  const ok = await copyText(lastResult.translation || '');
  copyButton.textContent = ok ? '已复制' : '复制失败';
  copyTimer = setTimeout(resetCopyLabel, 1400);
});

window.addEventListener('pagehide', () => {
  // Popup content is intentionally session-only: when the popup closes, clear
  // the input/result and ignore any in-flight response so a later open starts empty.
  seq += 1;
  cancelSpeech();
  input.value = '';
  lastResult = null;
  resultRegion.hidden = true;
  resultSource.textContent = '';
  resultContent.replaceChildren();
  copyButton.hidden = true;
  resetCopyLabel();
});

document.getElementById('open-options').addEventListener('click', openOptions);
document.getElementById('open-options-footer').addEventListener('click', openOptions);

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.settings) {
    const next = mergeSettings(changes.settings.newValue);
    speechPreferences = next.speech;
    refreshSetupHint(next);
  }
});

async function init() {
  try {
    const settings = await loadSettings();
    speechPreferences = settings.speech;
    refreshSetupHint(settings);
  } catch (error) {
    console.warn('[划词快捷翻译] 初始化弹窗失败：', error?.message || error);
  }
  // Remove state left by older versions; the popup no longer restores past input/results.
  try {
    await chrome.storage.session.remove('lastPopupState');
  } catch {
    // Optional cleanup only.
  }

  input.value = '';
  syncButton();
  autoGrow();
  input.focus({ preventScroll: true });
  input.setSelectionRange(0, 0);
}

init();
