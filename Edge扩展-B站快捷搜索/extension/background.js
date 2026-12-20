import { buildSearchUrl } from './lib/search.js';

const MENU_ID = 'bilibili-search-selection';

/**
 * Register one top-level selection command. Recreating on install/update
 * avoids duplicate items and picks up a changed title after an extension
 * update.
 */
function registerContextMenu() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      {
        id: MENU_ID,
        title: '在 B 站搜索“%s”',
        contexts: ['selection']
      },
      () => {
        if (chrome.runtime.lastError) {
          console.warn(
            '[B站快捷搜索] 注册右键菜单失败：',
            chrome.runtime.lastError.message
          );
        }
      }
    );
  });
}

chrome.runtime.onInstalled.addListener(registerContextMenu);
chrome.runtime.onStartup.addListener(registerContextMenu);

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId !== MENU_ID) return;

  const url = buildSearchUrl(info.selectionText || '');
  if (!url) return;

  chrome.tabs.create({ url }).catch((error) => {
    console.error('[B站快捷搜索] 打开搜索页失败：', error);
  });
});
