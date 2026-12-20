import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

import { buildSearchUrl, normalizeQuery } from '../extension/lib/search.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT = path.join(ROOT, 'extension');

test('normalizeQuery trims and folds all whitespace to one space', () => {
  assert.equal(normalizeQuery('  B站  搜索\t测试\n第二行  '), 'B站 搜索 测试 第二行');
  assert.equal(normalizeQuery('\u3000\u00a0hello\u00a0\u00a0world\u3000'), 'hello world');
  assert.equal(normalizeQuery('   \n\t  '), '');
  assert.equal(normalizeQuery(''), '');
});

test('normalizeQuery removes invisible zero-width space, word joiner and BOM', () => {
  assert.equal(normalizeQuery('\uFEFFB站\u200B搜索\u2060'), 'B站搜索');
});

test('normalizeQuery keeps ZWJ/ZWNJ that are meaningful in emoji and scripts', () => {
  const family = '👨\u200D👩\u200D👧\u200D👦';
  assert.equal(normalizeQuery(`  ${family}  `), family);
  assert.equal(normalizeQuery('می\u200Cخواهم'), 'می\u200Cخواهم');
});

test('normalizeQuery tolerates non-string values', () => {
  for (const value of [undefined, null, 0, 123, [], {}, true]) {
    assert.equal(normalizeQuery(value), '');
  }
});

test('buildSearchUrl returns null for empty or whitespace-only input', () => {
  for (const value of ['', ' ', '\n\t', '\u3000', '\u200B\uFEFF', null, undefined]) {
    assert.equal(buildSearchUrl(value), null);
  }
});

test('buildSearchUrl points at Bilibili search and encodes the keyword', () => {
  const urlText = buildSearchUrl('  中文 & 符号 #1 + 100% 😀  ');
  assert.ok(urlText);
  const url = new URL(urlText);
  assert.equal(url.origin, 'https://search.bilibili.com');
  assert.equal(url.pathname, '/all');
  assert.equal(url.searchParams.get('keyword'), '中文 & 符号 #1 + 100% 😀');
  assert.equal(url.searchParams.get('keyword'), normalizeQuery('  中文 & 符号 #1 + 100% 😀  '));
  assert.equal(url.searchParams.size, 1);
});

test('buildSearchUrl can be passed directly to a URL and round-trips tricky text', () => {
  const tricky = 'a/b?c=d&e=f#g %20 "引号" <tag> \\ 反向';
  const url = new URL(buildSearchUrl(`  ${tricky}  `));
  assert.equal(url.searchParams.get('keyword'), tricky);
});

test('manifest uses MV3, one minimal permission, and has no host access', async () => {
  const manifest = JSON.parse(await readFile(path.join(EXT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'B站快捷搜索');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(manifest.permissions, ['contextMenus']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(manifest.web_accessible_resources, undefined);
  assert.equal(manifest.background.type, 'module');
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.equal(manifest.action.default_popup, 'popup.html');
  assert.ok(manifest.description.includes('非官方'));
});

test('all files referenced by the manifest exist and icons have the stated dimensions', async () => {
  const manifest = JSON.parse(await readFile(path.join(EXT, 'manifest.json'), 'utf8'));
  const files = new Set([
    manifest.background.service_worker,
    manifest.action.default_popup,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon)
  ]);

  for (const file of files) {
    await access(path.join(EXT, file));
  }

  for (const [size, file] of Object.entries(manifest.icons)) {
    const png = await readFile(path.join(EXT, file));
    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.equal(png.readUInt32BE(16), Number(size), `${file} width`);
    assert.equal(png.readUInt32BE(20), Number(size), `${file} height`);
  }
});

test('popup HTML only loads local extension scripts and styles', async () => {
  const html = await readFile(path.join(EXT, 'popup.html'), 'utf8');
  assert.match(html, /<script[^>]+type="module"[^>]+src="popup\.js"/);
  assert.match(html, /<link[^>]+rel="stylesheet"[^>]+href="popup\.css"/);
  assert.doesNotMatch(html, /https?:\/\//i);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, 'no inline scripts allowed by MV3 CSP');
  assert.doesNotMatch(html, /\son\w+\s*=/i, 'no inline event handlers');
});

test('background registers one top-level selection menu and searches when clicked', async () => {
  const events = { installed: [], startup: [], clicked: [] };
  const createdMenus = [];
  const tabCalls = [];
  let removeAllCalls = 0;

  globalThis.chrome = {
    contextMenus: {
      removeAll(callback) {
        removeAllCalls += 1;
        callback();
      },
      create(options, callback) {
        createdMenus.push(options);
        callback?.();
      },
      onClicked: {
        addListener(callback) {
          events.clicked.push(callback);
        }
      }
    },
    runtime: {
      lastError: null,
      onInstalled: {
        addListener(callback) {
          events.installed.push(callback);
        }
      },
      onStartup: {
        addListener(callback) {
          events.startup.push(callback);
        }
      }
    },
    tabs: {
      create(options) {
        tabCalls.push(options);
        return Promise.resolve({});
      }
    }
  };

  const backgroundUrl = pathToFileURL(path.join(EXT, 'background.js'));
  backgroundUrl.searchParams.set('test', String(Date.now()));
  await import(backgroundUrl.href);

  assert.equal(events.installed.length, 1);
  assert.equal(events.startup.length, 1);
  assert.equal(events.clicked.length, 1);

  events.installed[0]();
  assert.equal(removeAllCalls, 1);
  assert.equal(createdMenus.length, 1);
  assert.deepEqual(createdMenus[0], {
    id: 'bilibili-search-selection',
    title: '在 B 站搜索“%s”',
    contexts: ['selection']
  });
  assert.equal(createdMenus[0].parentId, undefined);

  const onClicked = events.clicked[0];
  onClicked({
    menuItemId: 'bilibili-search-selection',
    selectionText: '  B站 搜索测试  '
  });
  assert.equal(tabCalls.length, 1);
  const openedUrl = new URL(tabCalls[0].url);
  assert.equal(openedUrl.origin, 'https://search.bilibili.com');
  assert.equal(openedUrl.searchParams.get('keyword'), 'B站 搜索测试');

  onClicked({ menuItemId: 'bilibili-search-selection', selectionText: '   ' });
  onClicked({ menuItemId: 'some-other-menu', selectionText: '不应打开' });
  assert.equal(tabCalls.length, 1, 'empty selection / other menu must not open a tab');

  events.startup[0]();
  assert.equal(removeAllCalls, 2);
  assert.equal(createdMenus.length, 2);
});
