import { hasCredentials, loadSettings, saveSettings } from './lib/settings.js';
import { pickVoice, voicesForLanguage } from './lib/speech.js';

const form = document.getElementById('settings-form');
const volcPanel = document.getElementById('volc-panel');
const baiduPanel = document.getElementById('baidu-panel');
const volcToggle = document.getElementById('enable-volcengine');
const baiduToggle = document.getElementById('enable-baidu');
const volcAk = document.getElementById('volc-ak');
const volcSk = document.getElementById('volc-sk');
const baiduAppId = document.getElementById('baidu-appid');
const baiduKey = document.getElementById('baidu-key');
const englishVoice = document.getElementById('voice-en');
const chineseVoice = document.getElementById('voice-zh');
const previewEnglish = document.getElementById('preview-en');
const previewChinese = document.getElementById('preview-zh');
const voiceStatus = document.getElementById('voice-status');
const saveButton = document.getElementById('save-button');
const testButton = document.getElementById('test-button');
const statusNode = document.getElementById('status');

let busy = false;
let availableVoices = [];
const PROVIDER_LABELS = { volcengine: '火山引擎', baidu: '百度翻译' };

function enabledProviders() {
  const enabled = [];
  if (volcToggle.checked) enabled.push('volcengine');
  if (baiduToggle.checked) enabled.push('baidu');
  return enabled;
}

function syncSourceUi() {
  volcPanel.hidden = !volcToggle.checked;
  baiduPanel.hidden = !baiduToggle.checked;
}

function voiceValue(voice) {
  return String(voice?.voiceURI || voice?.name || '');
}

function populateVoiceSelect(select, lang, selectedValue = '') {
  const voices = voicesForLanguage(availableVoices, lang);
  const chosen = selectedValue || '';
  const selectedVoice = voices.find((voice) => voiceValue(voice) === chosen || voice.name === chosen);
  const effective = selectedVoice ? voiceValue(selectedVoice) : chosen;
  const values = new Set();

  select.replaceChildren();
  const auto = document.createElement('option');
  auto.value = '';
  auto.textContent = '自动选择（使用系统默认）';
  select.appendChild(auto);

  for (const voice of voices) {
    const value = voiceValue(voice);
    if (!value || values.has(value)) continue;
    values.add(value);
    const option = document.createElement('option');
    option.value = value;
    const tags = [voice.lang || lang];
    if (voice.default) tags.push('默认');
    if (voice.localService === false) tags.push('在线');
    option.textContent = `${voice.name || value} · ${tags.filter(Boolean).join(' · ')}`;
    select.appendChild(option);
  }

  // Keep a saved value visible even if the voice is not installed on this PC;
  // pickVoice() will safely fall back to automatic selection at read time.
  if (effective && !values.has(effective)) {
    const missing = document.createElement('option');
    missing.value = chosen;
    missing.textContent = '已保存的音色（当前系统找不到，会自动回退）';
    select.appendChild(missing);
  }
  select.value = effective;
}

function renderVoiceStatus(message) {
  if (typeof message === 'string') {
    voiceStatus.textContent = message;
    return;
  }
  const synth = window.speechSynthesis;
  if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') {
    voiceStatus.textContent = '当前浏览器不支持语音朗读，翻译功能不受影响。';
    return;
  }
  const englishCount = voicesForLanguage(availableVoices, 'en').length;
  const chineseCount = voicesForLanguage(availableVoices, 'zh').length;
  const chosen = [englishVoice.value, chineseVoice.value].filter(Boolean);
  const missing = chosen.filter((value) => !availableVoices.some((voice) => voiceValue(voice) === value || voice.name === value));

  let text;
  if (!availableVoices.length) {
    text = '还没有读取到本机语音，目前只有“自动选择”。如果下拉框一直为空，请确认 Windows 已安装英语/中文语音包后重新打开本页。';
  } else {
    text = `已读取 ${englishCount} 个英文语音、${chineseCount} 个中文语音。选好后别忘了点底部“保存设置”。`;
  }
  if (missing.length) text += ' 已保存的音色中有当前系统找不到的项，会自动回退到自动选择。';
  voiceStatus.textContent = text;
}

function refreshAvailableVoices() {
  const synth = window.speechSynthesis;
  availableVoices = synth && typeof synth.getVoices === 'function' ? Array.from(synth.getVoices()) : [];
  populateVoiceSelect(englishVoice, 'en', englishVoice.value);
  populateVoiceSelect(chineseVoice, 'zh', chineseVoice.value);
  renderVoiceStatus();
}

function previewVoice(lang, select) {
  const synth = window.speechSynthesis;
  const Utterance = window.SpeechSynthesisUtterance;
  if (!synth || typeof Utterance !== 'function') {
    renderVoiceStatus('当前浏览器不支持语音朗读，翻译功能不受影响。');
    return;
  }
  const english = lang === 'en';
  const language = english ? 'en-US' : 'zh-CN';
  const text = english ? 'Hello, this is a preview of the English voice.' : '你好，这是中文语音试听。';
  const preferred = select.value || '';
  const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : availableVoices;
  const voice = pickVoice(voices, language, preferred);
  const utterance = new Utterance(text);
  utterance.lang = language;
  utterance.rate = 1;
  if (voice) utterance.voice = voice;
  utterance.onerror = () => renderVoiceStatus('试听失败：当前系统可能没有可用的语音包，翻译功能不受影响。');
  try {
    synth.cancel();
    synth.speak(utterance);
  } catch {
    renderVoiceStatus('试听失败，翻译功能不受影响。');
    return;
  }
  const unavailable = preferred && !voices.some((item) => (voiceValue(item) === preferred || item.name === preferred) && item === voice);
  renderVoiceStatus(`正在试听${english ? '英文' : '中文'}：${voice?.name || '浏览器自动选择的默认音色'}${unavailable ? '（所选音色不可用，已回退）' : ''}`);
}

