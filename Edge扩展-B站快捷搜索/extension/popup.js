import { buildSearchUrl, normalizeQuery } from './lib/search.js';

const form = document.getElementById('search-form');
const input = document.getElementById('search-input');
const button = document.getElementById('search-button');

function syncButtonState() {
  button.disabled = normalizeQuery(input.value) === '';
}

function focusInput() {
  input.focus({ preventScroll: true });
}

input.addEventListener('input', syncButtonState);

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const url = buildSearchUrl(input.value);
  if (!url) {
    focusInput();
    return;
  }

  try {
    await chrome.tabs.create({ url });
    window.close();
  } catch (error) {
    console.error('[B站快捷搜索] 打开搜索页失败：', error);
    focusInput();
    input.select();
  }
});

syncButtonState();
focusInput();
