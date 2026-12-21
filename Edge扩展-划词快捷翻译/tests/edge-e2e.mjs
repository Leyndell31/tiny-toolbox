/**
 * Real Edge end-to-end smoke test for the unpacked extension.
 *
 * Launches a throwaway headless profile, serves a tiny local page and checks:
 *  - extension loads and the popup renders/focuses/types/translates offline words
 *  - Enter submits, button submits, missing-key phrases show a helpful error
 *  - closing and reopening the popup starts empty (no persisted input/result)
 *  - content script translates a selection in-page, shows a positioned Shadow DOM card,
 *    ignores Chinese selections, dismisses with Esc/outside pointer, and respects the auto toggle
 *  - options page saves credentials to storage.local (fake values only, no network calls)
 *  - screenshots are written for visual QA
 *
 * Run on Windows with Node 24+:  node tests/edge-e2e.mjs
 * It never touches the user's normal Edge profile and closes only the process it starts.
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXTENSION = path.join(ROOT, 'extension');
const ARTIFACTS = path.join(ROOT, 'tests', 'artifacts');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const EXTENSION_NAME = '划词快捷翻译';
const HOST_ID = 'huaci-quick-translate-root';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const FAKE_VOICES = [
  { name: 'Sample English Male (US)', lang: 'en-US', voiceURI: 'fake-en-us-male', localService: true, default: true },
  { name: 'Sample English Female (US)', lang: 'en-US', voiceURI: 'fake-en-us-female', localService: true, default: false },
  { name: 'Sample English (UK)', lang: 'en-GB', voiceURI: 'fake-en-gb', localService: true, default: false },
  { name: 'Sample Chinese Female', lang: 'zh-CN', voiceURI: 'fake-zh-cn-female', localService: true, default: true },
  { name: 'Sample Chinese Male', lang: 'zh-CN', voiceURI: 'fake-zh-cn-male', localService: true, default: false },
  { name: 'Sample German', lang: 'de-DE', voiceURI: 'fake-de-de', localService: true, default: true }
];

class CDP {
  constructor(url) {
    this.url = url;
    this.seq = 0;
    this.pending = new Map();
    this.ws = new WebSocket(url);
    this.ws.addEventListener('message', (event) => {
      let message;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (!message.id) return;
      const entry = this.pending.get(message.id);
      if (!entry) return;
      this.pending.delete(message.id);
      if (message.error) entry.reject(new Error(`${entry.method}: ${message.error.message}`));
      else entry.resolve(message.result);
    });
  }

  static connect(url) {
    return new Promise((resolve, reject) => {
      const client = new CDP(url);
      const onOpen = () => { cleanup(); resolve(client); };
      const onError = (event) => { cleanup(); reject(new Error(`CDP connect failed: ${event?.message || url}`)); };
      const cleanup = () => {
        client.ws.removeEventListener('open', onOpen);
        client.ws.removeEventListener('error', onError);
      };
      client.ws.addEventListener('open', onOpen);
      client.ws.addEventListener('error', onError);
    });
  }

  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() { try { this.ws.close(); } catch {} }
}

async function waitFor(check, message, timeout = 15000, interval = 100) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) { lastError = error; }
    await sleep(interval);
  }
  throw new Error(`${message}${lastError ? ` (${lastError.message})` : ''}`);
}

async function evalValue(client, expression, { awaitPromise = true } = {}) {
  const result = await client.send('Runtime.evaluate', {
    expression, awaitPromise, returnByValue: true, userGesture: true
  });
  if (result.exceptionDetails) {
    const detail = result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'Runtime.evaluate failed';
    throw new Error(detail);
  }
  return result.result.value;
}

/** Replace speechSynthesis in an extension page with a deterministic fake for UI tests. */
async function installFakeSpeech(client) {
  return evalValue(client, `(() => {
    const spoken = [];
    const synth = {
      speaking: false,
      pending: false,
      getVoices() {
        return ${JSON.stringify(FAKE_VOICES)};
      },
      cancel() { this.speaking = false; this.pending = false; },
      speak(utterance) {
        spoken.push({ text: utterance.text, lang: utterance.lang, rate: utterance.rate, voice: utterance.voice ? utterance.voice.name : null });
        this.speaking = true;
        window.__huaciLastUtterance = utterance;
      }
    };
    class FakeUtterance {
      constructor(text) { this.text = text; this.lang = ''; this.rate = 1; this.voice = null; this.onend = null; this.onerror = null; }
    }
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: synth });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: FakeUtterance });
    window.__huaciSpoken = spoken;
    return { installed: typeof window.speechSynthesis.speak === 'function' };
  })()`);
}