function setupVoiceControls() {
  const synth = window.speechSynthesis;
  if (synth && typeof synth.addEventListener === 'function') {
    synth.addEventListener('voiceschanged', refreshAvailableVoices);
  }
  previewEnglish.addEventListener('click', () => previewVoice('en', englishVoice));
  previewChinese.addEventListener('click', () => previewVoice('zh', chineseVoice));
  englishVoice.addEventListener('change', () => renderVoiceStatus());
  chineseVoice.addEventListener('change', () => renderVoiceStatus());
  const supported = Boolean(synth && typeof window.SpeechSynthesisUtterance === 'function');
  previewEnglish.disabled = !supported;
  previewChinese.disabled = !supported;
  refreshAvailableVoices();
}

function applyToForm(settings) {
  volcToggle.checked = settings.enabledProviders.includes('volcengine');
  baiduToggle.checked = settings.enabledProviders.includes('baidu');
  volcAk.value = settings.volcengine.accessKeyId;
  volcSk.value = settings.volcengine.secretAccessKey;
  baiduAppId.value = settings.baidu.appId;
  baiduKey.value = settings.baidu.secretKey;
  populateVoiceSelect(englishVoice, 'en', settings.speech.englishVoice);
  populateVoiceSelect(chineseVoice, 'zh', settings.speech.chineseVoice);
  renderVoiceStatus();
  syncSourceUi();
}

function readForm() {
  return {
    enabledProviders: enabledProviders(),
    volcengine: {
      accessKeyId: volcAk.value,
      secretAccessKey: volcSk.value
    },
    baidu: {
      appId: baiduAppId.value,
      secretKey: baiduKey.value
    },
    speech: {
      englishVoice: englishVoice.value,
      chineseVoice: chineseVoice.value
    }
  };
}

function setStatus(message, kind = 'info') {
  statusNode.textContent = message;
  statusNode.className = `status ${kind}`;
}

function setBusy(value) {
  busy = value;
  saveButton.disabled = value;
  testButton.disabled = value;
}

async function persist() {
  const merged = await saveSettings(readForm());
  applyToForm(merged);
  return merged;
}

async function onSave(event) {
  event.preventDefault();
  if (busy) return;
  setBusy(true);
  setStatus('正在保存…', 'info');
  try {
    const merged = await persist();
    const enabled = merged.enabledProviders;
    if (!enabled.length) {
      setStatus('已保存。当前未启用在线翻译源，只能使用离线词典。', 'info');
      return;
    }
    const usable = enabled.filter((provider) => hasCredentials(merged, provider));
    const missing = enabled.filter((provider) => !hasCredentials(merged, provider));
    if (usable.length) {
      const names = (list) => list.map((provider) => PROVIDER_LABELS[provider]).join('、');
      let message = `已保存到本机。可用在线源：${names(usable)}`;
      if (missing.length) message += `；${names(missing)} 已启用但凭据未填完整，暂不会使用`;
      setStatus(`${message}。`, missing.length ? 'info' : 'success');
    } else {
      setStatus('已保存。已启用的在线翻译源凭据还没填完整；离线词典仍可使用。', 'info');
    }
  } catch (error) {
    setStatus(`保存失败：${error?.message || '浏览器存储不可用'}`, 'error');
  } finally {
    setBusy(false);
  }
}

async function onTest() {
  if (busy) return;
  setBusy(true);
  setStatus('正在保存并连接翻译源…', 'info');
  try {
    await persist();
    const response = await chrome.runtime.sendMessage({ type: 'testProvider' });
    if (response?.ok) {
      const translated = response.result?.translatedText || response.result?.translation || '';
      if (response.result?.kind === 'multi') {
        const parts = (response.result.translations || []).map(
          (item) => `${PROVIDER_LABELS[item.source] || '在线翻译'}：${item.translatedText || item.translation || ''}`
        );
        const failures = (response.result.errors || []).map(
          (item) => `${PROVIDER_LABELS[item.provider] || '在线翻译'}失败：${item.message || '未知错误'}`
        );
        setStatus(`连接结果：${[...parts, ...failures].join('；')}`, failures.length ? 'info' : 'success');
      } else {
        const used = PROVIDER_LABELS[response.result?.source] || '在线翻译';
        setStatus(`连接成功：${used} Hello → ${translated}`, 'success');
      }
    } else {
      const error = response?.error || {};
      const detail = error.detail ? `（${error.detail}）` : '';
      setStatus(`连接失败：${error.message || '未知错误'}${detail}`, 'error');
    }
  } catch (error) {
    setStatus(`连接失败：${error?.message || '扩展后台不可用'}`, 'error');
  } finally {
    setBusy(false);
  }
}

form.addEventListener('submit', onSave);
testButton.addEventListener('click', onTest);
volcToggle.addEventListener('change', syncSourceUi);
baiduToggle.addEventListener('change', syncSourceUi);

async function init() {
  try {
    applyToForm(await loadSettings());
    refreshAvailableVoices();
  } catch (error) {
    setStatus(`读取设置失败：${error?.message || '浏览器存储不可用'}`, 'error');
  }
}

setupVoiceControls();
init();
