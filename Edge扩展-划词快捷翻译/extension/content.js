(() => {
  'use strict';

  // Avoid double injection if the extension is reloaded while tabs stay open.
  if (globalThis.__HUACI_QUICK_TRANSLATE_CONTENT__) return;
  globalThis.__HUACI_QUICK_TRANSLATE_CONTENT__ = true;

  const HOST_ID = 'huaci-quick-translate-root';
  const SOURCE_LABELS = {
    local: 'ECDICT 离线词典',
    volcengine: '火山引擎文本翻译',
    baidu: '百度翻译'
  };

  let host = null;
  let shadow = null;
  let panel = null;
  let anchor = null;
  let lastSelectionRect = null;
  let requestSeq = 0;
  let activeSpeechButton = null;
  let speechToken = 0;
  let speechPreferences = { englishVoice: '', chineseVoice: '' };

  /* ------------------------------------------------------------------ text */

  function normalizeText(value) {
    if (typeof value !== 'string') return '';
    return value
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/[\u00a0\u2007\u202f]/g, ' ')
      .replace(/[ \t\f\v]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /* ------------------------------------------------------ read aloud helpers */

  const REGION_BY_LANGUAGE = {
    en: 'en-US', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', de: 'de-DE', fr: 'fr-FR',
    es: 'es-ES', ru: 'ru-RU', it: 'it-IT', pt: 'pt-BR', ar: 'ar-SA', th: 'th-TH',
    vi: 'vi-VN', id: 'id-ID', nl: 'nl-NL', pl: 'pl-PL', tr: 'tr-TR', uk: 'uk-UA', hi: 'hi-IN'
  };

  function guessSpeechLang(text) {
    const value = String(text || '');
    if (/[\u3040-\u30ff\u31f0-\u31ff]/u.test(value)) return 'ja-JP';
    if (/[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/u.test(value)) return 'ko-KR';
    if (/\p{Script=Han}/u.test(value)) return 'zh-CN';
    if (/[\u0400-\u04ff]/u.test(value)) return 'ru-RU';
    if (/[\u0600-\u06ff]/u.test(value)) return 'ar-SA';
    return 'en-US';
  }

  function normalizeSpeechLang(code, fallback = 'en-US') {
    const raw = String(code || '').trim();
    if (!raw) return fallback;
    const lower = raw.toLowerCase();
    if (lower.startsWith('zh')) return 'zh-CN';
    const base = lower.split('-')[0];
    if (REGION_BY_LANGUAGE[base] && !lower.includes('-')) return REGION_BY_LANGUAGE[base];
    if (/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(raw)) return raw;
    return REGION_BY_LANGUAGE[base] || fallback;
  }

  function getSpeechEntries(result) {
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
      return word ? [{ role: 'word', text: word, lang: 'en-US', label: '朗读单词' }] : [];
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

  function preferredVoiceFor(lang, speech) {
    const base = String(lang || '').toLowerCase().split('-')[0];
    if (base === 'en') return speech?.englishVoice || '';
    if (base === 'zh') return speech?.chineseVoice || '';
    return '';
  }

  function pickVoice(voices, lang, preferred = '') {
    if (!Array.isArray(voices) || !voices.length) return null;
    const wanted = String(lang || '').toLowerCase();
    const base = wanted.split('-')[0];
    if (preferred) {
      const chosen = voices.find((voice) => {
        const matches = voice?.voiceURI === preferred || voice?.name === preferred;
        return matches && String(voice?.lang || '').toLowerCase().split('-')[0] === base;
      });
      if (chosen) return chosen;
    }
    const exact = voices.find((voice) => String(voice?.lang || '').toLowerCase() === wanted);
    if (exact) return exact;
    return voices.find((voice) => String(voice?.lang || '').toLowerCase().split('-')[0] === base) || null;
  }

  /* ---------------------------------------------------------------- styling */

  const STYLES = `
    :host { all: initial; }
    .panel, .panel * { box-sizing: border-box; }
    .panel {
      --bg: #ffffff;
      --bg-soft: #f5f8fc;
      --ink: #182230;
      --muted: #687587;
      --line: #dbe3ee;
      --line-soft: #edf1f7;
      --accent: #2563d9;
      --accent-soft: #eaf1ff;
      --danger: #b83a36;
      --danger-bg: #fff3f1;
      --shadow: 0 14px 36px rgba(20, 38, 70, .18), 0 2px 7px rgba(20, 38, 70, .08);
      position: fixed;
      left: 12px;
      top: 12px;
      width: min(364px, calc(100vw - 24px));
      max-height: min(420px, calc(100vh - 24px));
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border: 1px solid var(--line);
      border-radius: 14px;
      background: var(--bg);
      color: var(--ink);
      box-shadow: var(--shadow);
      font-family: "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;
      font-size: 14px;
      font-weight: 400;
      line-height: 1.5;
      letter-spacing: normal;
      text-align: left;
      animation: hq-in .14s ease-out;
      pointer-events: auto;
    }
    @media (prefers-color-scheme: dark) {
      .panel {
        --bg: #1d2330;
        --bg-soft: #252d3d;
        --ink: #f0f4fa;
        --muted: #9eacc0;
        --line: #3b475d;
        --line-soft: #2f394b;
        --accent: #8bb4ff;
        --accent-soft: #263651;
        --danger: #ffaaa3;
        --danger-bg: #3a2527;
        --shadow: 0 14px 38px rgba(0, 0, 0, .45), 0 2px 7px rgba(0, 0, 0, .25);
      }
    }
    .panel[hidden] { display: none !important; }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex: none;
      padding: 8px 8px 8px 15px;
      border-bottom: 1px solid var(--line-soft);
      background: var(--bg);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
      color: var(--muted);
      font-size: 11.5px;
      font-weight: 600;
      letter-spacing: .045em;
    }
    .brand-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: linear-gradient(135deg, #2d6de0, #11a6a4);
      flex: none;
    }
    .close {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: none;
      width: 28px;
      height: 28px;
      margin: 0;
      padding: 0;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
      line-height: 1;
    }
    .close:hover { background: var(--bg-soft); color: var(--ink); }
    .close:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .close svg { display: block; pointer-events: none; }
    .speak-button {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: none;
      width: 24px;
      height: 24px;
      margin: 0;
      padding: 0;
      border: 1px solid transparent;
      border-radius: 6px;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
      line-height: 1;
      vertical-align: middle;
      transition: color .14s ease, background .14s ease, border-color .14s ease;
    }
    .speak-button:hover { border-color: var(--line); background: var(--bg-soft); color: var(--accent); }
    .speak-button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .speak-button svg { display: block; pointer-events: none; }
    .speak-button.is-speaking { border-color: color-mix(in srgb, var(--accent) 35%, var(--line)); background: var(--accent-soft); color: var(--accent); }
    .body {
      min-height: 0;
      padding: 13px 16px 15px;
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: thin;
    }
    .source-preview {
      margin: 0 0 7px;
      color: var(--muted);
      font-size: 12px;
      line-height: 1.45;
      display: flex;
      align-items: flex-start;
      gap: 3px;
    }
    .source-text {
      min-width: 0;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      overflow-wrap: anywhere;
    }
    .source-preview .speak-button { width: 22px; height: 22px; margin-top: -2px; }
    .translation .speak-button { width: 24px; height: 24px; margin-left: 5px; transform: translateY(-1px); }
    .word-row .speak-button { align-self: center; width: 26px; height: 24px; margin: 0 1px; }
    .source-preview .speak-button svg { width: 15px; height: 15px; }
    .translation .speak-button svg { width: 16px; height: 16px; }
    .word-row .speak-button svg { width: 16px; height: 16px; }
    .translation {
      color: var(--ink);
      font-size: 16px;
      line-height: 1.68;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      user-select: text;
    }
    .online-panel {
      margin-top: 12px;
      padding-top: 10px;
      border-top: 1px solid var(--line-soft);
    }
    .online-label { margin-bottom: 3px; color: var(--muted); font-size: 11.5px; font-weight: 650; line-height: 1.45; }
    .online-text {
      color: var(--ink);
      font-size: 16px;
      line-height: 1.65;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      user-select: text;
    }
    .online-text .speak-button { width: 24px; height: 24px; margin-left: 5px; transform: translateY(-1px); }
    .online-text .speak-button svg { width: 16px; height: 16px; }
    .online-error { color: var(--muted); font-size: 12.5px; line-height: 1.6; overflow-wrap: anywhere; }
    .online-error-detail { margin-top: 3px; color: var(--muted); font-size: 11.5px; line-height: 1.45; overflow-wrap: anywhere; }
    .online-panel .link-button { margin-top: 5px; border-color: color-mix(in srgb, var(--accent) 35%, transparent); color: var(--accent); }
    .online-panel .link-button:hover { background: var(--accent-soft); }
    .word-row {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 4px 9px;
    }
    .headword {
      color: var(--ink);
      font-size: 22px;
      font-weight: 700;
      line-height: 1.25;
      overflow-wrap: anywhere;
    }
    .phonetic {
      color: var(--accent);
      font-family: "Segoe UI", "Lucida Sans Unicode", system-ui, sans-serif;
      font-size: 13px;
      line-height: 1.4;
      overflow-wrap: anywhere;
    }
    .lemma {
      margin-top: 3px;
      color: var(--muted);
      font-size: 12px;
    }
    .senses {
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 7px;
      margin: 11px 0 0;
      padding: 0;
    }
    .sense {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      color: var(--ink);
      font-size: 14px;
      line-height: 1.58;
      overflow-wrap: anywhere;
      user-select: text;
    }
    .pos {
      flex: none;
      min-width: 31px;
      padding-top: 1px;
      color: var(--accent);
      font-size: 12px;
      font-weight: 700;
      font-style: italic;
      line-height: 1.65;
    }
    .def { min-width: 0; }
    .alts {
      display: block;
      margin-top: 1px;
      color: var(--muted);
      font-size: 12px;
      line-height: 1.5;
    }
    .cedict-entry { margin-top: 9px; }
    .cedict-entry + .cedict-entry { margin-top: 10px; padding-top: 9px; border-top: 1px dashed var(--line-soft); }
    .cedict-pinyin { margin-bottom: 3px; color: var(--accent); font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
    .cedict-definitions { margin: 0; padding-left: 18px; color: var(--ink); font-size: 14px; line-height: 1.6; }
    .cedict-definition { margin: 0 0 3px; padding-left: 1px; overflow-wrap: anywhere; user-select: text; }
    .cedict-definition:last-child { margin-bottom: 0; }
    .loading { display: flex; align-items: center; gap: 9px; color: var(--muted); }
    .spinner {
      width: 15px;
      height: 15px;
      flex: none;
      border: 2px solid var(--line);
      border-top-color: var(--accent);
      border-radius: 50%;
      animation: hq-spin .8s linear infinite;
    }
    .error {
      padding: 10px 12px;
      border: 1px solid color-mix(in srgb, var(--danger) 32%, transparent);
      border-radius: 9px;
      background: var(--danger-bg);
      color: var(--danger);
      font-size: 13px;
      line-height: 1.6;
      overflow-wrap: anywhere;
    }
    .error-detail {
      margin-top: 6px;
      color: var(--muted);
      font-size: 11.5px;
      line-height: 1.45;
      overflow-wrap: anywhere;
    }
    .error-actions { margin-top: 9px; }
    .link-button {
      appearance: none;
      margin: 0;
      padding: 5px 10px;
      border: 1px solid color-mix(in srgb, var(--danger) 35%, transparent);
      border-radius: 7px;
      background: transparent;
      color: var(--danger);
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .link-button:hover { background: color-mix(in srgb, var(--danger) 9%, transparent); }
    .link-button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .foot {
      flex: none;
      padding: 7px 16px 8px;
      border-top: 1px solid var(--line-soft);
      color: var(--muted);
      font-size: 11px;
      line-height: 1.45;
    }
    .foot[hidden] { display: none; }
    @keyframes hq-in { from { opacity: 0; transform: translateY(4px) scale(.985); } to { opacity: 1; transform: none; } }
    @keyframes hq-spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) {
      .panel { animation: none; }
      .spinner { animation: none; border-top-color: var(--line); }
    }
  `;

  const STATIC_HTML = `
    <div class="panel" role="dialog" aria-label="划词快捷翻译" hidden>
      <div class="head">
        <span class="brand"><span class="brand-dot"></span>划词快捷翻译</span>
        <button class="close" type="button" aria-label="关闭翻译" title="关闭（Esc）">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M3.2 3.2l9.6 9.6M12.8 3.2l-9.6 9.6" fill="none" stroke="currentColor"
              stroke-width="1.6" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
      <div class="body" aria-live="polite"></div>
      <div class="foot" hidden></div>
    </div>
  `;

  /* ------------------------------------------------------------- UI helpers */

  function isInsideOverlay(event) {
    return Boolean(host) && typeof event.composedPath === 'function' && event.composedPath().includes(host);
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  const SPEAK_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">'
    + '<path d="M4 9.4h3.4L12 5.5v13l-4.6-3.9H4z" fill="currentColor"/>'
    + '<path d="M15.2 8.6a4.9 4.9 0 0 1 0 6.8M17.8 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'
    + '</svg>';

  function updateSpeechButton(button, speaking) {
    if (!button) return;
    const label = speaking ? '停止朗读' : button.dataset.speechLabel || '朗读';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', speaking ? 'true' : 'false');
    button.classList.toggle('is-speaking', speaking);
  }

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

    if (activeSpeechButton === button) {
      cancelSpeech();
      return;
    }

    if (activeSpeechButton) updateSpeechButton(activeSpeechButton, false);
    const token = ++speechToken;
    try {
      synth.cancel();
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
      if (activeSpeechButton === button) activeSpeechButton = null;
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

  function setFooter(source) {
    const foot = shadow.querySelector('.foot');
    if (!source) {
      foot.hidden = true;
      foot.textContent = '';
      return;
    }
    foot.textContent = `来源：${SOURCE_LABELS[source] || source}`;
    foot.hidden = false;
  }

  function createOverlay() {
    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText =
      'all: initial; position: fixed; left: 0; top: 0; width: 0; height: 0; overflow: visible; z-index: 2147483647;';
    shadow = host.attachShadow({ mode: 'open' });

    let adopted = false;
    try {
      if ('adoptedStyleSheets' in shadow && typeof CSSStyleSheet === 'function') {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(STYLES);
        shadow.adoptedStyleSheets = [sheet];
        adopted = true;
      }
    } catch {
      adopted = false;
    }
    if (!adopted) {
      const style = document.createElement('style');
      style.textContent = STYLES;
      shadow.appendChild(style);
    }

    const wrapper = document.createElement('div');
    wrapper.innerHTML = STATIC_HTML;
    shadow.appendChild(wrapper);
    panel = shadow.querySelector('.panel');

    shadow.querySelector('.close').addEventListener('click', dismiss);
    document.documentElement.appendChild(host);
  }

  function dismiss() {
    requestSeq += 1;
    cancelSpeech();
    if (host) host.remove();
    host = null;
    shadow = null;
    panel = null;
    anchor = null;
  }

  function placePanel(rect) {
    if (!panel || !rect) return;
    const margin = 12;
    const gap = 10;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;

    let left = rect.left + rect.width / 2 - width / 2;
    const maxLeft = Math.max(margin, viewportW - width - margin);
    left = Math.min(Math.max(margin, left), maxLeft);

    let top = rect.bottom + gap;
    if (top + height > viewportH - margin) top = rect.top - gap - height;
    if (top < margin) {
      const centered = Math.round((viewportH - height) / 2);
      top = Math.min(Math.max(margin, centered), Math.max(margin, viewportH - height - margin));
    }

    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(top)}px`;
  }

  function showLoading(text) {
    cancelSpeech();
    const body = shadow.querySelector('.body');
    body.replaceChildren();
    const preview = el('p', 'source-preview');
    preview.appendChild(el('span', 'source-text', text.length > 140 ? `${text.slice(0, 140)}…` : text));
    body.appendChild(preview);
    const row = el('div', 'loading');
    row.appendChild(el('span', 'spinner'));
    row.appendChild(el('span', '', '正在翻译…'));
    body.appendChild(row);
    setFooter(null);
  }

  function showError(error) {
    cancelSpeech();
    const body = shadow.querySelector('.body');
    body.replaceChildren();
    const box = el('div', 'error');
    box.appendChild(el('div', '', error?.message || '翻译失败，请稍后再试。'));
    if (error?.detail) box.appendChild(el('div', 'error-detail', error.detail));

    const actions = el('div', 'error-actions');
    const button = el('button', 'link-button', '打开设置');
    button.type = 'button';
    button.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'openOptions' }).catch(() => {});
    });
    actions.appendChild(button);
    box.appendChild(actions);
    body.appendChild(box);
    setFooter(null);
  }

  function appendDictionaryContent(dictionary, container, entries) {
    const row = el('div', 'word-row');
    row.appendChild(el('span', 'headword', dictionary.headword || dictionary.query));
    const wordEntry = entries.find((entry) => entry.role === 'word');
    if (wordEntry) row.appendChild(createSpeechButton(wordEntry));
    if (dictionary.phonetic) row.appendChild(el('span', 'phonetic', dictionary.phonetic));
    container.appendChild(row);
    if (dictionary.lemma) container.appendChild(el('div', 'lemma', `原形：${dictionary.lemma}`));

    const list = el('ul', 'senses');
    for (const sense of dictionary.senses || []) {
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

  function appendCedictContent(dictionary, container, entries) {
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

  function appendOnlineTranslationContent(result, container, entries) {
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
        const button = el('button', 'link-button', '去设置');
        button.type = 'button';
        button.addEventListener('click', () => {
          chrome.runtime.sendMessage({ type: 'openOptions' }).catch(() => {});
        });
        panel.appendChild(button);
      }
      container.appendChild(panel);
    }
  }

  function resultSourceLabel(result) {
    if (result.kind === 'combined') {
      const dictionaryLabel = result.dictionary?.kind === 'cedict' ? 'CC-CEDICT 词典' : 'ECDICT 离线词典';
      const { translations, errors } = onlineCollections(result);
      return translations.length
        ? `${dictionaryLabel} + ${onlineLabelForSummary(translations, errors)}`
        : `${dictionaryLabel} · 在线翻译未完成`;
    }
    if (result.kind === 'multi') {
      const { translations, errors } = onlineCollections(result);
      return onlineLabelForSummary(translations, errors);
    }
    return result.source;
  }

  function showResult(result) {
    cancelSpeech();
    const body = shadow.querySelector('.body');
    body.replaceChildren();
    const entries = getSpeechEntries(result);

    if (result.kind === 'combined') {
      const dictionary = result.dictionary || result;
      if (dictionary.kind === 'cedict') appendCedictContent(dictionary, body, entries);
      else appendDictionaryContent(dictionary, body, entries);
      appendOnlineTranslationContent(result, body, entries);
    } else if (result.kind === 'multi') {
      const sourceEntry = entries.find((entry) => entry.role === 'source');
      const sourceLine = el('p', 'source-preview');
      sourceLine.appendChild(el('span', 'source-text', result.query));
      if (sourceEntry) sourceLine.appendChild(createSpeechButton(sourceEntry));
      body.appendChild(sourceLine);
      appendOnlineTranslationContent(result, body, entries);
    } else if (result.kind === 'dictionary') {
      appendDictionaryContent(result, body, entries);
    } else {
      const sourceEntry = entries.find((entry) => entry.role === 'source');
      const targetEntry = entries.find((entry) => entry.role === 'target');
      const sourceLine = el('p', 'source-preview');
      sourceLine.appendChild(el('span', 'source-text', result.query));
      if (sourceEntry) sourceLine.appendChild(createSpeechButton(sourceEntry));
      body.appendChild(sourceLine);
      const translation = el('div', 'translation', result.translatedText || result.translation || '');
      if (targetEntry) translation.appendChild(createSpeechButton(targetEntry));
      body.appendChild(translation);
    }

    setFooter(resultSourceLabel(result));
    body.scrollTop = 0;
  }

  /* ------------------------------------------------------------- positioning */

  /** Bounding rect of the last line of the current selection, if there is one. */
  function captureSelectionRect() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;

    const range = selection.getRangeAt(0);
    try {
      if (range.commonAncestorContainer.getRootNode() === shadow) return null;
    } catch {
      // ignore and let the range rect logic decide
    }

    let rect = null;
    const rects = typeof range.getClientRects === 'function' ? range.getClientRects() : [];
    for (let index = rects.length - 1; index >= 0; index -= 1) {
      const candidate = rects[index];
      if (candidate && candidate.width > 0 && candidate.height > 0) {
        rect = candidate;
        break;
      }
    }
    if (!rect) rect = range.getBoundingClientRect();

    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height
    };
  }

  function fallbackAnchor() {
    const x = Math.round(window.innerWidth / 2);
    const y = Math.round(window.innerHeight / 3);
    return { left: x, top: y, right: x, bottom: y, width: 0, height: 0 };
  }

  /**
   * Entry point: the background calls this only after the user clicks
   * "翻译“…”" in the native right-click menu.  `text` comes from the browser's
   * contextMenus selectionText, not from our own DOM selection read.
   */
  async function showTranslation(text) {
    const normalized = normalizeText(text);
    if (!normalized) return;

    const rect = lastSelectionRect || fallbackAnchor();
    dismiss();
    createOverlay();
    anchor = rect;
    const seq = requestSeq + 1;
    requestSeq = seq;

    showLoading(normalized);
    panel.hidden = false;
    placePanel(anchor);

    let response;
    try {
      response = await chrome.runtime.sendMessage({ type: 'translate', text: normalized, origin: 'selection' });
    } catch {
      response = { ok: false, error: { message: '扩展后台暂时不可用，请刷新页面或重新加载扩展后再试。' } };
    }

    if (seq !== requestSeq || !host) return; // superseded or dismissed while waiting

    if (response?.ok) showResult(response.result);
    else showError(response?.error);
    placePanel(anchor);
  }

  function onContextMenu(event) {
    if (isInsideOverlay(event)) return;
    // Remember where the selection was while the native menu is open.  The
    // menu click arrives asynchronously from the background afterwards.
    lastSelectionRect = captureSelectionRect();
  }

  function onPointerDown(event) {
    if (host && !isInsideOverlay(event)) dismiss();
  }

  function onKeyDown(event) {
    if (event.key === 'Escape' && host) {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    }
  }

  function onScrollOrResize(event) {
    if (!host) return;
    if (event?.type === 'scroll' && isInsideOverlay(event)) return;
    dismiss();
  }

  /* -------------------------------------------------------------- lifecycle */

  function applySpeechPreferences(settings) {
    const speech = settings && typeof settings === 'object' ? settings.speech : null;
    speechPreferences = {
      englishVoice: typeof speech?.englishVoice === 'string' ? speech.englishVoice.trim() : '',
      chineseVoice: typeof speech?.chineseVoice === 'string' ? speech.chineseVoice.trim() : ''
    };
  }

  try {
    Promise.resolve(chrome.storage.local.get('settings'))
      .then((stored) => applySpeechPreferences(stored?.settings))
      .catch(() => {});
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes.settings) applySpeechPreferences(changes.settings.newValue);
    });
  } catch {
    // Storage is optional for speech: fall back to automatic voice selection.
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'showTranslation' && typeof message.text === 'string') {
      showTranslation(message.text);
    }
  });

  document.addEventListener('contextmenu', onContextMenu, true);
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('scroll', onScrollOrResize, true);
  window.addEventListener('resize', onScrollOrResize, true);
})();
