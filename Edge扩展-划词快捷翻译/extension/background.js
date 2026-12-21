import { errorPayload } from './lib/errors.js';
import { loadDictionary } from './lib/dictionary.js';
import { loadCedict } from './lib/cedict.js';
import { loadSettings } from './lib/settings.js';
import { normalizeText } from './lib/text.js';
import { createTranslationService } from './lib/translation-service.js';

const MENU_ID = 'huaci-translate-selection';
const service = createTranslationService({ loadDictionary, loadCedict });

function reply(promise, sendResponse) {
  promise.then(sendResponse).catch((error) => {
    sendResponse({ ok: false, error: errorPayload(error) });
  });
  return true; // keeps the message channel open for the async response
}

async function handleTranslate(message) {
  const settings = await loadSettings();
  const text = normalizeText(message.text);
  const result = await service.translate(text, settings);
  return { ok: true, result };
}

async function handleTest() {
  const settings = await loadSettings();
  const result = await service.testProvider(settings);
  return { ok: true, result };
}

/* ------------------------------------------------- right-click translation */

/**
 * One top-level native context-menu item shown only when text is selected.
 * Recreated on install/update so duplicate items from older versions disappear.
 */
function registerContextMenu() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      {
        id: MENU_ID,
        title: '翻译“%s”',
        contexts: ['selection']
      },
      () => {
        if (chrome.runtime.lastError) {
          console.warn('[划词快捷翻译] 注册右键菜单失败：', chrome.runtime.lastError.message);
        }
      }
    );
  });
}

chrome.runtime.onInstalled.addListener(registerContextMenu);
chrome.runtime.onStartup.addListener(registerContextMenu);

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID) return;

  const text = normalizeText(info.selectionText || '');
  if (!text || !tab?.id) return;

  // The browser supplies selectionText from the real selection, which is more
  // reliable than reading window.getSelection() after a native menu click.
  // Send the request to the exact frame that owns the selection.
  chrome.tabs
    .sendMessage(tab.id, { type: 'showTranslation', text }, { frameId: info.frameId ?? 0 })
    .catch((error) => {
      console.warn(
        '[划词快捷翻译] 无法在页面显示结果（刚安装或刚更新扩展后，请先刷新网页）：',
        error?.message || error
      );
    });
});

/* --------------------------------------------------------- extension pages */

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return undefined;

  if (message.type === 'translate') {
    return reply(handleTranslate(message), sendResponse);
  }
  if (message.type === 'testProvider') {
    return reply(handleTest(), sendResponse);
  }
  if (message.type === 'openOptions') {
    chrome.runtime.openOptionsPage().catch((error) => {
      console.warn('[划词快捷翻译] 打开设置页失败：', error?.message || error);
    });
    sendResponse({ ok: true });
    return undefined;
  }
  return undefined;
});
