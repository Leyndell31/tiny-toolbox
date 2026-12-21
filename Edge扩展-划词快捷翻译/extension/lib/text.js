/** Text helpers shared by the extension UIs and the service worker. */

export const MAX_TEXT_LENGTH = 1000;

/**
 * Choose a translation direction for a piece of text.
 *   - text containing Han characters (and no Japanese kana / Korean Hangul) -> English
 *   - everything else (English, German, Russian, Japanese with kana, Korean...) -> Simplified Chinese
 *
 * This is intentionally a lightweight script check, not full language detection.
 */
export function detectTargetLanguage(value) {
  const text = normalizeText(value);
  if (!text) return 'zh';
  // Kana or Hangul means it is probably Japanese/Korean, not Chinese, so keep Chinese as target.
  if (/[\u3040-\u30ff\u31f0-\u31ff\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/u.test(text)) {
    return 'zh';
  }
  if (/\p{Script=Han}/u.test(text)) return 'en';
  return 'zh';
}

/**
 * Normalize text from a selection or textarea without destroying meaningful
 * characters: line breaks are kept (collapsed to at most one blank line),
 * spaces are folded, and no zero-width joiner is removed from inside a word.
 */
export function normalizeText(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function textLength(value) {
  return Array.from(normalizeText(value)).length;
}

/**
 * Return the lower-case dictionary key and a display form when the selection
 * is a single English word (surrounding quotes/brackets/punctuation allowed).
 *
 * Examples:
 *   "  Hello! "  -> { key: 'hello', display: 'Hello' }
 *   "don't"      -> { key: "don't", display: "don't" }
 *   "well-known" -> { key: 'well-known', display: 'well-known' }
 *   "two words"  -> null
 */
export function findEnglishWord(value) {
  let candidate = normalizeText(value)
    .replace(/[\u200b\u2060\ufeff]/g, '')
    .normalize('NFKC')
    .trim();

  if (!candidate || candidate.includes('\n')) return null;

  candidate = candidate
    .replace(/^[\s"'“”‘’(\[{<]+/u, '')
    .replace(/[\s"'“”‘’)\]}>,.;:!?]+$/u, '')
    .replace(/[’‘]/g, "'");

  if (!candidate) return null;
  if (!/^[A-Za-z]+(?:'[A-Za-z]+)*(?:-[A-Za-z]+(?:'[A-Za-z]+)*)*$/.test(candidate)) {
    return null;
  }

  return { key: candidate.toLowerCase(), display: candidate };
}

/**
 * Whether a string is worth sending to a translation service.
 * Pure numbers/punctuation/emoji are skipped; Chinese is now eligible (Chinese -> English).
 */
export function isTranslatableText(value) {
  const text = normalizeText(value);
  if (!text || textLength(text) > MAX_TEXT_LENGTH) return false;

  const letters = Array.from(text).filter((char) => /\p{L}/u.test(char));
  return letters.length > 0;
}
