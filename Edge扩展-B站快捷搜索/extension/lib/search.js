/**
 * Pure search helpers shared by the service worker and the action popup.
 * Keeping these functions free of chrome.* globals makes them easy to test.
 */

export const SEARCH_URL_PREFIX = 'https://search.bilibili.com/all?keyword=';

/**
 * Turn arbitrary input or selection text into one clean search phrase.
 * - removes invisible zero-width space / word-joiner / BOM characters
 * - keeps ZWJ and ZWNJ because they are meaningful inside emoji and some scripts
 * - turns all whitespace runs (including line breaks) into a single space
 * - trims leading and trailing whitespace
 */
export function normalizeQuery(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u200B\u2060\uFEFF]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * Build the public Bilibili search-results URL for a query.
 * Returns null when the query is empty or only whitespace.
 */
export function buildSearchUrl(value) {
  const query = normalizeQuery(value);
  if (!query) return null;
  return SEARCH_URL_PREFIX + encodeURIComponent(query);
}