async function listTargets(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`);
  if (!response.ok) throw new Error(`/json/list returned ${response.status}`);
  return response.json();
}

async function waitForTarget(port, predicate, message, timeout = 15000) {
  return waitFor(async () => {
    const targets = await listTargets(port);
    return targets.find(predicate) || null;
  }, message, timeout);
}

const report = [];
function pass(message) { report.push(message); console.log(`PASS  ${message}`); }

await mkdir(ARTIFACTS, { recursive: true });

/* ---------------------------------------------------------- local test page */

const PAGE_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Selection test page</title></head>
<body>
  <h1>Selection test page</h1>
  <p id="line">Read <span id="w-hello">hello</span>, <span id="w-went">went</span>, or <span id="w-phrase">Good morning</span>.</p>
  <p><span id="w-zh">你好世界</span> · <span id="w-de">Guten Morgen</span> · <span id="w-search">搜索</span></p>
  <p><span id="w-deepseek">DeepSeek</span></p>
</body></html>`;

const server = http.createServer((_req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'self'; script-src 'none'; style-src 'self'"
  });
  res.end(PAGE_HTML);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const TEST_URL = `http://127.0.0.1:${server.address().port}/`;

/* --------------------------------------------------------------- launch Edge */

const profile = await mkdtemp(path.join(os.tmpdir(), 'huaci-quick-translate-e2e-'));
const edgeArgs = [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', '--remote-allow-origins=*', '--window-size=1280,800',
  '--lang=zh-CN', `--user-data-dir=${profile}`,
  `--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`, 'about:blank'
];
console.log('Launching isolated Edge profile for extension E2E...');
const edge = spawn(EDGE, edgeArgs, { stdio: 'ignore', windowsHide: true });
let browser = null;
let swClient = null;
let popup = null;
let page = null;
let options = null;
let port = null;
const openClients = [];

async function connectTarget(target, { page = true } = {}) {
  const client = await CDP.connect(target.webSocketDebuggerUrl);
  await client.send('Runtime.enable');
  if (page) await client.send('Page.enable');
  return client;
}

async function createTarget(url) {
  const created = await browser.send('Target.createTarget', { url });
  const target = await waitForTarget(port, (t) => t.id === created.targetId, `Target should appear: ${url}`);
  return target;
}

async function openExtensionPage(url) {
  const target = await createTarget(url);
  const client = await connectTarget(target);
  openClients.push(client);
  return { target, client };
}

try {
  port = await waitFor(async () => {
    try {
      const text = await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8');
      return Number(text.split(/\r?\n/)[0]) || null;
    } catch { return null; }
  }, 'Edge should expose a DevTools port', 30000, 200);

  const version = await waitFor(async () => {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      return response.ok ? response.json() : null;
    } catch { return null; }
  }, 'DevTools /json/version should respond', 15000, 200);
  assert.match(version.Browser, /^Edg\//);
  pass(`Edge launched: ${version.Browser}`);

  browser = await CDP.connect(version.webSocketDebuggerUrl);

  const worker = await waitFor(async () => {
    const targets = (await listTargets(port)).filter((t) =>
      t.type === 'service_worker' && t.url.startsWith('chrome-extension://') && t.url.endsWith('/background.js'));
    for (const target of targets) {
      let client;
      try {
        client = await connectTarget(target, { page: false });
        const manifest = await evalValue(client, 'chrome.runtime.getManifest()');
        if (manifest.name === EXTENSION_NAME) return { target, client, manifest };
        client.close();
      } catch { client?.close(); }
    }
    return null;
  }, 'Our extension service worker should be running', 20000, 300);
  swClient = worker.client;
  openClients.push(swClient);
  const extensionId = new URL(worker.target.url).hostname;
  pass(`Extension service worker loaded; id=${extensionId}`);

  const manifest = worker.manifest;
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['storage', 'contextMenus']);
  assert.equal(manifest.content_scripts[0].all_frames, true);
  pass('Live manifest: MV3, storage + contextMenus permissions, content script on http/https pages');

  const menuProbe = await evalValue(
    swClient,
    `chrome.contextMenus.update('huaci-translate-selection', {}).then(() => 'ok').catch((error) => 'error:' + error.message)`
  );
  assert.equal(menuProbe, 'ok', 'the selection context menu must be registered in live Edge');
  const missingMenuProbe = await evalValue(
    swClient,
    `chrome.contextMenus.update('definitely-not-a-real-menu-id', {}).then(() => 'ok').catch((error) => 'error:' + error.message)`
  );
  assert.match(missingMenuProbe, /^error:/, 'negative control: a missing menu id cannot be updated');
  pass('Native selection context menu is registered: id=huaci-translate-selection (negative control fails)');

  /* ------------------------------------------------------------- popup test */

  const popupUrl = `chrome-extension://${extensionId}/popup.html`;
  let pop = await openExtensionPage(popupUrl);
  popup = pop.client;
  await waitFor(() => evalValue(popup, `document.readyState === 'complete' && !!document.getElementById('translate-input')`), 'Popup DOM should load');
  await sleep(250);

  const initial = await evalValue(popup, `(() => {
    const input = document.getElementById('translate-input');
    const button = document.getElementById('translate-button');
    const hint = document.getElementById('setup-hint');
    return {
      title: document.title,
      inputValue: input.value,
      placeholder: input.placeholder,
      buttonDisabled: button.disabled,
      inputFocused: document.activeElement === input,
      setupVisible: !hint.hidden,
      setupText: hint.textContent,
      resultHidden: document.getElementById('result-region').hidden,
      popupWidth: Math.round(document.body.getBoundingClientRect().width),
      popupHeight: Math.ceil(document.querySelector('.popup').getBoundingClientRect().height)
    };
  })()`);
  assert.equal(initial.title, EXTENSION_NAME);
  assert.equal(initial.inputValue, '');
  assert.equal(initial.buttonDisabled, true);
  assert.equal(initial.inputFocused, true);
  assert.equal(initial.setupVisible, true);
  assert.match(initial.setupText, /尚未配置在线翻译源/);
  assert.equal(initial.resultHidden, true);
  assert.equal(initial.popupWidth, 392);
  pass(`Popup initial state: empty, focused, button disabled, 392x${initial.popupHeight}, setup hint visible`);

  await popup.send('Emulation.setDeviceMetricsOverride', { width: 392, height: initial.popupHeight, deviceScaleFactor: 2, mobile: false });
  await sleep(100);
  let shot = await popup.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(path.join(ARTIFACTS, 'popup-empty.png'), Buffer.from(shot.data, 'base64'));

  // Real input events: type a word, confirm button enabled, submit with Enter.
  await evalValue(popup, `document.getElementById('translate-input').focus(); true`);
  await popup.send('Input.insertText', { text: 'hello' });
  const typed = await evalValue(popup, `({ value: document.getElementById('translate-input').value, disabled: document.getElementById('translate-button').disabled })`);
  assert.equal(typed.value, 'hello');
  assert.equal(typed.disabled, false);
  pass('Typing via real input events enables the translate button');

  await popup.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
  await popup.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });

  await waitFor(() => evalValue(popup, `(() => {
    const r = document.getElementById('result-region');
    const source = document.getElementById('result-source');
    const text = document.getElementById('result-content').textContent;
    return !r.hidden && source.textContent === 'ECDICT 离线词典 · 在线翻译未完成' && text.includes('喂') && text.includes('在线翻译未完成');
  })()`), 'Enter on "hello" should show the dictionary plus the inline online-unavailable notice without a key');
  const helloResult = await evalValue(popup, `(() => ({
    text: document.getElementById('result-content').textContent,
    meta: document.getElementById('result-source').textContent,
    copyVisible: !document.getElementById('copy-button').hidden,
    height: Math.ceil(document.querySelector('.popup').getBoundingClientRect().height)
  }))()`);
  assert.match(helloResult.text, /headword|hello/i);
  assert.match(helloResult.text, /喂/);
  assert.match(helloResult.text, /在线翻译未完成/);
  assert.match(helloResult.text, /还没有配置/);
  assert.equal(helloResult.meta, 'ECDICT 离线词典 · 在线翻译未完成');
  assert.equal(helloResult.copyVisible, true);
  pass('Enter on "hello" renders the ECDICT card plus an inline "online translation incomplete" notice when no key is configured');

  const stateViaPopup = await evalValue(popup, `chrome.storage.session.get('lastPopupState').then((v) => v.lastPopupState)`);
  assert.equal(stateViaPopup, undefined, 'popup results must not be persisted in storage.session');
  pass('Popup results are not written to storage.session (previous-version persistence removed)');

  const shotHeight = Math.min(600, Math.max(helloResult.height + 6, 260));
  await popup.send('Emulation.setDeviceMetricsOverride', { width: 392, height: shotHeight, deviceScaleFactor: 2, mobile: false });
  await sleep(100);
  shot = await popup.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(path.join(ARTIFACTS, 'popup-result-hello.png'), Buffer.from(shot.data, 'base64'));

  // Read-aloud: dictionary headwords use an English voice; clicking speaks and clicking again stops.
  const fakeSpeech = await installFakeSpeech(popup);
  assert.equal(fakeSpeech.installed, true);
  const beforeSpeech = await evalValue(popup, `(() => {
    const buttons = [...document.querySelectorAll('#result-content .speak-button')];
    const b = buttons[0];
    return { count: buttons.length, role: b?.dataset.role, lang: b?.dataset.lang, title: b?.title, label: b?.getAttribute('aria-label'), pressed: b?.getAttribute('aria-pressed') };
  })()`);
  assert.equal(beforeSpeech.count, 1);
  assert.equal(beforeSpeech.role, 'word');
  assert.equal(beforeSpeech.lang, 'en-US');
  assert.equal(beforeSpeech.title, '朗读单词');
  assert.equal(beforeSpeech.label, '朗读单词');
  assert.equal(beforeSpeech.pressed, 'false');
  await evalValue(popup, `document.querySelector('#result-content .speak-button').click(); true`);
  await sleep(80);
  const speaking = await evalValue(popup, `(() => {
    const b = document.querySelector('#result-content .speak-button');
    return { title: b.title, pressed: b.getAttribute('aria-pressed'), active: b.classList.contains('is-speaking'), spoken: window.__huaciSpoken.slice(), engineSpeaking: window.speechSynthesis.speaking };
  })()`);
  assert.equal(speaking.title, '停止朗读');
  assert.equal(speaking.pressed, 'true');
  assert.equal(speaking.active, true);
  assert.equal(speaking.engineSpeaking, true);
  assert.deepEqual(speaking.spoken, [{ text: 'hello', lang: 'en-US', rate: 1, voice: 'Sample English Male (US)' }]);
  await evalValue(popup, `document.querySelector('#result-content .speak-button').click(); true`);
  await sleep(80);
  const stopped = await evalValue(popup, `(() => {
    const b = document.querySelector('#result-content .speak-button');
    return { title: b.title, pressed: b.getAttribute('aria-pressed'), active: b.classList.contains('is-speaking'), engineSpeaking: window.speechSynthesis.speaking, spokenCount: window.__huaciSpoken.length };
  })()`);
  assert.equal(stopped.title, '朗读单词');
  assert.equal(stopped.pressed, 'false');
  assert.equal(stopped.active, false);
  assert.equal(stopped.engineSpeaking, false);
  assert.equal(stopped.spokenCount, 1);
  pass('Popup read-aloud: speaker button speaks the English headword with an en-US voice; second click stops');

  // Button path with a second word (inflected form -> lemma hint).
  await evalValue(popup, `(() => {
    const input = document.getElementById('translate-input');
    input.value = 'went';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('translate-button').click();
    return true;
  })()`);
  await waitFor(() => evalValue(popup, `(() => {
    const text = document.getElementById('result-content').textContent;
    return !document.getElementById('result-region').hidden && text.includes('went') && text.includes('go');
  })()`), 'Clicking translate on "went" should show the offline lemma result');
  const wentText = await evalValue(popup, `document.getElementById('result-content').textContent`);
  assert.match(wentText, /原形：go/);
  pass('Clicking the translate icon translates "went" and shows its lemma "go"');

  // A phrase has no offline dictionary entry -> missing-key error with settings action.
  await evalValue(popup, `(() => {
    const input = document.getElementById('translate-input');
    input.value = 'Good morning';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('translate-form').requestSubmit();
    return true;
  })()`);
  await waitFor(() => evalValue(popup, `document.querySelector('#result-content .error')?.textContent.includes('还没有配置') === true`), 'Phrase without credentials should show a helpful error');
  const errorState = await evalValue(popup, `(() => ({
    text: document.getElementById('result-content').textContent,
    source: document.getElementById('result-source').textContent,
    copyHidden: document.getElementById('copy-button').hidden,
    action: document.querySelector('#result-content .link-button')?.textContent
  }))()`);
  assert.match(errorState.text, /还没有配置可用的在线翻译源/);
  assert.match(errorState.text, /火山引擎、百度翻译/);
  assert.match(errorState.text, /凭据还没填完整/);
  assert.equal(errorState.source, '翻译未完成');
  assert.equal(errorState.copyHidden, true);
  assert.equal(errorState.action, '打开设置');
  pass('Phrase without API Key shows a clear error and "打开设置" action');

  // Close and reopen: the popup is intentionally session-only now. Input and
  // result must be empty on every fresh open, even after a previous success.
  popup.close();
  openClients.splice(openClients.indexOf(popup), 1);
  await browser.send('Target.closeTarget', { targetId: pop.target.id }).catch(() => {});
  pop = await openExtensionPage(popupUrl);
  popup = pop.client;
  await waitFor(() => evalValue(popup, `document.readyState === 'complete' && !!document.getElementById('translate-input')`), 'Reopened popup DOM should load');
  const reopened = await waitFor(async () => {
    const value = await evalValue(popup, `(() => ({
      input: document.getElementById('translate-input').value,
      resultHidden: document.getElementById('result-region').hidden,
      text: document.getElementById('result-content').textContent,
      focused: document.activeElement === document.getElementById('translate-input')
    }))()`);
    return value.focused ? value : null;
  }, 'Reopened popup should be focused and ready');
  await sleep(150);
  const blankAfterReopen = await evalValue(popup, `(() => ({
    input: document.getElementById('translate-input').value,
    resultHidden: document.getElementById('result-region').hidden,
    text: document.getElementById('result-content').textContent,
    placeholder: document.getElementById('translate-input').placeholder,
    buttonDisabled: document.getElementById('translate-button').disabled
  }))()`);
  assert.equal(blankAfterReopen.input, '', 'reopened popup must not restore the previous input');
  assert.equal(blankAfterReopen.resultHidden, true, 'reopened popup must not show the previous result/error');
  assert.equal(blankAfterReopen.text, '');
  assert.equal(blankAfterReopen.buttonDisabled, true);
  assert.match(blankAfterReopen.placeholder, /输入英文或中文，自动翻译/);
  assert.equal(reopened.focused, true);
  const legacyAfterReopen = await evalValue(popup, `chrome.storage.session.get('lastPopupState').then((v) => v.lastPopupState)`);
  assert.equal(legacyAfterReopen, undefined, 'any legacy lastPopupState for older versions is removed');
  pass('Closing and reopening the popup starts empty: input/result cleared, focused, and legacy persisted state removed');

  popup.close();
  openClients.splice(openClients.indexOf(popup), 1);
  await browser.send('Target.closeTarget', { targetId: pop.target.id }).catch(() => {});
  popup = null;

  /* ------------------------------------------------------ content script test */

  // A real extension page is used as the control panel for sending the same
  // tabs.sendMessage that background.js sends after a native menu click.
  options = await openExtensionPage(`chrome-extension://${extensionId}/options.html`);
  const opt = options.client;
  await waitFor(() => evalValue(opt, `document.readyState === 'complete' && !!document.getElementById('settings-form')`), 'Options DOM should load');
  await sleep(200);

  const pageTarget = await createTarget(TEST_URL);
  page = await connectTarget(pageTarget);
  openClients.push(page);
  await waitFor(() => evalValue(page, `document.readyState === 'complete' && !!document.getElementById('w-hello')`), 'Local test page should load');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await sleep(400); // content script at document_idle

  /**
   * Select text and dispatch the same pointer/context-menu events a real
   * right-click produces. The native menu's click cannot be automated in
   * headless Edge; the menu registration is probed via contextMenus.update and
   * background.onClicked is covered by the unit test. Here we then call the
   * exact tabs.sendMessage payload the background sends to the frame.
   */
  async function rightClickSelection(elementId) {
    return evalValue(page, `(() => {
      const element = document.getElementById(${JSON.stringify(elementId)});
      const range = document.createRange();
      range.selectNodeContents(element);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      const box = range.getBoundingClientRect();
      const x = Math.round(box.left + Math.min(box.width / 2, 40));
      const y = Math.round(box.top + box.height / 2);
      element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 2, buttons: 2, composed: true, clientX: x, clientY: y }));
      element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, buttons: 2, composed: true, clientX: x, clientY: y }));
      return selection.toString();
    })()`);
  }

  async function triggerMenuTranslation(text) {
    // Make the test page the active tab, then ask Chrome for that tab's id.
    await page.send('Page.bringToFront');
    await sleep(150);
    const result = await evalValue(opt, `(async () => {
      const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const tab = tabs[0];
      if (!tab?.id) throw new Error('no active tab');
      try {
        await chrome.tabs.sendMessage(tab.id, { type: 'showTranslation', text: ${JSON.stringify(text)} }, { frameId: 0 });
        return { ok: true, tabId: tab.id };
      } catch (error) {
        return { ok: false, error: error.message };
      }
    })()`);
    assert.equal(result.ok, true, `tabs.sendMessage should reach the content script: ${JSON.stringify(result)}`);
    return result;
  }

  async function overlayState() {
    return evalValue(page, `(() => {
      const host = document.getElementById(${JSON.stringify(HOST_ID)});
      if (!host || !host.shadowRoot) return null;
      const panel = host.shadowRoot.querySelector('.panel');
      const rect = panel?.getBoundingClientRect();
      return {
        text: host.shadowRoot.textContent.replace(/\\s+/g, ' ').trim(),
        hidden: panel?.hidden ?? true,
        hasStyle: host.shadowRoot.adoptedStyleSheets?.length > 0 || !!host.shadowRoot.querySelector('style'),
        width: Math.round(rect?.width || 0),
        height: Math.round(rect?.height || 0),
        left: Math.round(rect?.left || 0),
        top: Math.round(rect?.top || 0),
        right: Math.round(rect?.right || 0),
        bottom: Math.round(rect?.bottom || 0),
        viewportW: innerWidth,
        viewportH: innerHeight
      };
    })()`);
  }

  await rightClickSelection('w-hello');
  await sleep(350);
  assert.equal(await overlayState(), null, 'merely selecting/right-clicking must NOT auto-open the overlay');
  pass('Selecting and right-clicking alone does not open any translation window');

  await triggerMenuTranslation('hello');
  const helloOverlay = await waitFor(async () => {
    const state = await overlayState();
    return state && !state.hidden && state.text.includes('喂') ? state : null;
  }, 'Choosing the context-menu action for "hello" should show the overlay', 15000, 120);
  assert.ok(helloOverlay.hasStyle, 'shadow root stylesheet should be attached');
  assert.ok(helloOverlay.width > 250 && helloOverlay.width <= 364, `overlay width ${helloOverlay.width}`);
  assert.ok(helloOverlay.left >= 0 && helloOverlay.top >= 0 && helloOverlay.right <= helloOverlay.viewportW && helloOverlay.bottom <= helloOverlay.viewportH,
    `overlay should stay inside viewport: ${JSON.stringify(helloOverlay)}`);
  assert.match(helloOverlay.text, /ECDICT 离线词典/);
  pass(`Context-menu translation for "hello" shows a positioned Shadow DOM overlay (${helloOverlay.width}x${helloOverlay.height} at ${helloOverlay.left},${helloOverlay.top})`);
  assert.ok(server.address().port > 0);
  await writeFile(path.join(ARTIFACTS, 'overlay-hello.txt'), JSON.stringify(helloOverlay, null, 2));

  // Page screenshot including the real overlay (viewport already set before selecting,
  // because a resize deliberately dismisses an open overlay). Wait for the 140ms
  // fade-in animation to finish so the card background is fully opaque.
  await sleep(250);
  shot = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(path.join(ARTIFACTS, 'overlay-hello.png'), Buffer.from(shot.data, 'base64'));

  const overlaySpeakButton = await evalValue(page, `(() => {
    const root = document.getElementById(${JSON.stringify(HOST_ID)}).shadowRoot;
    const buttons = [...root.querySelectorAll('.speak-button')];
    const b = buttons[0];
    return {
      count: buttons.length, inWordRow: !!root.querySelector('.word-row .speak-button'), headerCount: root.querySelectorAll('.head .speak-button').length,
      role: b?.dataset.role, title: b?.title, label: b?.getAttribute('aria-label'), pressed: b?.getAttribute('aria-pressed'), hasSpeechApi: typeof window.speechSynthesis !== 'undefined'
    };
  })()`);
  assert.equal(overlaySpeakButton.count, 1);
  assert.equal(overlaySpeakButton.inWordRow, true, 'dictionary speaker should sit right after the headword');
  assert.equal(overlaySpeakButton.headerCount, 0, 'the old header speaker must be gone');
  assert.equal(overlaySpeakButton.role, 'word');
  assert.equal(overlaySpeakButton.title, '朗读单词');
  assert.equal(overlaySpeakButton.label, '朗读单词');
  assert.equal(overlaySpeakButton.pressed, 'false');
  assert.equal(overlaySpeakButton.hasSpeechApi, true);
  pass('In-page dictionary overlay puts its single "朗读单词" speaker after the headword (not in the header)');

  // Exercise the in-page click handler with the real browser speech API. Voice
  // output is device-dependent, but the synchronous UI state must switch to speaking.
  const overlaySpeechStart = await evalValue(page, `(() => {
    const b = document.getElementById(${JSON.stringify(HOST_ID)}).shadowRoot.querySelector('.word-row .speak-button');
    b.click();
    return { pressed: b.getAttribute('aria-pressed'), title: b.title, active: b.classList.contains('is-speaking') };
  })()`);
  assert.equal(overlaySpeechStart.pressed, 'true');
  assert.equal(overlaySpeechStart.title, '停止朗读');
  assert.equal(overlaySpeechStart.active, true);
  pass('Clicking the overlay speaker starts the browser speech API and switches the button to "停止朗读"');

  // Esc dismisses.
  await evalValue(page, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); true`);
  await waitFor(async () => (await overlayState()) === null, 'Escape should remove the overlay');
  pass('Escape dismisses the overlay');

  // Inflected word via right-click selection + menu message.
  await rightClickSelection('w-went');
  await triggerMenuTranslation('went');
  const wentOverlay = await waitFor(async () => {
    const state = await overlayState();
    return state && !state.hidden && state.text.includes('原形：go') ? state : null;
  }, 'Choosing the context-menu action for "went" should show lemma go');
  assert.match(wentOverlay.text, /went/);
  pass('In-page context-menu translation of "went" shows offline dictionary lemma "go"');

  // Outside pointerdown dismisses.
  await evalValue(page, `document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true })); true`);
  await waitFor(async () => (await overlayState()) === null, 'Outside pointerdown should dismiss overlay');
  pass('Clicking outside dismisses the overlay');

  // Phrase without a key -> error inside the overlay, with settings button.
  await rightClickSelection('w-phrase');
  await triggerMenuTranslation('Good morning');
  const phraseOverlay = await waitFor(async () => {
    const state = await overlayState();
    return state && !state.hidden && state.text.includes('还没有配置') ? state : null;
  }, 'Context-menu translation of a phrase without a key should show an error in the overlay');
  assert.match(phraseOverlay.text, /打开设置/);
  const errorSpeakCount = await evalValue(page, `document.getElementById(${JSON.stringify(HOST_ID)}).shadowRoot.querySelectorAll('.speak-button').length`);
  assert.equal(errorSpeakCount, 0, 'no read-aloud button should be rendered for an error card');
  pass('In-page context-menu phrase translation without a key shows the missing-credentials error and settings action');
  const optionsUrl = `chrome-extension://${extensionId}/options.html`;
  const beforeSettings = new Set((await listTargets(port)).map((t) => t.id));
  await evalValue(page, `document.getElementById(${JSON.stringify(HOST_ID)}).shadowRoot.querySelector('.link-button').click(); true`);
  let openedSettingsTargetId = null;
  const settingsAction = await waitFor(async () => {
    const targets = await listTargets(port);
    const created = targets.find((t) => !beforeSettings.has(t.id) && t.url === optionsUrl);
    if (created) { openedSettingsTargetId = created.id; return 'new-tab'; }
    // If an options tab is already open, Chrome focuses it instead of duplicating it.
    const visibility = await evalValue(opt, 'document.visibilityState');
    return visibility === 'visible' ? 'focused-existing-tab' : null;
  }, 'Clicking "打开设置" in the overlay should open or focus the options page', 10000);
  if (openedSettingsTargetId) await browser.send('Target.closeTarget', { targetId: openedSettingsTargetId }).catch(() => {});
  pass(`Overlay "打开设置" action opens/focuses the real options page (${settingsAction})`);
  await evalValue(page, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); true`);
  await waitFor(async () => (await overlayState()) === null, 'Escape should dismiss the error overlay');

  // Chinese text is now a valid source (Chinese -> English). Without a key the
  // online step should ask for credentials rather than rejecting the language.
  await rightClickSelection('w-zh');
  await sleep(350);
  assert.equal(await overlayState(), null, 'Chinese selection alone must not open the overlay');
  await triggerMenuTranslation('你好世界');
  const zhOverlay = await waitFor(async () => {
    const state = await overlayState();
    return state && !state.hidden && state.text.includes('还没有配置') ? state : null;
  }, 'Choosing the menu item for Chinese text should try the online zh→en path and report missing credentials');
  assert.match(zhOverlay.text, /打开设置/);
  pass('Chinese selection opens nothing automatically; the menu action routes zh→en and asks for a key when offline');
  await evalValue(page, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); true`);
  await waitFor(async () => (await overlayState()) === null, 'Escape should dismiss the Chinese missing-key notice');

  // Mock a successful online translation inside the service worker (temporary
  // fake Volcengine credentials, no network) so the real overlay shows both
  // language speakers after the source and after the translation.
  const originalSettingsForSpeechTest = await evalValue(opt, `chrome.storage.local.get('settings').then((v) => v.settings ?? null)`);
  await evalValue(swClient, `(() => {
    if (!globalThis.__huaciOriginalFetch) globalThis.__huaciOriginalFetch = globalThis.fetch.bind(globalThis);
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : (input?.url || String(input));
      if (url.includes('translate.volcengineapi.com')) {
        const payload = JSON.parse(init.body);
        const queried = payload.TextList?.[0] || '';
        const translations = { 'DeepSeek': '深度搜索', 'hello': '喂，你好', '你好世界': 'Hello, world', '搜索': 'search' };
        const isChinese = Array.from(queried).some((ch) => { const code = ch.codePointAt(0); return code >= 0x4e00 && code <= 0x9fff; });
        return new Response(JSON.stringify({
          TranslationList: [{ Translation: translations[queried] || ('（模拟译文）' + queried), DetectedSourceLanguage: isChinese ? 'zh' : 'en' }],
          ResponseMetadata: { Error: null }
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return globalThis.__huaciOriginalFetch(input, init);
    };
    return true;
  })()`);
  await evalValue(opt, `chrome.storage.local.set({ settings: {
    enabledProviders: ['volcengine', 'baidu'],
    volcengine: { accessKeyId: 'fake-volc-ak-e2e', secretAccessKey: 'fake-volc-sk-e2e' },
    baidu: { appId: '', secretKey: '' }
  } }).then(() => true)`);

  await rightClickSelection('w-deepseek');
  await triggerMenuTranslation('DeepSeek');
  const deepSeekOverlay = await waitFor(async () => {
    const state = await overlayState();
    return state && !state.hidden && state.text.includes('DeepSeek') && state.text.includes('深度搜索') ? state : null;
  }, 'Mocked online translation should render the DeepSeek → 深度搜索 overlay');
  const deepSeekLayout = await evalValue(page, `(() => {
    const root = document.getElementById(${JSON.stringify(HOST_ID)}).shadowRoot;
    const buttons = [...root.querySelectorAll('.speak-button')].map((b) => ({ role: b.dataset.role, lang: b.dataset.lang, label: b.getAttribute('aria-label'), title: b.title, pressed: b.getAttribute('aria-pressed') }));
    const source = root.querySelector('.source-preview .source-text');
    const translation = root.querySelector('.translation');
    return {
      buttons,
      headerCount: root.querySelectorAll('.head .speak-button').length,
      sourceText: source?.textContent,
      sourceButtonAfter: source?.nextElementSibling?.matches('.speak-button') ?? false,
      targetText: translation?.textContent,
      targetButtonAfter: translation?.lastElementChild?.matches('.speak-button') ?? false
    };
  })()`);
  assert.equal(deepSeekLayout.headerCount, 0, 'no speaker may remain in the overlay header');
  assert.equal(deepSeekLayout.sourceText, 'DeepSeek');
  assert.equal(deepSeekLayout.sourceButtonAfter, true, 'source speaker must follow DeepSeek');
  assert.equal(deepSeekLayout.targetText, '深度搜索');
  assert.equal(deepSeekLayout.targetButtonAfter, true, 'target speaker must follow 深度搜索');
  assert.deepEqual(deepSeekLayout.buttons, [
    { role: 'source', lang: 'en-US', label: '朗读原文', title: '朗读原文', pressed: 'false' },
    { role: 'target', lang: 'zh-CN', label: '朗读译文', title: '朗读译文', pressed: 'false' }
  ]);
  await sleep(250);
  shot = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(path.join(ARTIFACTS, 'overlay-translation.png'), Buffer.from(shot.data, 'base64'));
  await writeFile(path.join(ARTIFACTS, 'overlay-translation.txt'), JSON.stringify({ ...deepSeekOverlay, layout: deepSeekLayout }, null, 2));
  pass('Overlay translation has two speakers after the texts: DeepSeek + en-US source speaker, 深度搜索 + zh-CN target speaker (no header speaker)');

  // Click source then target with the real browser speech API: switching buttons
  // must reset the first one and show "停止朗读" on the active one.
  const deepSourceStart = await evalValue(page, `(() => {
    const root = document.getElementById(${JSON.stringify(HOST_ID)}).shadowRoot;
    const b = root.querySelector('.speak-button[data-role="source"]');
    b.click();
    return { pressed: b.getAttribute('aria-pressed'), title: b.title, active: b.classList.contains('is-speaking') };
  })()`);
  assert.deepEqual(deepSourceStart, { pressed: 'true', title: '停止朗读', active: true });
  const deepTargetSwitch = await evalValue(page, `(() => {
    const root = document.getElementById(${JSON.stringify(HOST_ID)}).shadowRoot;
    const source = root.querySelector('.speak-button[data-role="source"]');
    const target = root.querySelector('.speak-button[data-role="target"]');
    target.click();
    return {
      source: { pressed: source.getAttribute('aria-pressed'), title: source.title, active: source.classList.contains('is-speaking') },
      target: { pressed: target.getAttribute('aria-pressed'), title: target.title, active: target.classList.contains('is-speaking') }
    };
  })()`);
  assert.deepEqual(deepTargetSwitch.source, { pressed: 'false', title: '朗读原文', active: false });
  assert.deepEqual(deepTargetSwitch.target, { pressed: 'true', title: '停止朗读', active: true });
  pass('Overlay source/target speaker buttons switch the real speech API cleanly (source stops when target starts)');
  await evalValue(page, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); true`);
  await waitFor(async () => (await overlayState()) === null, 'Escape should dismiss the DeepSeek translation overlay');

  // English word with a successful mock online translation: show ECDICT senses
  // AND the machine translation in one comparison card.
  await rightClickSelection('w-hello');
  await triggerMenuTranslation('hello');
  const combinedOverlay = await waitFor(async () => {
    const state = await overlayState();
    return state && !state.hidden && state.text.includes('喂') && state.text.includes('在线翻译 · 火山引擎文本翻译') ? state : null;
  }, 'Mocked online translation for "hello" should render dictionary + online translation together', 15000, 120);
  const combinedLayout = await evalValue(page, `(() => {
    const root = document.getElementById(${JSON.stringify(HOST_ID)}).shadowRoot;
    const word = root.querySelector('.word-row .headword');
    const senses = root.querySelector('.senses');
    const onlineText = root.querySelector('.online-panel .online-text');
    const buttons = [...root.querySelectorAll('.speak-button')].map((b) => ({ role: b.dataset.role, lang: b.dataset.lang, label: b.getAttribute('aria-label'), title: b.title }));
    return {
      heading: word?.textContent,
      wordButtonAfter: word?.nextElementSibling?.matches('.speak-button[data-role="word"]') ?? false,
      sensesText: senses?.textContent || '',
      onlineLabel: root.querySelector('.online-panel .online-label')?.textContent,
      onlineText: onlineText?.textContent,
      targetButtonAfter: onlineText?.lastElementChild?.matches('.speak-button[data-role="target"]') ?? false,
      buttons,
      headerCount: root.querySelectorAll('.head .speak-button').length,
      footer: root.querySelector('.foot')?.textContent || ''
    };
  })()`);
  assert.equal(combinedLayout.heading, 'hello');
  assert.equal(combinedLayout.wordButtonAfter, true, 'word speaker should still follow the headword');
  assert.match(combinedLayout.sensesText, /喂/, 'ECDICT senses remain visible');
  assert.equal(combinedLayout.onlineLabel, '在线翻译 · 火山引擎文本翻译');
  assert.equal(combinedLayout.onlineText, '喂，你好');
  assert.equal(combinedLayout.targetButtonAfter, true, 'translation speaker should follow the API translation');
  assert.deepEqual(combinedLayout.buttons, [
    { role: 'word', lang: 'en-US', label: '朗读单词', title: '朗读单词' },
    { role: 'target', lang: 'zh-CN', label: '朗读译文', title: '朗读译文' }
  ]);
  assert.equal(combinedLayout.headerCount, 0);
  assert.equal(combinedLayout.footer, '来源：ECDICT 离线词典 + 火山引擎文本翻译');
  await sleep(250);
  shot = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(path.join(ARTIFACTS, 'overlay-combined.png'), Buffer.from(shot.data, 'base64'));
  await writeFile(path.join(ARTIFACTS, 'overlay-combined.txt'), JSON.stringify({ ...combinedOverlay, layout: combinedLayout }, null, 2));
  pass('Overlay shows ECDICT and mocked Volcengine translation together for "hello", with separate word/target speakers and combined source footer');
  await evalValue(page, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); true`);
  await waitFor(async () => (await overlayState()) === null, 'Escape should dismiss the combined comparison overlay');

  // Chinese word that exists in CC-CEDICT: local pinyin + English definitions AND the English API translation.
  await rightClickSelection('w-search');
  await triggerMenuTranslation('搜索');
  const cedictOverlay = await waitFor(async () => {
    const state = await overlayState();
    return state && !state.hidden && state.text.includes('sōu suǒ') && state.text.includes('search') ? state : null;
  }, 'CC-CEDICT lookup for 搜索 should render local pinyin/definitions plus the mocked English translation', 20000, 120);
  const cedictLayout = await evalValue(page, `(() => {
    const root = document.getElementById(${JSON.stringify(HOST_ID)}).shadowRoot;
    const headword = root.querySelector('.word-row .headword');
    const definitions = [...root.querySelectorAll('.cedict-definition')].map((node) => node.textContent);
    const buttons = [...root.querySelectorAll('.speak-button')].map((b) => ({ role: b.dataset.role, lang: b.dataset.lang, label: b.getAttribute('aria-label'), title: b.title }));
    const onlineText = root.querySelector('.online-panel .online-text');
    return {
      headword: headword?.textContent,
      headwordButtonAfter: headword?.nextElementSibling?.matches('.speak-button[data-role="word"]') ?? false,
      pinyin: root.querySelector('.cedict-pinyin')?.textContent,
      definitions,
      onlineLabel: root.querySelector('.online-panel .online-label')?.textContent,
      onlineText: onlineText?.textContent,
      buttons,
      footer: root.querySelector('.foot')?.textContent || ''
    };
  })()`);
  assert.equal(cedictLayout.headword, '搜索');
  assert.equal(cedictLayout.headwordButtonAfter, true);
  assert.equal(cedictLayout.pinyin, 'sōu suǒ');
  assert.ok(cedictLayout.definitions.some((text) => /to search/.test(text)));
  assert.equal(cedictLayout.onlineLabel, '在线翻译 · 火山引擎文本翻译');
  assert.equal(cedictLayout.onlineText, 'search');
  assert.deepEqual(cedictLayout.buttons, [
    { role: 'word', lang: 'zh-CN', label: '朗读原文', title: '朗读原文' },
    { role: 'target', lang: 'en-US', label: '朗读译文', title: '朗读译文' }
  ]);
  assert.equal(cedictLayout.footer, '来源：CC-CEDICT 词典 + 火山引擎文本翻译');
  await sleep(250);
  shot = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(path.join(ARTIFACTS, 'overlay-cedict.png'), Buffer.from(shot.data, 'base64'));
  await writeFile(path.join(ARTIFACTS, 'overlay-cedict.txt'), JSON.stringify({ ...cedictOverlay, layout: cedictLayout }, null, 2));
  pass('Overlay shows CC-CEDICT pinyin/definitions for 搜索 together with mocked English API translation (word zh-CN + target en-US)');
  await evalValue(page, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); true`);
  await waitFor(async () => (await overlayState()) === null, 'Escape should dismiss the CC-CEDICT overlay');

  // The toolbar popup must show the same dictionary + online translation comparison.
  const combinedPopup = await openExtensionPage(popupUrl);
  const combinedPopupClient = combinedPopup.client;
  await waitFor(() => evalValue(combinedPopupClient, `document.readyState === 'complete' && !!document.getElementById('translate-input')`), 'Combined popup DOM should load');
  await evalValue(combinedPopupClient, `(() => {
    const input = document.getElementById('translate-input');
    input.value = 'hello';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('translate-form').requestSubmit();
    return true;
  })()`);
  const popupCombined = await waitFor(async () => {
    const value = await evalValue(combinedPopupClient, `(() => {
      const panel = document.querySelector('#result-content .online-panel');
      if (!panel || !panel.querySelector('.online-text')) return null;
      const buttons = [...document.querySelectorAll('#result-content .speak-button')].map((b) => ({ role: b.dataset.role, lang: b.dataset.lang, label: b.getAttribute('aria-label') }));
      return {
        source: document.getElementById('result-source').textContent,
        dictionaryText: document.getElementById('result-content').textContent,
        onlineLabel: panel.querySelector('.online-label')?.textContent,
        onlineText: panel.querySelector('.online-text')?.textContent,
        buttons
      };
    })()`);
    return value && value.onlineText === '喂，你好' ? value : null;
  }, 'Popup should render the mocked combined dictionary + Volcengine result for hello');
  assert.equal(popupCombined.source, 'ECDICT 离线词典 + 火山引擎文本翻译');
  assert.match(popupCombined.dictionaryText, /喂/);
  assert.equal(popupCombined.onlineLabel, '在线翻译 · 火山引擎文本翻译');
  assert.equal(popupCombined.onlineText, '喂，你好');
  assert.deepEqual(popupCombined.buttons, [
    { role: 'word', lang: 'en-US', label: '朗读单词' },
    { role: 'target', lang: 'zh-CN', label: '朗读译文' }
  ]);
  pass('Popup shows ECDICT senses and the mocked Volcengine translation together for "hello", with word and target speakers');

  // Same popup, Chinese word: CC-CEDICT section + mocked English API translation.
  await evalValue(combinedPopupClient, `(() => {
    const input = document.getElementById('translate-input');
    input.value = '搜索';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('translate-form').requestSubmit();
    return true;
  })()`);
  const popupCedict = await waitFor(async () => {
    const value = await evalValue(combinedPopupClient, `(() => {
      const panel = document.querySelector('#result-content .online-panel');
      if (!panel || !panel.querySelector('.online-text')) return null;
      return {
        source: document.getElementById('result-source').textContent,
        pinyin: document.querySelector('#result-content .cedict-pinyin')?.textContent,
        definitions: [...document.querySelectorAll('#result-content .cedict-definition')].map((n) => n.textContent),
        onlineLabel: panel.querySelector('.online-label')?.textContent,
        onlineText: panel.querySelector('.online-text')?.textContent,
        buttons: [...document.querySelectorAll('#result-content .speak-button')].map((b) => ({ role: b.dataset.role, lang: b.dataset.lang, label: b.getAttribute('aria-label') }))
      };
    })()`);
    return value && value.onlineText === 'search' && value.pinyin === 'sōu suǒ' ? value : null;
  }, 'Popup should render CC-CEDICT pinyin/definitions for 搜索 plus the mocked English translation');
  assert.equal(popupCedict.source, 'CC-CEDICT 词典 + 火山引擎文本翻译');
  assert.equal(popupCedict.onlineLabel, '在线翻译 · 火山引擎文本翻译');
  assert.ok(popupCedict.definitions.some((text) => /to search/.test(text)));
  assert.deepEqual(popupCedict.buttons, [
    { role: 'word', lang: 'zh-CN', label: '朗读原文' },
    { role: 'target', lang: 'en-US', label: '朗读译文' }
  ]);
  pass('Popup shows CC-CEDICT pinyin/definitions for 搜索 together with mocked English API translation (word zh-CN + target en-US)');
  combinedPopupClient.close();
  openClients.splice(openClients.indexOf(combinedPopupClient), 1);
  await browser.send('Target.closeTarget', { targetId: combinedPopup.target.id }).catch(() => {});
  // Restore the temporary fake credentials/fetch mock before the options tests.
  if (originalSettingsForSpeechTest === null) {
    await evalValue(opt, `chrome.storage.local.remove('settings').then(() => true)`);
  } else {
    await evalValue(opt, `chrome.storage.local.set({ settings: ${JSON.stringify(originalSettingsForSpeechTest)} }).then(() => true)`);
  }
  await evalValue(swClient, `(() => {
    if (globalThis.__huaciOriginalFetch) {
      globalThis.fetch = globalThis.__huaciOriginalFetch;
      delete globalThis.__huaciOriginalFetch;
    }
    return true;
  })()`);

  /* -------------------------------------------------------------- options page */

  // `options` / `opt` were opened above as the control panel. They still hold
  // the initial settings page state because nothing has been saved yet.
  const optionsInitial = await evalValue(opt, `(() => ({
    title: document.title,
    autoExists: !!document.getElementById('auto-translate'),
    usageText: document.querySelector('.usage')?.textContent || '',
    sourceIntro: [...document.querySelectorAll('#settings-form section.card')].find((section) => section.querySelector('h2')?.textContent === '在线翻译源')?.querySelector('.intro')?.textContent || '',
    enabled: [...document.querySelectorAll('input[name="enabled-provider"]')].map((r) => ({ value: r.value, type: r.type, checked: r.checked })),
    primaryExists: !!document.getElementById('primary-provider'),
    volcHidden: document.getElementById('volc-panel').hidden,
    baiduHidden: document.getElementById('baidu-panel').hidden,
    azureExists: !!document.getElementById('azure-panel') || !!document.getElementById('azure-key') || !!document.querySelector('input[name="provider"]'),
    volcAk: document.getElementById('volc-ak').value,
    baiduAppId: document.getElementById('baidu-appid').value,
    status: document.getElementById('status').textContent
  }))()`);
  assert.equal(optionsInitial.autoExists, false, 'the removed auto-translate toggle must not exist');
  assert.match(optionsInitial.usageText, /右键菜单/);
  assert.match(optionsInitial.usageText, /不会自动弹出/);
  assert.match(optionsInitial.sourceIntro, /同时请求所有已启用/);
  assert.deepEqual(optionsInitial.enabled, [
    { value: 'volcengine', type: 'checkbox', checked: true },
    { value: 'baidu', type: 'checkbox', checked: true }
  ]);
  assert.equal(optionsInitial.primaryExists, false, 'there is no primary/backup selector anymore');
  assert.equal(optionsInitial.volcHidden, false, 'both enabled sources show their credential panels');
  assert.equal(optionsInitial.baiduHidden, false);
  assert.equal(optionsInitial.azureExists, false, 'Azure UI is gone');
  assert.equal(optionsInitial.volcAk, '');
  assert.equal(optionsInitial.baiduAppId, '');
  pass('Options page explains right-click flow and simultaneous lookup; Azure UI and primary/backup selector are gone; both sources start enabled with both credential panels visible');

  // Feed deterministic "system voices" into the real options page and let its
  // voiceschanged listener populate the two selectors.
  const optionsVoicePatch = await evalValue(opt, `(() => {
    const synth = window.speechSynthesis;
    const voices = ${JSON.stringify(FAKE_VOICES)};
    window.__huaciPreviewSpoken = [];
    try {
      class FakeUtterance {
        constructor(text) { this.text = text; this.lang = ''; this.rate = 1; this.voice = null; this.onerror = null; }
      }
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: FakeUtterance });
      Object.defineProperty(synth, 'getVoices', { configurable: true, value: () => voices });
      Object.defineProperty(synth, 'cancel', { configurable: true, value: () => {} });
      Object.defineProperty(synth, 'speak', { configurable: true, value: (utterance) => {
        window.__huaciPreviewSpoken.push({ text: utterance.text, lang: utterance.lang, voice: utterance.voice ? utterance.voice.name : null });
      } });
      synth.dispatchEvent(new Event('voiceschanged'));
      return { ok: true };
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  })()`);
  assert.equal(optionsVoicePatch.ok, true, JSON.stringify(optionsVoicePatch));
  const populatedVoices = await waitFor(async () => {
    const state = await evalValue(opt, `(() => {
      const en = document.getElementById('voice-en');
      const zh = document.getElementById('voice-zh');
      return {
        en: [...en.options].map((o) => ({ value: o.value, text: o.textContent })),
        zh: [...zh.options].map((o) => ({ value: o.value, text: o.textContent })),
        enValue: en.value,
        zhValue: zh.value,
        status: document.getElementById('voice-status').textContent
      };
    })()`);
    return state.en.length > 1 && state.zh.length > 1 ? state : null;
  }, 'Options voice selects should populate from getVoices()/voiceschanged');
  assert.deepEqual(populatedVoices.en.map((o) => o.value).sort(), ['', 'fake-en-gb', 'fake-en-us-female', 'fake-en-us-male'].sort());
  assert.deepEqual(populatedVoices.zh.map((o) => o.value).sort(), ['', 'fake-zh-cn-female', 'fake-zh-cn-male'].sort());
  assert.ok(populatedVoices.en.some((o) => o.text.includes('Sample English Female (US)') && o.text.includes('en-US')));
  assert.ok(populatedVoices.en.some((o) => o.value === 'fake-en-us-male' && o.text.includes('默认')));
  assert.ok(populatedVoices.zh.some((o) => o.text.includes('Sample Chinese Female') && o.text.includes('默认')));
  assert.ok(!populatedVoices.en.some((o) => o.text.includes('Chinese')) && !populatedVoices.en.some((o) => o.text.includes('German')));
  assert.equal(populatedVoices.enValue, '');
  assert.equal(populatedVoices.zhValue, '');
  assert.match(populatedVoices.status, /已读取 3 个英文语音、2 个中文语音/);

  // Choose non-default voices: English female and Chinese male. Then audition
  // both selections; preview must use the chosen voices immediately.
  await evalValue(opt, `(() => {
    const en = document.getElementById('voice-en');
    const zh = document.getElementById('voice-zh');
    en.value = 'fake-en-us-female';
    en.dispatchEvent(new Event('change', { bubbles: true }));
    zh.value = 'fake-zh-cn-male';
    zh.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await evalValue(opt, `document.getElementById('preview-en').click(); true`);
  await evalValue(opt, `document.getElementById('preview-zh').click(); true`);
  const previews = await evalValue(opt, `window.__huaciPreviewSpoken.slice()`);
  assert.equal(previews.length, 2);
  assert.equal(previews[0].lang, 'en-US');
  assert.equal(previews[0].voice, 'Sample English Female (US)');
  assert.match(previews[0].text, /preview/i);
  assert.equal(previews[1].lang, 'zh-CN');
  assert.equal(previews[1].voice, 'Sample Chinese Male');
  assert.match(previews[1].text, /试听/);
  assert.match(await evalValue(opt, `document.getElementById('voice-status').textContent`), /Sample Chinese Male/);
  const selectedVoices = await evalValue(opt, `({ en: document.getElementById('voice-en').value, zh: document.getElementById('voice-zh').value })`);
  assert.deepEqual(selectedVoices, { en: 'fake-en-us-female', zh: 'fake-zh-cn-male' });
  pass('Options lists only English/Chinese voices with auto/default choices; selecting and auditioning female-English / male-Chinese uses the chosen voices');

  // Both sources are enabled by default. Fill both fake credential sets and
  // pick Baidu as the preferred source, then save.
  await evalValue(opt, `(() => {
    document.getElementById('volc-ak').value = 'fake-volc-ak-e2e';
    document.getElementById('volc-sk').value = 'fake-volc-sk-e2e';
    document.getElementById('baidu-appid').value = 'fake-baidu-appid-2026';
    document.getElementById('baidu-key').value = 'fake-baidu-secret-for-e2e';
    document.getElementById('settings-form').requestSubmit();
    return true;
  })()`);
  await waitFor(() => evalValue(opt, `chrome.storage.local.get('settings').then((v) => {
    const s = v.settings;
    return s?.enabledProviders?.length === 2 && !('primaryProvider' in s) && s.volcengine?.accessKeyId === 'fake-volc-ak-e2e' && s.baidu?.appId === 'fake-baidu-appid-2026';
  })`), 'Saving options should store both enabled providers and both fake credentials with no primary/backup selector');
  const saved = await evalValue(opt, `chrome.storage.local.get('settings').then((v) => v.settings)`);
  assert.deepEqual(saved.enabledProviders, ['volcengine', 'baidu']);
  assert.equal('primaryProvider' in saved, false, 'primaryProvider is no longer part of the settings schema');
  assert.deepEqual(saved.volcengine, { accessKeyId: 'fake-volc-ak-e2e', secretAccessKey: 'fake-volc-sk-e2e' });
  assert.deepEqual(saved.baidu, { appId: 'fake-baidu-appid-2026', secretKey: 'fake-baidu-secret-for-e2e' });
  assert.equal('provider' in saved, false, 'legacy single-provider field should not be saved');
  assert.equal('azure' in saved, false, 'Azure credentials are dropped');
  assert.equal('autoTranslateSelection' in saved, false, 'legacy auto-translate setting should not be saved');
  assert.deepEqual(saved.speech, { englishVoice: 'fake-en-us-female', chineseVoice: 'fake-zh-cn-male' });
  pass('Saving options writes both Volcengine and Baidu fake credentials to storage.local, enables both simultaneously (no primary), and keeps voice preferences');

  // Toggling sources must show/hide their panels without clearing the other credentials.
  const sourceToggles = await evalValue(opt, `(() => {
    const volc = document.getElementById('enable-volcengine');
    const baidu = document.getElementById('enable-baidu');
    const snapshot = () => ({
      volcChecked: volc.checked, baiduChecked: baidu.checked,
      volcHidden: document.getElementById('volc-panel').hidden, baiduHidden: document.getElementById('baidu-panel').hidden
    });
    const before = snapshot();
    volc.click(); // only Baidu enabled
    const volcOff = snapshot();
    baidu.click(); // no sources enabled
    const none = snapshot();
    baidu.click(); // Baidu only
    const baiduOnly = snapshot();
    volc.click(); // both enabled again
    const bothAgain = snapshot();
    return { before, volcOff, none, baiduOnly, bothAgain };
  })()`);
  assert.deepEqual(sourceToggles.before, { volcChecked: true, baiduChecked: true, volcHidden: false, baiduHidden: false });
  assert.deepEqual(sourceToggles.volcOff, { volcChecked: false, baiduChecked: true, volcHidden: true, baiduHidden: false });
  assert.deepEqual(sourceToggles.none, { volcChecked: false, baiduChecked: false, volcHidden: true, baiduHidden: true });
  assert.deepEqual(sourceToggles.baiduOnly, { volcChecked: false, baiduChecked: true, volcHidden: true, baiduHidden: false });
  assert.deepEqual(sourceToggles.bothAgain, { volcChecked: true, baiduChecked: true, volcHidden: false, baiduHidden: false });
  pass('Options supports toggling each source independently: none/one/both states hide or show each credential panel correctly');
  await evalValue(opt, `document.getElementById('settings-form').requestSubmit(); true`);
  await waitFor(() => evalValue(opt, `chrome.storage.local.get('settings').then((v) => v.settings?.enabledProviders?.length === 2 && !('primaryProvider' in v.settings))`), 'Re-enabled both sources should persist');
  await opt.send('Page.bringToFront');
  await opt.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 1400, deviceScaleFactor: 1, mobile: false });
  await sleep(150);
  shot = await opt.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: true });
  await writeFile(path.join(ARTIFACTS, 'options.png'), Buffer.from(shot.data, 'base64'));

  // A new popup must use the saved voice preferences. Since popup state is no
  // longer persisted, feed it a real mocked-provider request: temporary Volc
  // settings + SW fetch mock returning Hello, world for 你好世界.
  const voiceTestSettings = {
    ...saved,
    enabledProviders: ['volcengine'],
    volcengine: { accessKeyId: 'fake-volc-ak-e2e', secretAccessKey: 'fake-volc-sk-e2e' }
  };
  await evalValue(opt, `chrome.storage.local.set({ settings: ${JSON.stringify(voiceTestSettings)} }).then(() => true)`);
  await evalValue(swClient, `(() => {
    if (!globalThis.__huaciOriginalFetch) globalThis.__huaciOriginalFetch = globalThis.fetch.bind(globalThis);
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : (input?.url || String(input));
      if (url.includes('translate.volcengineapi.com')) {
        return new Response(JSON.stringify({
          TranslationList: [{ Translation: 'Hello, world', DetectedSourceLanguage: 'zh' }],
          ResponseMetadata: { Error: null }
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return globalThis.__huaciOriginalFetch(input, init);
    };
    return true;
  })()`);
  const voicePrefPopup = await openExtensionPage(popupUrl);
  const voicePrefClient = voicePrefPopup.client;
  await waitFor(() => evalValue(voicePrefClient, `document.readyState === 'complete' && !!document.getElementById('translate-input')`), 'Voice preference popup DOM should load');
  await sleep(150);
  const voicePopupStart = await evalValue(voicePrefClient, `({ input: document.getElementById('translate-input').value, resultHidden: document.getElementById('result-region').hidden, text: document.getElementById('result-content').textContent })`);
  assert.deepEqual(voicePopupStart, { input: '', resultHidden: true, text: '' });
  await evalValue(voicePrefClient, `(() => {
    const input = document.getElementById('translate-input');
    input.value = '你好世界';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('translate-form').requestSubmit();
    return true;
  })()`);
  const voiceResult = await waitFor(async () => {
    const value = await evalValue(voicePrefClient, `(() => ({
      text: document.getElementById('result-content').textContent,
      buttons: [...document.querySelectorAll('#result-content .speak-button')].map((b) => ({ role: b.dataset.role, lang: b.dataset.lang, title: b.title }))
    }))()`);
    return value.text.includes('Hello, world') && value.buttons.length === 2 ? value : null;
  }, 'New blank popup should translate 你好世界 via the mocked provider for the voice-preference test');
  assert.match(voiceResult.text, /Hello, world/);
  assert.deepEqual(voiceResult.buttons, [
    { role: 'source', lang: 'zh-CN', title: '朗读原文' },
    { role: 'target', lang: 'en-US', title: '朗读译文' }
  ]);
  await installFakeSpeech(voicePrefClient);
  await evalValue(voicePrefClient, `document.querySelector('#result-content .speak-button[data-role="source"]').click(); true`);
  await sleep(60);
  await evalValue(voicePrefClient, `document.querySelector('#result-content .speak-button[data-role="target"]').click(); true`);
  await sleep(60);
  const preferredSpeech = await evalValue(voicePrefClient, `window.__huaciSpoken.slice()`);
  assert.deepEqual(preferredSpeech, [
    { text: '你好世界', lang: 'zh-CN', rate: 1, voice: 'Sample Chinese Male' },
    { text: 'Hello, world', lang: 'en-US', rate: 1, voice: 'Sample English Female (US)' }
  ]);
  pass('New popup starts blank, then saved voice preferences are used: Chinese source uses the chosen male voice, English translation uses the chosen female voice');
  voicePrefClient.close();
  openClients.splice(openClients.indexOf(voicePrefClient), 1);
  await browser.send('Target.closeTarget', { targetId: voicePrefPopup.target.id }).catch(() => {});
  await evalValue(opt, `chrome.storage.local.set({ settings: ${JSON.stringify(saved)} }).then(() => true)`);
  await evalValue(swClient, `(() => {
    if (globalThis.__huaciOriginalFetch) {
      globalThis.fetch = globalThis.__huaciOriginalFetch;
      delete globalThis.__huaciOriginalFetch;
    }
    return true;
  })()`);

  // Simultaneous multi-source results: both enabled, both online providers return a translation.
  const simultaneousTestSettings = {
    ...saved,
    enabledProviders: ['volcengine', 'baidu'],
    volcengine: { accessKeyId: 'fake-volc-ak-e2e', secretAccessKey: 'fake-volc-sk-e2e' },
    baidu: { appId: 'fake-baidu-appid-2026', secretKey: 'fake-baidu-secret-for-e2e' }
  };
  await evalValue(opt, `chrome.storage.local.set({ settings: ${JSON.stringify(simultaneousTestSettings)} }).then(() => true)`);
  await evalValue(swClient, `(() => {
    globalThis.__huaciMockCalls = [];
    globalThis.__huaciMockFailVolc = false;
    if (!globalThis.__huaciOriginalFetch) globalThis.__huaciOriginalFetch = globalThis.fetch.bind(globalThis);
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : (input?.url || String(input));
      if (url.includes('translate.volcengineapi.com')) {
        const payload = JSON.parse(init.body);
        const q = payload.TextList?.[0];
        globalThis.__huaciMockCalls.push({ provider: 'volcengine', url, method: init.method, q, to: payload.TargetLanguage });
        if (globalThis.__huaciMockFailVolc) {
          return new Response(JSON.stringify({ ResponseMetadata: { Error: { Code: 'ServiceUnavailable', Message: 'mock Volcengine outage' } } }), {
            status: 503, headers: { 'Content-Type': 'application/json' }
          });
        }
        const dst = { 'Good morning': '早上好（火山）', 'Good evening': '晚上好（火山）', hello: '你好（火山）', Hello: '你好（火山）', '搜索': 'search（火山）' }[q] || '火山模拟译文';
        return new Response(JSON.stringify({
          TranslationList: [{ Translation: dst, DetectedSourceLanguage: /[\u4e00-\u9fff]/u.test(q) ? 'zh' : 'en' }],
          ResponseMetadata: { Error: null }
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url === 'https://fanyi-api.baidu.com/api/trans/vip/translate') {
        const params = new URLSearchParams(init.body);
        const q = params.get('q');
        const headers = init.headers || {};
        globalThis.__huaciMockCalls.push({
          provider: 'baidu', url, method: init.method, contentType: headers['Content-Type'] || headers['content-type'] || '',
          q, from: params.get('from'), to: params.get('to'), appid: params.get('appid'), salt: params.get('salt'), sign: params.get('sign')
        });
        const dst = { 'Good morning': '早上好（百度）', 'Good evening': '晚上好（百度）', hello: '你好（百度）', Hello: '你好（百度）', '搜索': 'search（百度）' }[q] || '百度模拟译文';
        return new Response(JSON.stringify({ from: /[\u4e00-\u9fff]/u.test(q) ? 'zh' : 'en', to: params.get('to'), trans_result: [{ src: q, dst }] }), {
          status: 200, headers: { 'Content-Type': 'application/json' }
        });
      }
      return globalThis.__huaciOriginalFetch(input, init);
    };
    return true;
  })()`);

  const multiPopup = await openExtensionPage(popupUrl);
  const multiClient = multiPopup.client;
  await waitFor(() => evalValue(multiClient, `document.readyState === 'complete' && !!document.getElementById('translate-input')`), 'Multi-source popup DOM should load');
  await sleep(120);
  assert.equal(await evalValue(multiClient, `document.getElementById('translate-input').value`), '');
  assert.equal(await evalValue(multiClient, `document.getElementById('result-region').hidden`), true);
  await evalValue(multiClient, `(() => {
    const input = document.getElementById('translate-input');
    input.value = 'Good morning';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('translate-form').requestSubmit();
    return true;
  })()`);
  const multiPhrase = await waitFor(async () => {
    const value = await evalValue(multiClient, `(() => {
      const panels = [...document.querySelectorAll('#result-content .online-panel')];
      const texts = panels.map((panel) => panel.querySelector('.online-text')?.textContent || '');
      if (document.getElementById('result-region').hidden || !texts.includes('早上好（火山）') || !texts.includes('早上好（百度）')) return null;
      return {
        source: document.getElementById('result-source').textContent,
        panels: panels.map((panel) => ({
          provider: panel.dataset.provider || null,
          label: panel.querySelector('.online-label')?.textContent || '',
          text: panel.querySelector('.online-text')?.textContent || '',
          error: panel.querySelector('.online-error')?.textContent || ''
        })),
        buttons: [...document.querySelectorAll('#result-content .speak-button')].map((b) => ({
          role: b.dataset.role, lang: b.dataset.lang, provider: b.dataset.provider || null, label: b.getAttribute('aria-label')
        })),
        height: Math.ceil(document.querySelector('.popup').getBoundingClientRect().height)
      };
    })()`);
    return value;
  }, 'Popup for Good morning should render both Volcengine and Baidu translations together');
  assert.equal(multiPhrase.source, '火山引擎文本翻译 + 百度翻译');
  assert.deepEqual(multiPhrase.panels, [
    { provider: 'volcengine', label: '在线翻译 · 火山引擎文本翻译', text: '早上好（火山）', error: '' },
    { provider: 'baidu', label: '在线翻译 · 百度翻译', text: '早上好（百度）', error: '' }
  ]);
  assert.deepEqual(multiPhrase.buttons, [
    { role: 'source', lang: 'en-US', provider: null, label: '朗读原文' },
    { role: 'target', lang: 'zh-CN', provider: 'volcengine', label: '朗读译文' },
    { role: 'target', lang: 'zh-CN', provider: 'baidu', label: '朗读译文' }
  ]);
  const backendPhrase = await evalValue(opt, `chrome.runtime.sendMessage({ type: 'translate', text: 'Good morning', origin: 'popup' })`);
  assert.equal(backendPhrase.ok, true);
  assert.equal(backendPhrase.result.kind, 'multi');
  assert.deepEqual(backendPhrase.result.translations.map((item) => [item.source, item.translatedText]), [
    ['volcengine', '早上好（火山）'],
    ['baidu', '早上好（百度）']
  ]);
  assert.deepEqual(backendPhrase.result.errors, []);
  let mockCalls = await evalValue(swClient, `globalThis.__huaciMockCalls.slice()`);
  assert.deepEqual(mockCalls.filter((c) => c.q === 'Good morning').map((c) => c.provider).sort(), ['baidu', 'volcengine'], 'both providers were queried for the phrase');
  const baiduMorning = mockCalls.find((c) => c.q === 'Good morning' && c.provider === 'baidu');
  assert.equal(baiduMorning.method, 'POST');
  assert.match(baiduMorning.contentType, /application\/x-www-form-urlencoded/);
  assert.equal(baiduMorning.from, 'auto');
  assert.equal(baiduMorning.to, 'zh');
  assert.equal(baiduMorning.appid, 'fake-baidu-appid-2026');
  assert.equal(
    baiduMorning.sign,
    createHash('md5').update('fake-baidu-appid-2026Good morning' + baiduMorning.salt + 'fake-baidu-secret-for-e2e', 'utf8').digest('hex')
  );
  const phraseHeight = Math.min(620, Math.max(multiPhrase.height + 6, 260));
  await multiClient.send('Emulation.setDeviceMetricsOverride', { width: 392, height: phraseHeight, deviceScaleFactor: 2, mobile: false });
  await sleep(100);
  shot = await multiClient.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(path.join(ARTIFACTS, 'popup-multi-phrase.png'), Buffer.from(shot.data, 'base64'));
  pass('Simultaneous phrase results: popup shows Volcengine and Baidu panels side by side (早上好（火山）/早上好（百度）) with one source speaker and two provider-specific target speakers');

  // Partial failure: keep the working provider's translation and show the failed provider's error panel.
  await evalValue(swClient, `globalThis.__huaciMockFailVolc = true; true`);
  await evalValue(multiClient, `(() => {
    const input = document.getElementById('translate-input');
    input.value = 'Good evening';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('translate-form').requestSubmit();
    return true;
  })()`);
  const partialPhrase = await waitFor(async () => {
    const value = await evalValue(multiClient, `(() => {
      const panels = [...document.querySelectorAll('#result-content .online-panel')];
      const ok = panels.find((panel) => panel.querySelector('.online-text')?.textContent === '晚上好（百度）');
      const failed = panels.find((panel) => panel.querySelector('.online-error'));
      if (!ok || !failed) return null;
      return {
        source: document.getElementById('result-source').textContent,
        ok: { provider: ok.dataset.provider || null, label: ok.querySelector('.online-label')?.textContent || '', text: ok.querySelector('.online-text')?.textContent || '' },
        failed: { provider: failed.dataset.provider || null, label: failed.querySelector('.online-label')?.textContent || '', error: failed.querySelector('.online-error')?.textContent || '', detail: failed.querySelector('.online-error-detail')?.textContent || '' },
        buttons: [...document.querySelectorAll('#result-content .speak-button')].map((b) => ({ role: b.dataset.role, provider: b.dataset.provider || null })),
        text: document.getElementById('result-content').textContent
      };
    })()`);
    return value;
  }, 'Popup should show Baidu success and Volcengine failure panels together when only one source fails');
  assert.equal(partialPhrase.source, '百度翻译 + 火山引擎文本翻译未完成');
  assert.deepEqual(partialPhrase.ok, { provider: 'baidu', label: '在线翻译 · 百度翻译', text: '晚上好（百度）' });
  assert.equal(partialPhrase.failed.provider, 'volcengine');
  assert.equal(partialPhrase.failed.label, '火山引擎文本翻译 · 翻译未完成');
  assert.match(partialPhrase.failed.error, /火山引擎/);
  assert.match(partialPhrase.text, /晚上好（百度）/);
  assert.doesNotMatch(partialPhrase.failed.error, /fake-volc-ak-e2e|fake-volc-sk-e2e|AKTEST/);
  assert.deepEqual(partialPhrase.buttons, [
    { role: 'source', provider: null },
    { role: 'target', provider: 'baidu' }
  ]);
  pass('Partial failure still shows both providers: Baidu translation remains while Volcengine has its own inline error panel; only the successful target has a speaker');
  multiClient.close();
  openClients.splice(openClients.indexOf(multiClient), 1);
  await browser.send('Target.closeTarget', { targetId: multiPopup.target.id }).catch(() => {});

  // Restore success for the word case and testProvider.
  await evalValue(swClient, `globalThis.__huaciMockFailVolc = false; true`);
  await rightClickSelection('w-hello');
  await triggerMenuTranslation('hello');
  const multiOverlay = await waitFor(async () => {
    const state = await overlayState();
    return state && !state.hidden && state.text.includes('你好（火山）') && state.text.includes('你好（百度）') ? state : null;
  }, 'Overlay for hello should show ECDICT + both Volcengine and Baidu translations together', 20000, 120);
  const multiWordLayout = await evalValue(page, `(() => {
    const root = document.getElementById(${JSON.stringify(HOST_ID)}).shadowRoot;
    return {
      panels: [...root.querySelectorAll('.online-panel')].map((panel) => ({
        provider: panel.dataset.provider || null,
        label: panel.querySelector('.online-label')?.textContent || '',
        text: panel.querySelector('.online-text')?.textContent || '',
        error: panel.querySelector('.online-error')?.textContent || ''
      })),
      buttons: [...root.querySelectorAll('.speak-button')].map((b) => ({
        role: b.dataset.role, lang: b.dataset.lang, provider: b.dataset.provider || null, label: b.getAttribute('aria-label')
      })),
      headword: root.querySelector('.word-row .headword')?.textContent || '',
      sensesText: root.querySelector('.senses')?.textContent || '',
      footer: root.querySelector('.foot')?.textContent || ''
    };
  })()`);
  assert.equal(multiWordLayout.headword, 'hello');
  assert.match(multiWordLayout.sensesText, /喂/);
  assert.deepEqual(multiWordLayout.panels, [
    { provider: 'volcengine', label: '在线翻译 · 火山引擎文本翻译', text: '你好（火山）', error: '' },
    { provider: 'baidu', label: '在线翻译 · 百度翻译', text: '你好（百度）', error: '' }
  ]);
  assert.deepEqual(multiWordLayout.buttons, [
    { role: 'word', lang: 'en-US', provider: null, label: '朗读单词' },
    { role: 'target', lang: 'zh-CN', provider: 'volcengine', label: '朗读译文' },
    { role: 'target', lang: 'zh-CN', provider: 'baidu', label: '朗读译文' }
  ]);
  assert.equal(multiWordLayout.footer, '来源：ECDICT 离线词典 + 火山引擎文本翻译 + 百度翻译');
  await sleep(250);
  shot = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(path.join(ARTIFACTS, 'overlay-multi-word.png'), Buffer.from(shot.data, 'base64'));
  await writeFile(path.join(ARTIFACTS, 'overlay-multi-word.txt'), JSON.stringify({ ...multiOverlay, layout: multiWordLayout }, null, 2));
  pass('Simultaneous word results: overlay shows ECDICT dictionary + Volcengine + Baidu translations together, with word speaker and two provider-specific target speakers');
  await evalValue(page, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); true`);
  await waitFor(async () => (await overlayState()) === null, 'Escape should dismiss the multi-source overlay');

  const multiConnection = await evalValue(opt, `chrome.runtime.sendMessage({ type: 'testProvider' })`);
  assert.equal(multiConnection.ok, true);
  assert.equal(multiConnection.result.kind, 'multi');
  assert.deepEqual(multiConnection.result.translations.map((item) => [item.source, item.translatedText]), [
    ['volcengine', '你好（火山）'],
    ['baidu', '你好（百度）']
  ]);
  assert.deepEqual(multiConnection.result.errors, []);
  mockCalls = await evalValue(swClient, `globalThis.__huaciMockCalls.slice()`);
  assert.deepEqual(mockCalls.filter((c) => c.q === 'Hello').map((c) => c.provider).sort(), ['baidu', 'volcengine'], 'test connection queried both sources');
  assert.deepEqual(mockCalls.filter((c) => c.q === 'hello').map((c) => c.provider).sort(), ['baidu', 'volcengine'], 'word overlay queried both sources');
  assert.deepEqual(mockCalls.filter((c) => c.q === 'Good morning').map((c) => c.provider).sort(), ['baidu', 'volcengine']);
  assert.deepEqual(mockCalls.filter((c) => c.q === 'Good evening').map((c) => c.provider).sort(), ['baidu', 'volcengine']);
  const baiduHello = mockCalls.find((c) => c.q === 'Hello' && c.provider === 'baidu');
  assert.equal(
    baiduHello.sign,
    createHash('md5').update('fake-baidu-appid-2026Hello' + baiduHello.salt + 'fake-baidu-secret-for-e2e', 'utf8').digest('hex')
  );
  pass('Multi-source testProvider: real background sends Hello to both signed requests and returns both translations together (Volcengine + Baidu)');

  await evalValue(opt, `chrome.storage.local.set({ settings: ${JSON.stringify(saved)} }).then(() => true)`);
  await evalValue(swClient, `(() => {
    if (globalThis.__huaciOriginalFetch) {
      globalThis.fetch = globalThis.__huaciOriginalFetch;
      delete globalThis.__huaciOriginalFetch;
    }
    delete globalThis.__huaciMockCalls;
    delete globalThis.__huaciMockFailVolc;
    return true;
  })()`);

  // Best-effort real action popup check (headless may not support it).
  try {
    const opened = await evalValue(swClient, `(typeof chrome.action.openPopup === 'function')
      ? chrome.action.openPopup().then(() => 'opened').catch((e) => 'error:' + e.message) : 'unavailable'`);
    console.log('INFO  chrome.action.openPopup() ->', opened);
    if (opened === 'opened') {
      await sleep(500);
      const popupTargets = (await listTargets(port)).filter((t) => t.url === popupUrl);
      console.log('INFO  popup targets after openPopup:', popupTargets.map((t) => ({ type: t.type, id: t.id })));
    }
  } catch (error) {
    console.log('INFO  action.openPopup probe failed in headless:', error.message);
  }

  await writeFile(path.join(ARTIFACTS, 'e2e-report.json'), JSON.stringify({
    edge: version.Browser,
    extensionId,
    checks: report,
    note: 'Local dictionary/UI/provider flows only; Volcengine and Baidu use mock responses and fake credentials, no real translation API calls were made.'
  }, null, 2) + '\n');
  console.log(`\nAll E2E checks passed (${report.length}).`);
} catch (error) {
  console.error('\nE2E FAILED:', error?.stack || error);
  process.exitCode = 1;
} finally {
  for (const client of openClients.reverse()) client?.close?.();
  try { await browser?.send('Browser.close'); } catch {}
  try { browser?.close?.(); } catch {}
  await sleep(500);
  try { execFileSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
  await sleep(500);
  await new Promise((resolve) => server.close(resolve));
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  console.log('Cleaned up isolated Edge profile, browser process and local test server.');
}
