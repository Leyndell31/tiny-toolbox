import { normalizeText } from './text.js';

/**
 * Compact CC-CEDICT data (CC BY-SA 4.0):
 *   entries: [
 *     [traditional, simplified or null when same, tone-marked pinyin, definitions[]],
 *     ...
 *   ]
 *
 * The file is cc-cedict.json; license/notice files ship in extension/data/.
 * A lookup index is built lazily once per loaded JSON object.
 */

let cedictPromise = null;
const indexCache = new WeakMap();

export async function loadCedict({ url, fetchImpl = fetch } = {}) {
  if (!cedictPromise) {
    const target = url || chrome.runtime.getURL('data/cc-cedict.json');
    cedictPromise = (async () => {
      const response = await fetchImpl(target);
      if (!response.ok) throw new Error(`CC-CEDICT HTTP ${response.status}`);
      return response.json();
    })().catch((error) => {
      cedictPromise = null;
      throw error;
    });
  }
  return cedictPromise;
}

export function resetCedictCache() {
  cedictPromise = null;
}

function buildIndex(dictionary) {
  const index = new Map();
  const rows = Array.isArray(dictionary?.entries) ? dictionary.entries : [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 4) continue;
    const [traditional, simplified, pinyin, definitions] = row;
    if (typeof traditional !== 'string' || !traditional || !Array.isArray(definitions)) continue;
    const record = {
      traditional,
      simplified: simplified || traditional,
      pinyin: typeof pinyin === 'string' ? pinyin : '',
      definitions: definitions.filter((item) => typeof item === 'string' && item.trim())
    };
    if (!record.definitions.length) continue;

    const keys = simplified && simplified !== traditional ? [traditional, simplified] : [traditional];
    for (const key of keys) {
      let list = index.get(key);
      if (!list) {
        list = [];
        index.set(key, list);
      }
      list.push(record);
    }
  }
  return index;
}

function indexFor(dictionary) {
  if (!dictionary || typeof dictionary !== 'object') return new Map();
  let index = indexCache.get(dictionary);
  if (!index) {
    index = buildIndex(dictionary);
    indexCache.set(dictionary, index);
  }
  return index;
}

/**
 * Exact simplified/traditional Chinese lookup. Sentences and free compounds
 * that are not CC-CEDICT headwords return null and fall through to online MT.
 */
export function lookupInCedict(dictionary, value) {
  const query = normalizeText(value);
  if (!query || !/\p{Script=Han}/u.test(query)) return null;

  const records = indexFor(dictionary).get(query);
  if (!records?.length) return null;

  const entries = records.map((record) => ({
    traditional: record.traditional,
    simplified: record.simplified,
    pinyin: record.pinyin,
    definitions: [...record.definitions]
  }));
  return {
    kind: 'cedict',
    source: 'cc-cedict',
    query,
    headword: query,
    entries,
    translation: entries.flatMap((entry) => entry.definitions).join('\n')
  };
}
