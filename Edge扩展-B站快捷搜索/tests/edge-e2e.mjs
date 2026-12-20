/**
 * Real Edge smoke/E2E test for the unpacked extension.
 *
 * Launches a throwaway headless Edge profile, loads this extension, then:
 *  - identifies our background service worker and checks the registered menu
 *  - opens the real popup page and tests initial state, typing + Enter, button
 *    submission, empty input, URL encoding and reopening with an empty field
 *  - captures screenshots of the actual rendered popup for visual QA
 *
 * Run with Node.js 24+ on Windows. Edge must be allowed to create its
 * multi-process pipes, so this is normally run outside the restricted sandbox.
 */

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXTENSION = path.join(ROOT, 'extension');
const ARTIFACTS = path.join(ROOT, 'tests', 'artifacts');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const EXTENSION_NAME = 'B站快捷搜索';
const MENU_ID = 'bilibili-search-selection';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class CDP {
  constructor(url) {
    this.url = url;
    this.seq = 0;
    this.pending = new Map();
    this.ws = new WebSocket(url);
    this.ws.addEventListener('message', (event) => {
      let message;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (!message.id) return;
      const entry = this.pending.get(message.id);
      if (!entry) return;
      this.pending.delete(message.id);
      if (message.error) {
        entry.reject(new Error(`${entry.method}: ${message.error.message}`));
      } else {
        entry.resolve(message.result);
      }
    });
  }

  static connect(url) {
    return new Promise((resolve, reject) => {
      const client = new CDP(url);
      const onOpen = () => {
        cleanup();
        resolve(client);
      };
      const onError = (event) => {
        cleanup();
        reject(new Error(`CDP WebSocket connect failed: ${event?.message || url}`));
      };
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

  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

async function waitFor(check, message, timeout = 15000, interval = 100) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(interval);
  }
  throw new Error(`${message}${lastError ? ` (${lastError.message})` : ''}`);
}

async function evalValue(client, expression, { awaitPromise = true } = {}) {
  const result = await client.send('Runtime.evaluate', {
    expression,
    awaitPromise,
    returnByValue: true,
    userGesture: true
  });
  if (result.exceptionDetails) {
    const detail =
      result.exceptionDetails.exception?.description ||
      result.exceptionDetails.text ||
      'Runtime.evaluate failed';
    throw new Error(detail);
  }
  return result.result.value;
}

async function listTargets(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`);
  if (!response.ok) throw new Error(`/json/list returned ${response.status}`);
  return response.json();
}

async function findTarget(port, targetId) {
  const targets = await listTargets(port);
  return targets.find((target) => target.id === targetId) || null;
}

async function waitForTarget(port, predicate, message, timeout = 15000) {
  return waitFor(async () => {
    const targets = await listTargets(port);
    return targets.find(predicate) || null;
  }, message, timeout);
}

async function waitForTargetGone(port, targetId, message, timeout = 10000) {
  await waitFor(async () => {
    const target = await findTarget(port, targetId);
    return !target;
  }, message, timeout);
}

function normalizeForComparison(value) {
  return value.replace(/[\u200B\u2060\uFEFF]/gu, '').replace(/\s+/gu, ' ').trim();
}

function assertBilibiliSearchTarget(target, expectedQuery) {
  assert.ok(target, 'new tab target should exist');
  assert.ok(target.url.startsWith('https://search.bilibili.com/'), `unexpected URL: ${target.url}`);
  const url = new URL(target.url);
  assert.equal(url.origin, 'https://search.bilibili.com');
  assert.equal(url.pathname, '/all');
  assert.equal(url.searchParams.get('keyword'), expectedQuery);
  assert.equal([...url.searchParams.keys()].join(','), 'keyword');
}

const report = [];
function pass(message) {
  report.push(message);
  console.log(`PASS  ${message}`);
}

const profile = await mkdtemp(path.join(os.tmpdir(), 'bili-quick-search-e2e-'));
await mkdir(ARTIFACTS, { recursive: true });
const edgeArgs = [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  '--remote-debugging-port=0',
  '--remote-allow-origins=*',
  '--window-size=1280,800',
  `--user-data-dir=${profile}`,
  `--disable-extensions-except=${EXTENSION}`,
  `--load-extension=${EXTENSION}`,
  'about:blank'
];

console.log('Launching isolated Edge profile for extension E2E...');
const edge = spawn(EDGE, edgeArgs, { stdio: 'ignore', windowsHide: true });
let browser = null;
let popup = null;
let sw = null;
let port = null;

try {
  port = await waitFor(async () => {
    try {
      const text = await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8');
      const value = Number(text.split(/\r?\n/)[0]);
      return value || null;
    } catch {
      return null;
    }
  }, 'Edge should expose a DevTools port', 30000, 200);

  const version = await waitFor(async () => {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      return response.ok ? response.json() : null;
    } catch {
      return null;
    }
  }, 'DevTools /json/version should respond', 15000, 200);

  assert.match(version.Browser, /^Edg\//);
  pass(`Edge launched: ${version.Browser}`);

  browser = await CDP.connect(version.webSocketDebuggerUrl);

  // Find our service worker among Edge's built-in extension workers by asking
  // each for its manifest name.
  const extensionWorker = await waitFor(async () => {
    const targets = (await listTargets(port)).filter(
      (target) =>
        target.type === 'service_worker' &&
        target.url.startsWith('chrome-extension://') &&
        target.url.endsWith('/background.js')
    );
    for (const target of targets) {
      let client;
      try {
        client = await CDP.connect(target.webSocketDebuggerUrl);
        const manifest = await evalValue(client, 'chrome.runtime.getManifest()');
        if (manifest.name === EXTENSION_NAME) {
          return { target, client, manifest };
        }
        client.close();
      } catch {
        client?.close();
      }
    }
    return null;
  }, 'Our extension service worker should be running', 20000, 300);

  sw = extensionWorker.client;
  const extensionId = new URL(extensionWorker.target.url).hostname;
  pass(`Extension service worker loaded; id=${extensionId}`);

  const manifest = extensionWorker.manifest;
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['contextMenus']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
  pass('Manifest in live Edge: MV3, only contextMenus permission, no host/content-script access');

  const menuProbe = await evalValue(
    sw,
    `(async () => {
      const result = await chrome.contextMenus.update(${JSON.stringify(MENU_ID)}, {});
      return { ok: true, result: result ?? null };
    })().catch((error) => ({ ok: false, error: error.message }))`
  );
  assert.equal(menuProbe.ok, true, `registered menu should be updatable: ${JSON.stringify(menuProbe)}`);
  pass('Context menu item is registered in live Edge with id ' + MENU_ID);

  const missingProbe = await evalValue(
    sw,
    `(async () => {
      try { await chrome.contextMenus.update('definitely-not-a-real-menu-id', {}); return 'unexpected-success'; }
      catch (error) { return error.message; }
    })()`
  );
  assert.notEqual(missingProbe, 'unexpected-success', 'missing menu id should fail (proves probe checks existence)');
  pass('Negative control: updating a missing menu id fails as expected');

  const popupUrl = `chrome-extension://${extensionId}/popup.html`;
  const popupTarget = await (async () => {
    const created = await browser.send('Target.createTarget', { url: popupUrl });
    return waitForTarget(port, (t) => t.id === created.targetId, 'Popup target should appear');
  })();

  popup = await CDP.connect(popupTarget.webSocketDebuggerUrl);
  await popup.send('Runtime.enable');
  await popup.send('Page.enable');

  await waitFor(async () => {
    return evalValue(popup, `document.readyState === 'complete' && !!document.getElementById('search-button')`);
  }, 'Popup DOM should load');
  await sleep(200);

  async function openFreshPopup() {
    const created = await browser.send('Target.createTarget', { url: popupUrl });
    const target = await waitForTarget(port, (t) => t.id === created.targetId, 'Fresh popup target should appear');
    const client = await CDP.connect(target.webSocketDebuggerUrl);
    await client.send('Runtime.enable');
    await client.send('Page.enable');
    await waitFor(async () => {
      return evalValue(client, `document.readyState === 'complete' && !!document.getElementById('search-input')`);
    }, 'Fresh popup DOM should load');
    await sleep(150);
    return { client, target };
  }

  const initial = await evalValue(
    popup,
    `(() => {
      const input = document.getElementById('search-input');
      const button = document.getElementById('search-button');
      return {
        title: document.title,
        inputValue: input.value,
        placeholder: input.placeholder,
        buttonDisabled: button.disabled,
        inputFocused: document.activeElement === input,
        popupWidth: Math.round(document.body.getBoundingClientRect().width),
        popupHeight: Math.ceil(document.body.getBoundingClientRect().height)
      };
    })()`
  );

  assert.equal(initial.title, EXTENSION_NAME);
  assert.equal(initial.inputValue, '');
  assert.equal(initial.buttonDisabled, true);
  assert.equal(initial.inputFocused, true);
  assert.match(initial.placeholder, /搜索/);
  assert.equal(initial.popupWidth, 376);
  pass(`Popup initial state: empty, autofocused, search button disabled, ${initial.popupWidth}x${initial.popupHeight}`);

  // Compose a screenshot of the actual popup at its natural size.
  await popup.send('Emulation.setDeviceMetricsOverride', {
    width: 376,
    height: initial.popupHeight,
    deviceScaleFactor: 2,
    mobile: false
  });
  await sleep(100);
  let shot = await popup.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const emptyShotPath = path.join(ARTIFACTS, 'popup-empty.png');
  await writeFile(emptyShotPath, Buffer.from(shot.data, 'base64'));
  pass(`Captured natural popup screenshot: ${emptyShotPath}`);

  // Focus and type through real input events, mimicking a user typing.
  // Input.insertText fires the same input events used by the page handler.
  await evalValue(popup, `document.getElementById('search-input').focus(); true`);
  const typedText = '  中文 & 符号 #1 + 100% 😀  ';
  await popup.send('Input.insertText', { text: typedText });
  const typedState = await evalValue(
    popup,
    `(() => {
      const input = document.getElementById('search-input');
      const button = document.getElementById('search-button');
      return { value: input.value, buttonDisabled: button.disabled };
    })()`
  );
  assert.equal(typedState.value, typedText);
  assert.equal(typedState.buttonDisabled, false);
  pass('Typing via real input events enables the search button');

  // Query to match: normalization folds runs of spaces to single spaces and trims.
  const expectedEnterQuery = normalizeForComparison(typedText);
  const beforeEnter = new Set((await listTargets(port)).map((t) => t.id));

  await popup.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13,
    text: '\r',
    unmodifiedText: '\r'
  });
  await popup.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13
  });

  const enterTarget = await waitForTarget(
    port,
    (t) => !beforeEnter.has(t.id) && t.type === 'page' && t.url.startsWith('https://search.bilibili.com/'),
    'Pressing Enter should open a new Bilibili search tab',
    20000
  );
  assertBilibiliSearchTarget(enterTarget, expectedEnterQuery);
  pass(`Enter opens new tab with correctly encoded keyword: ${expectedEnterQuery}`);

  // A popup closes itself after opening the search tab. Close the search tab
  // as well so the test does not need to load remote Bilibili content.
  await browser.send('Target.closeTarget', { targetId: enterTarget.id }).catch(() => {});
  await waitForTargetGone(port, popupTarget.id, 'Popup should close after opening the search tab', 10000);
  pass('Popup closes after Enter opens the search tab');
  popup.close();
  popup = null;

  // Verify the blank guard in a fresh popup.
  const blankPage = await openFreshPopup();
  popup = blankPage.client;

  const blankResult = await evalValue(
    popup,
    `(() => {
      const input = document.getElementById('search-input');
      const button = document.getElementById('search-button');
      input.value = '   \\t  ';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const disabled = button.disabled;
      document.getElementById('search-form').requestSubmit();
      return { disabled };
    })()`
  );
  assert.equal(blankResult.disabled, true);
  await sleep(700);
  const targetsAfterBlank = await listTargets(port);
  assert.equal(
    targetsAfterBlank.some((t) => t.url.startsWith('https://search.bilibili.com/')),
    false,
    'whitespace-only input must not open a search tab'
  );
  pass('Whitespace-only input keeps button disabled and opens no tab, even if the form is submitted');

  // Search via the button's normal click path.
  const typedBeforeClick = await evalValue(
    popup,
    `(() => {
      const input = document.getElementById('search-input');
      input.value = '  按钮 搜索测试  ';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const button = document.getElementById('search-button');
      const wasDisabled = button.disabled;
      button.click();
      return { wasDisabled };
    })()`
  );
  assert.equal(typedBeforeClick.wasDisabled, false);
  const clickTarget = await waitForTarget(
    port,
    (t) => !targetsAfterBlank.some((old) => old.id === t.id) && t.type === 'page' && t.url.startsWith('https://search.bilibili.com/'),
    'Clicking the search button should open a new Bilibili search tab',
    20000
  );
  assertBilibiliSearchTarget(clickTarget, '按钮 搜索测试');
  pass('Clicking the search icon opens a new tab with the typed keyword');
  await browser.send('Target.closeTarget', { targetId: clickTarget.id }).catch(() => {});
  await waitForTargetGone(port, blankPage.target.id, 'Popup should close after clicking the search button', 10000);
  pass('Popup closes after clicking the search button');
  popup.close();
  popup = null;

  // Reopen a fresh popup document to prove we never persist the previous query.
  const reopened = await openFreshPopup();
  popup = reopened.client;
  const freshState = await evalValue(
    popup,
    `(() => {
      const input = document.getElementById('search-input');
      const button = document.getElementById('search-button');
      return { value: input.value, buttonDisabled: button.disabled, focused: document.activeElement === input };
    })()`
  );
  assert.equal(freshState.value, '');
  assert.equal(freshState.buttonDisabled, true);
  assert.equal(freshState.focused, true);
  pass('Reopened popup is empty again: no query is persisted between openings');

  // Take a second screenshot after typing some text (no submission).
  await popup.send('Emulation.setDeviceMetricsOverride', {
    width: 376,
    height: initial.popupHeight,
    deviceScaleFactor: 2,
    mobile: false
  });
  await popup.send('Input.insertText', { text: 'B站 快捷键' });
  await sleep(150);
  shot = await popup.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const typedShotPath = path.join(ARTIFACTS, 'popup-typed.png');
  await writeFile(typedShotPath, Buffer.from(shot.data, 'base64'));
  pass(`Captured typed popup screenshot: ${typedShotPath}`);

  // Best-effort check that the real toolbar action popup can be opened by the
  // browser. Headless builds may restrict this, so report without failing.
  try {
    const openPopupResult = await evalValue(
      sw,
      `(typeof chrome.action.openPopup === 'function')
        ? chrome.action.openPopup().then(() => 'opened').catch((error) => 'error:' + error.message)
        : 'unavailable'`
    );
    console.log('INFO  chrome.action.openPopup() ->', openPopupResult);
    if (openPopupResult === 'opened') {
      await sleep(500);
      const popupTargets = (await listTargets(port)).filter((t) => t.url === popupUrl);
      console.log('INFO  popup targets after action.openPopup():', popupTargets.map((t) => ({ type: t.type, id: t.id })));
      pass('Browser action popup opened through chrome.action.openPopup()');
    } else {
      console.log('INFO  Actual toolbar popup opening was not verified by headless Edge (manifest action.default_popup is set).');
    }
  } catch (error) {
    console.log('INFO  action.openPopup probe failed in headless:', error.message);
  }

  await writeFile(
    path.join(ARTIFACTS, 'e2e-report.json'),
    JSON.stringify({ edge: version.Browser, extensionId, checks: report }, null, 2) + '\n'
  );
  console.log(`\nAll E2E checks passed (${report.length}).`);
} catch (error) {
  console.error('\nE2E FAILED:', error?.stack || error);
  process.exitCode = 1;
} finally {
  try { popup?.close(); } catch {}
  try { sw?.close(); } catch {}
  try { await browser?.send('Browser.close'); } catch {}
  try { browser?.close(); } catch {}
  await sleep(500);
  try {
    execFileSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' });
  } catch {}
  await sleep(500);
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  console.log('Cleaned up isolated Edge profile and browser process.');
}
