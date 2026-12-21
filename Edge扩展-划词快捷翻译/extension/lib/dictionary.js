import { findEnglishWord, normalizeText } from './text.js';

/**
 * Compact ECDICT data:
 *   entries: { lowerCaseWord: [phonetic, [sense, sense, ...]] }
 *   forms:   { inflectedForm: lemma }
 *
 * ECDICT is MIT licensed; its license text ships in extension/data/.
 */

let dictionaryPromise = null;

export async function loadDictionary({ url, fetchImpl = fetch } = {}) {
  if (!dictionaryPromise) {
    const target = url || chrome.runtime.getURL('data/ecdict-basic.json');
    dictionaryPromise = (async () => {
      const response = await fetchImpl(target);
      if (!response.ok) throw new Error(`dictionary HTTP ${response.status}`);
      return response.json();
    })().catch((error) => {
      dictionaryPromise = null;
      throw error;
    });
  }
  return dictionaryPromise;
}

export function resetDictionaryCache() {
  dictionaryPromise = null;
}

/**
 * Look up an English word in the offline dictionary.
 * Returns null when it is not covered, so the caller can fall back online.
 */
export function lookupInDictionary(dictionary, value) {
  const found = findEnglishWord(value);
  if (!found) return null;

  const entries = dictionary?.entries;
  const forms = dictionary?.forms;
  if (!entries || typeof entries !== 'object') return null;

  let entry = entries[found.key];
  let lemma = null;
  let phonetic = null;

  if (entry) {
    const maybeLemma = forms?.[found.key];
    if (maybeLemma && maybeLemma !== found.key && entries[maybeLemma]) lemma = maybeLemma;
    phonetic = entry[0] || null;
  } else {
    // The word itself has no headword (e.g. "went"): use its common lemma.
    const maybeLemma = forms?.[found.key];
    if (maybeLemma && entries[maybeLemma]) {
      entry = entries[maybeLemma];
      lemma = maybeLemma;
    }
  }

  if (!entry) return null;
  const senses = Array.isArray(entry[1]) ? entry[1] : [];
  if (!senses.length) return null;

  const result = {
    kind: 'dictionary',
    source: 'local',
    query: normalizeText(value),
    headword: found.display,
    phonetic,
    senses: senses.map((text) => ({ text })),
    translation: senses.join('\n')
  };
  if (lemma) result.lemma = lemma;
  return result;
}
