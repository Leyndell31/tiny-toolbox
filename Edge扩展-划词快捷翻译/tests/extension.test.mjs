import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { access, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  detectTargetLanguage,
  findEnglishWord,
  isTranslatableText,
  MAX_TEXT_LENGTH,
  normalizeText,
  textLength
} from '../extension/lib/text.js';
import {
  getDefaultSettings,
  hasCredentials,
  mergeSettings,
  ONLINE_PROVIDERS
} from '../extension/lib/settings.js';
import {
  VOLC_TARGET_CODES,
  buildVolcengineRequest,
  formatVolcDate,
  volcengineTranslate
} from '../extension/lib/volcengine.js';
import {
  BAIDU_ENDPOINT,
  BAIDU_TARGET_CODES,
  baiduTranslate,
  buildBaiduRequest,
  md5Hex
} from '../extension/lib/baidu.js';
import { lookupInDictionary } from '../extension/lib/dictionary.js';
import { lookupInCedict } from '../extension/lib/cedict.js';
import {
  getSpeechEntries,
  guessSpeechLang,
  normalizeSpeechLang,
  pickVoice,
  preferredVoiceFor,
  voicesForLanguage
} from '../extension/lib/speech.js';
import { createTranslationService } from '../extension/lib/translation-service.js';
import { TranslateError } from '../extension/lib/errors.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT = path.join(ROOT, 'extension');
const DICT = JSON.parse(await readFile(path.join(EXT, 'data', 'ecdict-basic.json'), 'utf8'));
const CEDICT = JSON.parse(await readFile(path.join(EXT, 'data', 'cc-cedict.json'), 'utf8'));

function jsonResponse(data, { ok = true, status = 200 } = {}) {
  return { ok, status, async text() { return JSON.stringify(data); } };
}

const TEST_VOLC = { accessKeyId: 'AKTEST', secretAccessKey: 'secret-test-value' };
const TEST_BAIDU = { appId: '20261221000123456', secretKey: 'baidu-secret-test-value' };

function volcSettings() {
  return mergeSettings({
    enabledProviders: ['volcengine'],
    primaryProvider: 'volcengine',
    volcengine: TEST_VOLC
  });
}

function baiduSettings() {
  return mergeSettings({
    enabledProviders: ['baidu'],
    primaryProvider: 'baidu',
    baidu: TEST_BAIDU
  });
}

function bothSettings() {
  return mergeSettings({
    enabledProviders: ['volcengine', 'baidu'],
    volcengine: TEST_VOLC,
    baidu: TEST_BAIDU
  });
}

function volcOk(dst, detected = 'en') {
  return jsonResponse({ TranslationList: [{ Translation: dst, DetectedSourceLanguage: detected }], ResponseMetadata: { Error: null } });
}

function baiduOk(dst, from = 'en', to = 'zh') {
  return jsonResponse({ from, to, trans_result: [{ dst }] });
}

/** Independent Node crypto implementation of Volcengine v4 signing for the fixed test key. */
function referenceVolcSignature(now, body) {
  const xDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const shortDate = xDate.slice(0, 8);
  const payloadHash = createHash('sha256').update(body, 'utf8').digest('hex');
  const canonicalHeaders =
    'content-type:application/json\n' +
    'host:translate.volcengineapi.com\n' +
    `x-content-sha256:${payloadHash}\n` +
    `x-date:${xDate}\n`;
  const signedHeaders = 'content-type;host;x-content-sha256;x-date';
  const canonicalRequest =
    `POST\n/\nAction=TranslateText&Version=2020-06-01\n` +
    `${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const scope = `${shortDate}/cn-north-1/translate/request`;
  const stringToSign =
    `HMAC-SHA256\n${xDate}\n${scope}\n` +
    createHash('sha256').update(canonicalRequest, 'utf8').digest('hex');
  const kDate = createHmac('sha256', 'secret-test-value').update(shortDate).digest();
  const kRegion = createHmac('sha256', kDate).update('cn-north-1').digest();
  const kService = createHmac('sha256', kRegion).update('translate').digest();
  const kSigning = createHmac('sha256', kService).update('request').digest();
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  return { xDate, payloadHash, scope, signature };
}

/* ------------------------------------------------------------------ text */

test('normalizeText folds spaces/newlines while keeping useful structure', () => {
  assert.equal(normalizeText('  hello \t  world  '), 'hello world');
  assert.equal(normalizeText('first line\r\n\r\n\r\nsecond line'), 'first line\n\nsecond line');
  assert.equal(normalizeText('a\u00a0b\u202fc'), 'a b c');
  assert.equal(normalizeText('   \n\t '), '');
  for (const value of [null, undefined, 123, {}, []]) assert.equal(normalizeText(value), '');
});

test('findEnglishWord handles case, quotes, apostrophes, hyphens and rejects phrases', () => {
  assert.deepEqual(findEnglishWord('  "Hello!" '), { key: 'hello', display: 'Hello' });
  assert.equal(findEnglishWord('Don’t').key, "don't");
  assert.equal(findEnglishWord('well-known').key, 'well-known');
  assert.equal(findEnglishWord('two words'), null);
  assert.equal(findEnglishWord('你好'), null);
  assert.equal(findEnglishWord('hello\nworld'), null);
  assert.equal(findEnglishWord('12345'), null);
  assert.equal(findEnglishWord('Hello.').key, 'hello');
});

test('isTranslatableText accepts Chinese, English, German, Russian and Japanese; skips numerals/emoji', () => {
  assert.equal(isTranslatableText('hello world'), true);
  assert.equal(isTranslatableText('Grüße aus Köln'), true);
  assert.equal(isTranslatableText('Привет мир'), true);
  assert.equal(isTranslatableText('你好世界'), true);
  assert.equal(isTranslatableText('我用 Python 写程序'), true);
  assert.equal(isTranslatableText('こんにちは'), true);
  assert.equal(isTranslatableText('12345 !!!'), false);
  assert.equal(isTranslatableText('😀😀'), false);
  assert.equal(isTranslatableText(''), false);
  assert.equal(isTranslatableText('a'.repeat(MAX_TEXT_LENGTH + 1)), false);
  assert.equal(textLength('a'.repeat(MAX_TEXT_LENGTH)), MAX_TEXT_LENGTH);
});

test('detectTargetLanguage sends Han text to English and other text to Chinese', () => {
  assert.equal(detectTargetLanguage('hello world'), 'zh');
  assert.equal(detectTargetLanguage('Grüße aus Köln'), 'zh');
  assert.equal(detectTargetLanguage('Привет мир'), 'zh');
  assert.equal(detectTargetLanguage('你好世界'), 'en');
  assert.equal(detectTargetLanguage('我用 Python 写程序'), 'en');
  assert.equal(detectTargetLanguage('  中文。  '), 'en');
  // Kana/Hangul mark Japanese/Korean rather than Chinese, so keep Chinese as target.
  assert.equal(detectTargetLanguage('こんにちは世界'), 'zh');
  assert.equal(detectTargetLanguage('안녕하세요'), 'zh');
  assert.equal(detectTargetLanguage('你好，こんにちは'), 'zh');
  assert.equal(detectTargetLanguage(''), 'zh');
  assert.deepEqual(VOLC_TARGET_CODES, { zh: 'zh', en: 'en' });
});

test('getSpeechEntries adds separate source and translation entries with their own language voices', () => {
  assert.deepEqual(getSpeechEntries({ kind: 'dictionary', headword: 'hello', query: 'hello' }), [
    { role: 'word', text: 'hello', lang: 'en-US', label: '朗读单词' }
  ]);

  // Combined dictionary + online translation: word speaker for the headword, target speaker for API text.
  assert.deepEqual(getSpeechEntries({
    kind: 'combined', query: 'hello', dictionary: { headword: 'hello' },
    onlineTranslation: { source: 'volcengine', translatedText: '喂，你好', targetLanguage: 'zh' }
  }), [
    { role: 'word', text: 'hello', lang: 'en-US', label: '朗读单词' },
    { role: 'target', text: '喂，你好', lang: 'zh-CN', label: '朗读译文', provider: 'volcengine' }
  ]);
  // Both online results produce separate target speakers, keyed to their provider.
  assert.deepEqual(getSpeechEntries({
    kind: 'combined', query: 'hello', dictionary: { headword: 'hello' },
    onlineTranslations: [
      { source: 'volcengine', translatedText: '喂，你好', targetLanguage: 'zh' },
      { source: 'baidu', translatedText: '你好，喂', targetLanguage: 'zh' }
    ]
  }), [
    { role: 'word', text: 'hello', lang: 'en-US', label: '朗读单词' },
    { role: 'target', text: '喂，你好', lang: 'zh-CN', label: '朗读译文', provider: 'volcengine' },
    { role: 'target', text: '你好，喂', lang: 'zh-CN', label: '朗读译文', provider: 'baidu' }
  ]);
  assert.deepEqual(getSpeechEntries({
    kind: 'combined', query: 'hello', dictionary: { headword: 'hello' }, onlineTranslation: null,
    translationError: { code: 'NO_CREDENTIALS', message: 'missing key' }
  }), [
    { role: 'word', text: 'hello', lang: 'en-US', label: '朗读单词' }
  ]);

  // Chinese -> English combined result: Chinese dictionary headword + English API translation.
  assert.deepEqual(getSpeechEntries({
    kind: 'combined', query: '搜索', dictionary: { kind: 'cedict', headword: '搜索' },
    onlineTranslation: { source: 'volcengine', translatedText: 'search', targetLanguage: 'en' }
  }), [
    { role: 'word', text: '搜索', lang: 'zh-CN', label: '朗读原文' },
    { role: 'target', text: 'search', lang: 'en-US', label: '朗读译文', provider: 'volcengine' }
  ]);

  // English -> Chinese: English source voice after the original text, Chinese target voice after the translation.
  assert.deepEqual(getSpeechEntries({
    kind: 'translation', source: 'volcengine', query: 'DeepSeek', translatedText: '深度搜索', translation: '深度搜索',
    detectedLanguage: 'en', targetLanguage: 'zh'
  }), [
    { role: 'source', text: 'DeepSeek', lang: 'en-US', label: '朗读原文' },
    { role: 'target', text: '深度搜索', lang: 'zh-CN', label: '朗读译文', provider: 'volcengine' }
  ]);
  // A short phrase with two online results: one source speaker, two provider-specific target speakers.
  assert.deepEqual(getSpeechEntries({
    kind: 'multi', query: 'Good morning', targetLanguage: 'zh',
    translations: [
      { source: 'volcengine', translatedText: '早上好（火山）', targetLanguage: 'zh' },
      { source: 'baidu', translatedText: '早上好（百度）', targetLanguage: 'zh' }
    ]
  }), [
    { role: 'source', text: 'Good morning', lang: 'en-US', label: '朗读原文' },
    { role: 'target', text: '早上好（火山）', lang: 'zh-CN', label: '朗读译文', provider: 'volcengine' },
    { role: 'target', text: '早上好（百度）', lang: 'zh-CN', label: '朗读译文', provider: 'baidu' }
  ]);

  // Chinese -> English reverses the voices.
  assert.deepEqual(getSpeechEntries({
    kind: 'translation', query: '你好，世界', translatedText: 'Hello, world', detectedLanguage: 'zh-Hans', targetLanguage: 'en'
  }), [
    { role: 'source', text: '你好，世界', lang: 'zh-CN', label: '朗读原文' },
    { role: 'target', text: 'Hello, world', lang: 'en-US', label: '朗读译文', provider: '' }
  ]);

  // German source uses a German voice; other detected codes normalize to BCP-47 tags.
  const german = getSpeechEntries({ kind: 'translation', query: 'Guten Morgen', translatedText: '早上好', detectedLanguage: 'de', targetLanguage: 'zh' });
  assert.equal(german[0].lang, 'de-DE');
  assert.equal(german[1].lang, 'zh-CN');

  // Old cached results lacking detectedLanguage/targetLanguage fall back to script guesses.
  const legacy = getSpeechEntries({ kind: 'translation', query: 'DeepSeek', translatedText: '深度搜索' });
  assert.equal(legacy[0].lang, 'en-US');
  assert.equal(legacy[1].lang, 'zh-CN');
  assert.equal(getSpeechEntries({ kind: 'translation', query: '你好', translatedText: 'Hello' })[0].lang, 'zh-CN');

  assert.deepEqual(getSpeechEntries({ kind: 'translation', query: '   ', translatedText: '   ' }), []);
  assert.deepEqual(getSpeechEntries({ kind: 'dictionary', headword: '' }), []);
  assert.deepEqual(getSpeechEntries(null), []);
  assert.equal(normalizeSpeechLang('zh-Hans'), 'zh-CN');
  assert.equal(normalizeSpeechLang('en'), 'en-US');
  assert.equal(normalizeSpeechLang('pt-BR'), 'pt-BR');
  assert.equal(guessSpeechLang('こんにちは'), 'ja-JP');
  assert.equal(guessSpeechLang('Привет'), 'ru-RU');
});

test('pickVoice/preferredVoiceFor use a saved installed voice first, then locale fallback', () => {
  const voices = [
    { name: 'English (UK)', lang: 'en-GB', voiceURI: 'voice-en-gb' },
    { name: '中文（普通话）', lang: 'zh-CN', voiceURI: 'voice-zh-cn', default: true },
    { name: 'English (US)', lang: 'en-US', voiceURI: 'voice-en-us' },
    { name: '中文（女声在线）', lang: 'zh-CN', voiceURI: 'voice-zh-female', localService: false },
    { name: 'Deutsch', lang: 'de-DE', voiceURI: 'voice-de-de' }
  ];
  assert.equal(pickVoice(voices, 'en-US').name, 'English (US)');
  assert.equal(pickVoice(voices, 'zh-CN').name, '中文（普通话）');
  assert.equal(pickVoice(voices, 'en-AU').name, 'English (UK)');
  // A saved English voice overrides the default exact-locale match.
  assert.equal(pickVoice(voices, 'en-US', 'voice-en-gb').name, 'English (UK)');
  assert.equal(pickVoice(voices, 'en-US', 'English (UK)').name, 'English (UK)', 'voice names are accepted too');
  // A saved voice of the wrong language is ignored, and a missing voice falls back.
  assert.equal(pickVoice(voices, 'en-US', 'voice-zh-cn').name, 'English (US)');
  assert.equal(pickVoice(voices, 'en-US', 'not-installed').name, 'English (US)');
  assert.equal(pickVoice(voices, 'zh-CN', 'voice-zh-female').name, '中文（女声在线）');
  assert.deepEqual(preferredVoiceFor('en-GB', { englishVoice: 'voice-en-gb', chineseVoice: 'voice-zh-female' }), 'voice-en-gb');
  assert.equal(preferredVoiceFor('zh-CN', { englishVoice: 'voice-en-gb', chineseVoice: 'voice-zh-female' }), 'voice-zh-female');
  assert.equal(preferredVoiceFor('de-DE', { englishVoice: 'voice-en-gb', chineseVoice: 'voice-zh-female' }), '');
  assert.deepEqual(voicesForLanguage(voices, 'en').map((voice) => voice.name), ['English (UK)', 'English (US)']);
  assert.deepEqual(voicesForLanguage(voices, 'zh-CN').map((voice) => voice.name), ['中文（普通话）', '中文（女声在线）']);
  assert.deepEqual(voicesForLanguage(voices, 'fr'), []);
  assert.deepEqual(voicesForLanguage(null, 'en'), []);
  assert.equal(pickVoice([], 'en-US'), null);
  assert.equal(pickVoice(undefined, 'en-US'), null);
  assert.equal(pickVoice([{ lang: 'fr-FR' }], 'en-US'), null);
});

/* --------------------------------------------------------------- settings */

test('mergeSettings supports two enabled sources and drops Azure/unknown data', () => {
  assert.deepEqual(ONLINE_PROVIDERS, ['volcengine', 'baidu']);
  const defaults = getDefaultSettings();
  assert.deepEqual(mergeSettings(undefined), defaults);
  assert.deepEqual(defaults.enabledProviders, ['volcengine', 'baidu']);
  assert.equal('primaryProvider' in defaults, false, 'there is no primary/backup order anymore');
  assert.deepEqual(Object.keys(defaults).sort(), ['baidu', 'enabledProviders', 'speech', 'volcengine']);
  assert.equal('azure' in defaults, false);
  assert.equal('provider' in defaults, false);

  const merged = mergeSettings({
    provider: 'azure',
    autoTranslateSelection: false,
    azure: { apiKey: 'old-key', region: 'eastasia', endpoint: 'global' },
    enabledProviders: ['baidu', 'azure', 'baidu', 'volcengine'],
    volcengine: { accessKeyId: ' ak ', secretAccessKey: ' sk ' },
    baidu: { appId: ' 123456 ', secretKey: ' bk ' },
    speech: { englishVoice: ' voice-en-gb ', chineseVoice: 'voice-zh-female', extra: 'ignored' },
    extra: true
  });
  assert.deepEqual(merged.enabledProviders, ['volcengine', 'baidu']);
  assert.equal('primaryProvider' in merged, false, 'old primaryProvider is dropped');
  assert.equal('provider' in merged, false);
  assert.equal('azure' in merged, false, 'the removed Azure source is dropped');
  assert.equal('autoTranslateSelection' in merged, false, 'legacy auto-translate setting is dropped');
  assert.equal(merged.volcengine.accessKeyId, 'ak');
  assert.equal(merged.volcengine.secretAccessKey, 'sk');
  assert.equal(merged.baidu.appId, '123456');
  assert.equal(merged.baidu.secretKey, 'bk');
  assert.equal(merged.speech.englishVoice, 'voice-en-gb');
  assert.equal(merged.speech.chineseVoice, 'voice-zh-female');
  assert.deepEqual(Object.keys(merged.speech).sort(), ['chineseVoice', 'englishVoice']);
  assert.deepEqual(Object.keys(merged).sort(), ['baidu', 'enabledProviders', 'speech', 'volcengine']);
  assert.deepEqual(mergeSettings({ speech: { englishVoice: 42, chineseVoice: null } }).speech, { englishVoice: '', chineseVoice: '' });
  assert.deepEqual(mergeSettings({ enabledProviders: ['unknown'] }).enabledProviders, []);
  assert.equal('primaryProvider' in mergeSettings({ enabledProviders: ['baidu'], primaryProvider: 'volcengine' }), false);
  assert.equal('primaryProvider' in mergeSettings({ enabledProviders: [], primaryProvider: 'baidu' }), false);
});

test('migrates v0.9 single-choice settings to simultaneously enabled sources', () => {
  const fromVolcWithBoth = mergeSettings({
    provider: 'volcengine',
    volcengine: TEST_VOLC,
    baidu: TEST_BAIDU
  });
  assert.deepEqual(fromVolcWithBoth.enabledProviders, ['volcengine', 'baidu']);
  assert.equal('primaryProvider' in fromVolcWithBoth, false);

  const fromBaiduWithBoth = mergeSettings({
    provider: 'baidu',
    volcengine: TEST_VOLC,
    baidu: TEST_BAIDU
  });
  assert.deepEqual(fromBaiduWithBoth.enabledProviders, ['volcengine', 'baidu']);
  assert.equal('primaryProvider' in fromBaiduWithBoth, false);

  const volcOnly = mergeSettings({ provider: 'volcengine', volcengine: TEST_VOLC });
  assert.deepEqual(volcOnly.enabledProviders, ['volcengine']);
  const baiduOnly = mergeSettings({ provider: 'baidu', baidu: TEST_BAIDU });
  assert.deepEqual(baiduOnly.enabledProviders, ['baidu']);
  const noCredentials = mergeSettings({ provider: 'baidu' });
  assert.deepEqual(noCredentials.enabledProviders, ['baidu']);
  assert.deepEqual(noCredentials.baidu, { appId: '', secretKey: '' });
  const legacyDefault = mergeSettings({ provider: 'azure' });
  assert.deepEqual(legacyDefault.enabledProviders, ['volcengine', 'baidu']);
  // v0.10 already had enabledProviders; its primaryProvider is ignored so both results show together.
  const v010 = mergeSettings({ enabledProviders: ['volcengine', 'baidu'], primaryProvider: 'baidu', ...fromVolcWithBoth });
  assert.deepEqual(v010.enabledProviders, ['volcengine', 'baidu']);
  assert.equal('primaryProvider' in v010, false);
});

test('hasCredentials checks the requested/enabled provider credentials', () => {
  const s = mergeSettings({ enabledProviders: ['volcengine', 'baidu'] });
  assert.equal(hasCredentials(s), false);
  assert.equal(hasCredentials(s, 'baidu'), false);
  s.volcengine.accessKeyId = 'ak';
  assert.equal(hasCredentials(s), false, 'secret is required too');
  s.volcengine.secretAccessKey = 'sk';
  assert.equal(hasCredentials(s), true);
  assert.equal(hasCredentials(s, 'baidu'), false);
  s.baidu.appId = 'app-id';
  assert.equal(hasCredentials(s, 'baidu'), false, 'Baidu secret key is required too');
  s.baidu.secretKey = 'secret-key';
  assert.equal(hasCredentials(s, 'baidu'), true);
  assert.equal(hasCredentials(s), true);
  assert.equal(hasCredentials(baiduSettings()), true, 'single enabled Baidu becomes the default check');
  assert.equal(hasCredentials(mergeSettings({ enabledProviders: [] })), false);
  assert.equal(hasCredentials(s, 'azure'), false);
});

/* -------------------------------------------------------------- dictionary */

test('bundled ECDICT data is present, attributable and covers common words', async () => {
  assert.ok(Object.keys(DICT.entries).length > 50000);
  assert.ok(Object.keys(DICT.forms).length > 40000);
  assert.equal(DICT.source.name, 'ECDICT');
  assert.equal(DICT.source.license, 'MIT');
  const license = await readFile(path.join(EXT, 'data', 'ECDICT-LICENSE.txt'), 'utf8');
  assert.match(license, /MIT License/);
  assert.match(license, /Permission is hereby granted/);
  assert.ok((await stat(path.join(EXT, 'data', 'ecdict-basic.json'))).size < 8_000_000);
});

test('bundled CC-CEDICT data is present, licensed and carries attribution', async () => {
  assert.equal(CEDICT.version, 1);
  assert.equal(CEDICT.source.name, 'CC-CEDICT');
  assert.equal(CEDICT.source.license, 'CC BY-SA 4.0');
  assert.equal(CEDICT.source.date, '2026-12-21T10:02:36Z');
  assert.equal(CEDICT.source.sourceSha256, 'dca71996915c1167f14d2dad553a5fb31d5a074aebd78a403169e2e688cd18e6');
  assert.equal(CEDICT.entries.length, 125611);
  assert.ok((await stat(path.join(EXT, 'data', 'cc-cedict.json'))).size < 12_000_000);
  const license = await readFile(path.join(EXT, 'data', 'CC-BY-SA-4.0.txt'), 'utf8');
  assert.match(license, /Attribution-ShareAlike 4\.0 International/);
  assert.match(license, /Creative Commons Corporation/);
  const notice = await readFile(path.join(EXT, 'data', 'CC-CEDICT-NOTICE.txt'), 'utf8');
  assert.match(notice, /CC-CEDICT contributors and MDBG/);
  assert.match(notice, /Paul Andrew Denisowski/);
  assert.match(notice, /CC BY-SA 4\.0/);
  assert.match(notice, /No definitions were removed/);
});

test('lookupInCedict returns simplified/traditional headwords, tone-marked pinyin and English definitions', () => {
  const search = lookupInCedict(CEDICT, '搜索');
  assert.equal(search.kind, 'cedict');
  assert.equal(search.source, 'cc-cedict');
  assert.equal(search.headword, '搜索');
  assert.equal(search.query, '搜索');
  assert.equal(search.entries.length, 1);
  assert.equal(search.entries[0].traditional, '搜索');
  assert.equal(search.entries[0].simplified, '搜索');
  assert.equal(search.entries[0].pinyin, 'sōu suǒ');
  assert.match(search.entries[0].definitions[0], /to search/);
  assert.match(search.translation, /to search/);

  // Traditional input finds the same headword record; the stored record keeps both forms.
  const traditional = lookupInCedict(CEDICT, '搜尋');
  assert.equal(traditional.entries.length, 1);
  assert.equal(traditional.entries[0].traditional, '搜尋');
  assert.equal(traditional.entries[0].simplified, '搜寻');
  assert.equal(traditional.entries[0].pinyin, 'sōu xún');
  assert.match(traditional.entries[0].definitions[0], /to search/);

  // Multiple homographs are all preserved (Apple the company + apple the fruit).
  const apple = lookupInCedict(CEDICT, '苹果');
  assert.equal(apple.entries.length, 2);
  assert.ok(apple.entries.every((entry) => entry.traditional === '蘋果' && entry.simplified === '苹果'));
  assert.ok(apple.entries.some((entry) => entry.definitions.some((def) => /Apple \(American tech company\)/.test(def))));
  assert.ok(apple.entries.some((entry) => entry.definitions.includes('apple')));
  assert.deepEqual(lookupInCedict(CEDICT, '蘋果').entries, apple.entries);
  assert.equal(apple.entries[0].pinyin, 'Píng guǒ');
  assert.equal(apple.entries[1].pinyin, 'píng guǒ');

  // Free compounds / sentences / non-Chinese text are not dictionary entries.
  assert.equal(lookupInCedict(CEDICT, '深度搜索'), null);
  assert.equal(lookupInCedict(CEDICT, '这是一个没有词条的句子'), null);
  assert.equal(lookupInCedict(CEDICT, 'hello'), null);
  assert.equal(lookupInCedict(CEDICT, '   '), null);
  assert.equal(lookupInCedict(null, '搜索'), null);

  // Tone marks: ü and standard placement rules.
  assert.equal(lookupInCedict(CEDICT, '你好').entries[0].pinyin, 'nǐ hǎo');
  assert.equal(lookupInCedict(CEDICT, '机器学习').entries[0].pinyin, 'jī qì xué xí');
});

test('offline dictionary returns phonetics, multiple senses, headword and lemmas', () => {
  const run = lookupInDictionary(DICT, 'run');
  assert.equal(run.kind, 'dictionary');
  assert.equal(run.source, 'local');
  assert.equal(run.headword, 'run');
  assert.ok(run.phonetic);
  assert.ok(run.senses.length >= 2);
  assert.match(run.translation, /跑/);

  const hello = lookupInDictionary(DICT, '  "Hello!" ');
  assert.equal(hello.headword, 'Hello');
  assert.match(hello.translation, /喂|你好/);

  const went = lookupInDictionary(DICT, 'went');
  assert.equal(went.lemma, 'go');
  assert.equal(went.headword, 'went');
  assert.match(went.translation, /去|走|进行|go/i);

  const running = lookupInDictionary(DICT, 'running');
  assert.equal(running.lemma, 'run');
  assert.ok(running.phonetic);
  assert.match(running.translation, /跑|赛跑|运转/);

  assert.equal(lookupInDictionary(DICT, 'two words'), null);
  assert.equal(lookupInDictionary(DICT, 'zzzznotarealword'), null);
  assert.equal(lookupInDictionary(DICT, '你好'), null);
});

/* ---------------------------------------------------------- online providers */

test('Volcengine signed request matches an independent Node crypto implementation', async () => {
  const now = new Date('2026-12-21T18:52:30.000Z');
  const text = 'Hello world';
  const request = await buildVolcengineRequest({
    accessKeyId: 'AKTEST',
    secretAccessKey: 'secret-test-value',
    text,
    now
  });
  const body = JSON.stringify({ TargetLanguage: 'zh', TextList: [text] });
  const expected = referenceVolcSignature(now, body);

  assert.equal(request.url, 'https://translate.volcengineapi.com/?Action=TranslateText&Version=2020-06-01');
  assert.equal(request.method, 'POST');
  assert.equal(request.body, body);
  assert.equal(request.headers['X-Date'], '20261221T185230Z');
  assert.equal(request.headers['X-Date'], expected.xDate);
  assert.equal(request.headers['X-Content-Sha256'], expected.payloadHash);
  assert.equal(request.headers['Content-Type'], 'application/json');
  assert.equal(
    request.headers.Authorization,
    `HMAC-SHA256 Credential=AKTEST/${expected.scope}, SignedHeaders=content-type;host;x-content-sha256;x-date, Signature=${expected.signature}`
  );
  assert.equal(formatVolcDate(now), '20261221T185230Z');
});

test('Volcengine translate parses a successful reply and includes detected language', async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return jsonResponse({
      TranslationList: [{ Translation: '你好，世界', DetectedSourceLanguage: 'en' }],
      ResponseMetadata: { Error: null, RequestId: 'test-request' }
    });
  };
  const result = await volcengineTranslate('Hello, world', volcSettings(), { fetchImpl });
  assert.match(captured.url, /^https:\/\/translate\.volcengineapi\.com\/\?Action=TranslateText&Version=2020-06-01$/);
  assert.match(captured.init.headers.Authorization, /^HMAC-SHA256 Credential=AKTEST\//);
  assert.equal(JSON.parse(captured.init.body).TargetLanguage, 'zh');
  assert.deepEqual(JSON.parse(captured.init.body).TextList, ['Hello, world']);
  assert.equal(JSON.parse(captured.init.body).SourceLanguage, undefined);
  assert.equal(result.translatedText, '你好，世界');
  assert.equal(result.detectedLanguage, 'en');
  assert.equal(result.source, 'volcengine');
});

test('Volcengine sends TargetLanguage en for Chinese-to-English translation', async () => {
  let body;
  let initCaptured;
  const fetchImpl = async (_url, init) => {
    initCaptured = init;
    body = JSON.parse(init.body);
    return jsonResponse({
      TranslationList: [{ Translation: 'Hello, world', DetectedSourceLanguage: 'zh' }],
      ResponseMetadata: { Error: null }
    });
  };
  const result = await volcengineTranslate('你好，世界', volcSettings(), { fetchImpl, target: 'en' });
  assert.equal(body.TargetLanguage, 'en');
  assert.deepEqual(body.TextList, ['你好，世界']);
  assert.equal(body.SourceLanguage, undefined);
  assert.ok(initCaptured.headers.Authorization.startsWith('HMAC-SHA256 Credential=AKTEST/'));
  assert.equal(result.translatedText, 'Hello, world');
  assert.equal(result.detectedLanguage, 'zh');
  assert.equal(result.targetLanguage, 'en');
});

test('Volcengine API errors, missing credentials and network errors are mapped', async () => {
  await assert.rejects(
    () => volcengineTranslate('hello', volcSettings(), { fetchImpl: async () => jsonResponse({ ResponseMetadata: { Error: { Code: '-429', Message: 'too many requests' } } }) }),
    (error) => error.code === 'RATE_LIMIT' && error.provider === 'volcengine'
  );
  await assert.rejects(
    () => volcengineTranslate('hello', volcSettings(), { fetchImpl: async () => jsonResponse({ ResponseMetadata: { Error: { Code: '-415', Message: 'unsupported' } } }) }),
    (error) => error.code === 'UNSUPPORTED_LANGUAGE'
  );
  await assert.rejects(
    () => volcengineTranslate('hello', volcSettings(), { fetchImpl: async () => jsonResponse({ ResponseMetadata: { Error: { Code: 'SignatureDoesNotMatch', Message: 'bad signature' } } }, { ok: false, status: 401 }) }),
    (error) => error.code === 'AUTH'
  );
  await assert.rejects(
    () => volcengineTranslate('hello', volcSettings(), { fetchImpl: async () => { throw new Error('offline'); } }),
    (error) => error.code === 'NETWORK'
  );
  await assert.rejects(
    () => volcengineTranslate('hello', mergeSettings({ provider: 'volcengine' }), { fetchImpl: async () => assert.fail('fetch should not run') }),
    (error) => error.code === 'NO_CREDENTIALS'
  );
});

/* ------------------------------------------------------------------- Baidu */

test('Baidu MD5 matches Node crypto for ASCII, UTF-8 Chinese and multi-block input', () => {
  assert.equal(md5Hex(''), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(md5Hex('abc'), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(md5Hex('The quick brown fox jumps over the lazy dog'), '9e107d9d372bb6826bd81d3542a419d6');
  const samples = [
    '你好，世界',
    'Hello 世界 🌍',
    'a'.repeat(55),
    'a'.repeat(56),
    'a'.repeat(64),
    'a'.repeat(1000),
    '多行\n文本 with punctuation !@#$%^&*()'
  ];
  for (const sample of samples) {
    assert.equal(md5Hex(sample), createHash('md5').update(sample, 'utf8').digest('hex'), sample.slice(0, 30));
  }
});

test('buildBaiduRequest signs appid + q + salt + secret with UTF-8 MD5 and form encoding', () => {
  const request = buildBaiduRequest({
    appId: '20261221000123456',
    secretKey: 'test-secret',
    text: '你好，世界',
    target: 'en',
    salt: '987654321'
  });
  assert.equal(request.url, BAIDU_ENDPOINT);
  assert.equal(request.method, 'POST');
  assert.match(request.headers['Content-Type'], /application\/x-www-form-urlencoded/);
  const params = new URLSearchParams(request.body);
  assert.equal(params.get('q'), '你好，世界');
  assert.equal(params.get('from'), 'auto');
  assert.equal(params.get('to'), 'en');
  assert.equal(params.get('appid'), '20261221000123456');
  assert.equal(params.get('salt'), '987654321');
  const expectedSign = createHash('md5').update('20261221000123456你好，世界987654321test-secret', 'utf8').digest('hex');
  assert.equal(params.get('sign'), expectedSign);
  assert.equal(params.get('sign').length, 32);
  assert.equal(params.get('q'), '你好，世界', 'the signature is over raw q before URL encoding');
  assert.equal(buildBaiduRequest({ appId: 'a', secretKey: 'b', text: 'x', target: 'zh', salt: '1' }).body.includes('to=zh'), true);
  assert.deepEqual(BAIDU_TARGET_CODES, { zh: 'zh', en: 'en' });
  assert.equal(buildBaiduRequest({ appId: 'a', secretKey: 'b', text: 'x', salt: '1' }).body.includes('to=zh'), true);
});

test('baiduTranslate sends signed form POST and joins multi-line trans_result', async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return jsonResponse({ from: 'zh', to: 'en', trans_result: [{ src: '你好', dst: 'Hello' }] });
  };
  const result = await baiduTranslate('你好', baiduSettings(), { fetchImpl, target: 'en', salt: '12345' });
  assert.equal(captured.url, BAIDU_ENDPOINT);
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.credentials, 'omit');
  assert.equal(captured.init.cache, 'no-store');
  assert.equal(captured.init.signal instanceof AbortSignal, true);
  const form = new URLSearchParams(captured.init.body);
  assert.equal(form.get('q'), '你好');
  assert.equal(form.get('from'), 'auto');
  assert.equal(form.get('to'), 'en');
  assert.equal(form.get('appid'), '20261221000123456');
  assert.equal(form.get('salt'), '12345');
  assert.equal(form.get('sign'), createHash('md5').update('20261221000123456你好12345baidu-secret-test-value', 'utf8').digest('hex'));
  assert.equal(result.kind, 'translation');
  assert.equal(result.source, 'baidu');
  assert.equal(result.query, '你好');
  assert.equal(result.translatedText, 'Hello');
  assert.equal(result.translation, 'Hello');
  assert.equal(result.detectedLanguage, 'zh');
  assert.equal(result.targetLanguage, 'en');

  const multi = await baiduTranslate('第一行\n第二行', baiduSettings(), {
    fetchImpl: async () => jsonResponse({ from: 'zh', to: 'en', trans_result: [{ dst: 'First line' }, { dst: 'Second line' }] }),
    target: 'en',
    salt: '1'
  });
  assert.equal(multi.translatedText, 'First line\nSecond line');
  const toChinese = await baiduTranslate('Hello', baiduSettings(), {
    fetchImpl: async () => jsonResponse({ from: 'en', to: 'zh', trans_result: [{ dst: '你好' }] }),
    salt: '1'
  });
  assert.equal(toChinese.targetLanguage, 'zh');
  assert.equal(toChinese.translatedText, '你好');
});

test('baiduTranslate maps API errors, network failures and missing credentials', async () => {
  const expected = [
    ['52001', 'TIMEOUT'],
    ['52002', 'SERVICE_DOWN'],
    ['52003', 'AUTH'],
    ['54001', 'AUTH'],
    ['54003', 'RATE_LIMIT'],
    ['54004', 'QUOTA'],
    ['54005', 'RATE_LIMIT'],
    ['58000', 'ACCESS_DENIED'],
    ['58001', 'UNSUPPORTED_LANGUAGE'],
    ['58002', 'SERVICE_DISABLED'],
    ['90107', 'AUTH']
  ];
  for (const [apiCode, expectedCode] of expected) {
    await assert.rejects(
      () => baiduTranslate('hello', baiduSettings(), {
        salt: '1',
        fetchImpl: async () => jsonResponse({ error_code: apiCode, error_msg: 'mock message' })
      }),
      (error) => error instanceof TranslateError && error.code === expectedCode && error.provider === 'baidu' && error.message.length > 0 && error.detail.includes(apiCode)
    );
  }
  await assert.rejects(
    () => baiduTranslate('hello', baiduSettings(), { salt: '1', fetchImpl: async () => jsonResponse({}, { ok: false, status: 429 }) }),
    (error) => error.code === 'RATE_LIMIT' && error.provider === 'baidu'
  );
  await assert.rejects(
    () => baiduTranslate('hello', baiduSettings(), { salt: '1', fetchImpl: async () => jsonResponse({}, { ok: false, status: 401 }) }),
    (error) => error.code === 'AUTH' && error.provider === 'baidu'
  );
  await assert.rejects(
    () => baiduTranslate('hello', baiduSettings(), { salt: '1', fetchImpl: async () => jsonResponse({}, { ok: false, status: 503 }) }),
    (error) => error.code === 'SERVICE_DOWN' && error.provider === 'baidu'
  );
  await assert.rejects(
    () => baiduTranslate('hello', baiduSettings(), { salt: '1', fetchImpl: async () => jsonResponse({ trans_result: [] }) }),
    (error) => error.code === 'BAD_RESPONSE' && error.provider === 'baidu'
  );
  await assert.rejects(
    () => baiduTranslate('hello', baiduSettings(), { salt: '1', fetchImpl: async () => { const error = new Error('timed out'); error.name = 'TimeoutError'; throw error; } }),
    (error) => error.code === 'TIMEOUT' && error.provider === 'baidu'
  );
  await assert.rejects(
    () => baiduTranslate('hello', baiduSettings(), { salt: '1', fetchImpl: async () => { throw new Error('offline'); } }),
    (error) => error.code === 'NETWORK' && error.provider === 'baidu'
  );
  await assert.rejects(
    () => baiduTranslate('hello', mergeSettings({ provider: 'baidu' }), { fetchImpl: async () => assert.fail('fetch should not run') }),
    (error) => error.code === 'NO_CREDENTIALS' && error.provider === 'baidu' && /APP ID.*密钥/.test(error.message)
  );
});

/* ------------------------------------------------------ translation service */

test('service returns local dictionary plus inline missing-credentials notice when no online source is configured', async () => {
  let fetches = 0;
  const service = createTranslationService({
    loadDictionary: async () => DICT,
    loadCedict: async () => CEDICT,
    fetchImpl: async () => { fetches += 1; throw new Error('fetch must not run without credentials'); }
  });
  const result = await service.translate('hello', getDefaultSettings());
  assert.equal(result.kind, 'combined');
  assert.equal(result.dictionary.source, 'local');
  assert.equal(result.dictionary.headword, 'hello');
  assert.deepEqual(result.onlineTranslations, []);
  assert.equal(result.onlineErrors.length, 1);
  assert.equal(result.onlineErrors[0].code, 'NO_CREDENTIALS');
  assert.match(result.onlineErrors[0].message, /火山引擎/);
  assert.match(result.onlineErrors[0].message, /百度翻译/);
  assert.equal(result.onlineTranslation, null);
  assert.equal(result.translationError.code, 'NO_CREDENTIALS');
  assert.match(result.translation, /喂|你好/);
  assert.equal(fetches, 0);
});

test('service queries both enabled sources for an English word and returns ECDICT + both translations together', async () => {
  const calls = [];
  const service = createTranslationService({
    loadDictionary: async () => DICT,
    loadCedict: async () => CEDICT,
    fetchImpl: async (url, init) => {
      calls.push(url);
      if (url.includes('volcengineapi.com')) {
        const body = JSON.parse(init.body);
        assert.deepEqual(body.TextList, ['hello']);
        assert.equal(body.TargetLanguage, 'zh');
        return volcOk('喂，你好', 'en');
      }
      const form = new URLSearchParams(init.body);
      assert.equal(form.get('q'), 'hello');
      assert.equal(form.get('to'), 'zh');
      return baiduOk('你好（百度）', 'en', 'zh');
    }
  });
  const result = await service.translate('hello', bothSettings());
  assert.equal(result.kind, 'combined');
  assert.equal(result.dictionary.source, 'local');
  assert.equal(result.dictionary.headword, 'hello');
  assert.deepEqual(result.onlineTranslations.map((item) => item.source), ['volcengine', 'baidu']);
  assert.deepEqual(result.onlineTranslations.map((item) => item.translatedText), ['喂，你好', '你好（百度）']);
  assert.deepEqual(result.onlineErrors, []);
  assert.equal(result.translationError, null);
  assert.equal(result.onlineTranslation.source, 'volcengine', 'legacy alias is the first translation');
  assert.equal(result.translation, '喂，你好');
  assert.equal(calls.length, 2);
  assert.ok(calls.some((url) => url.includes('volcengineapi.com')));
  assert.ok(calls.some((url) => url.includes('fanyi-api.baidu.com')));

  // A complete success (both providers) is cached; no repeated API calls or quota usage.
  await service.translate('hello', bothSettings());
  assert.equal(calls.length, 2);

  // Changing the enabled source set selects a different cache route.
  calls.length = 0;
  const volcOnly = await service.translate('hello', volcSettings());
  assert.equal(volcOnly.kind, 'combined');
  assert.deepEqual(volcOnly.onlineTranslations.map((item) => item.source), ['volcengine']);
  assert.equal(calls.length, 1, 'only enabled Volcengine is called');
  assert.match(calls[0], /volcengineapi\.com/);
});

test('service returns both online translations together for a short phrase and shows a per-provider error when one source fails', async () => {
  const calls = [];
  const service = createTranslationService({
    loadDictionary: async () => DICT,
    loadCedict: async () => CEDICT,
    fetchImpl: async (url, init) => {
      calls.push(url);
      if (url.includes('volcengineapi.com')) {
        const q = JSON.parse(init.body).TextList[0];
        if (q === 'Good morning') return volcOk('早上好（火山）', 'en');
        return jsonResponse({}, { ok: false, status: 503 });
      }
      const q = new URLSearchParams(init.body).get('q');
      return baiduOk(q === 'Good morning' ? '早上好（百度）' : '晚上好（百度）', 'en', 'zh');
    }
  });

  const both = await service.translate('Good morning', bothSettings());
  assert.equal(both.kind, 'multi');
  assert.equal(both.source, 'multi');
  assert.deepEqual(both.translations.map((item) => item.source), ['volcengine', 'baidu']);
  assert.deepEqual(both.translations.map((item) => item.translatedText), ['早上好（火山）', '早上好（百度）']);
  assert.deepEqual(both.errors, []);
  assert.equal(both.targetLanguage, 'zh');
  assert.equal(both.translation, '早上好（火山）');
  assert.equal(calls.length, 2);
  assert.ok(calls.some((url) => url.includes('volcengineapi.com')));
  assert.ok(calls.some((url) => url.includes('fanyi-api.baidu.com')));
  await service.translate('Good morning', bothSettings());
  assert.equal(calls.length, 2, 'two successful translations are cached');

  // One provider fails: the other translation is still shown plus a per-provider failure entry.
  const partial = await service.translate('Good evening', bothSettings());
  assert.equal(partial.kind, 'multi');
  assert.deepEqual(partial.translations.map((item) => item.source), ['baidu']);
  assert.equal(partial.translations[0].translatedText, '晚上好（百度）');
  assert.equal(partial.errors.length, 1);
  assert.equal(partial.errors[0].provider, 'volcengine');
  assert.equal(partial.errors[0].code, 'SERVICE_DOWN');
  assert.match(partial.errors[0].message, /火山引擎/);
  assert.equal(partial.translation, '晚上好（百度）');
  assert.equal(calls.length, 4);
  // Partial success is not cached: retry both sources next time so a recovered provider can appear.
  await service.translate('Good evening', bothSettings());
  assert.equal(calls.length, 6);
});

test('service queries both sources for bilingual dictionary entries and keeps success plus error on partial failure', async () => {
  const calls = [];
  const service = createTranslationService({
    loadDictionary: async () => DICT,
    loadCedict: async () => CEDICT,
    fetchImpl: async (url, init) => {
      calls.push(url);
      if (url.includes('volcengineapi.com')) {
        const q = JSON.parse(init.body).TextList[0];
        if (q === '搜索') return volcOk('search（火山）', 'zh');
        return jsonResponse({}, { ok: false, status: 503 });
      }
      const q = new URLSearchParams(init.body).get('q');
      return baiduOk(q === '搜索' ? 'search（百度）' : 'software（百度）', 'zh', 'en');
    }
  });

  const both = await service.translate('搜索', bothSettings());
  assert.equal(both.kind, 'combined');
  assert.equal(both.dictionary.kind, 'cedict');
  assert.equal(both.dictionary.simplified, undefined);
  assert.equal(both.dictionary.entries[0].pinyin, 'sōu suǒ');
  assert.deepEqual(both.onlineTranslations.map((item) => item.source), ['volcengine', 'baidu']);
  assert.deepEqual(both.onlineTranslations.map((item) => item.translatedText), ['search（火山）', 'search（百度）']);
  assert.ok(both.onlineTranslations.every((item) => item.targetLanguage === 'en'));
  assert.deepEqual(both.onlineErrors, []);
  assert.equal(both.translationError, null);
  assert.equal(both.translation, 'search（火山）');
  assert.equal(calls.length, 2);
  await service.translate('搜索', bothSettings());
  assert.equal(calls.length, 2, 'complete dictionary + two online translations is cached');

  const partial = await service.translate('软件', bothSettings());
  assert.equal(partial.kind, 'combined');
  assert.equal(partial.dictionary.kind, 'cedict');
  assert.equal(partial.dictionary.headword, '软件');
  assert.deepEqual(partial.onlineTranslations.map((item) => item.source), ['baidu']);
  assert.equal(partial.onlineTranslations[0].translatedText, 'software（百度）');
  assert.equal(partial.onlineErrors.length, 1);
  assert.equal(partial.onlineErrors[0].provider, 'volcengine');
  assert.equal(partial.onlineErrors[0].code, 'SERVICE_DOWN');
  assert.equal(partial.translationError, null, 'one source succeeded, so the overall result has no fatal error');
  assert.equal(partial.onlineTranslation.source, 'baidu');
  assert.equal(partial.translation, 'software（百度）');
  assert.equal(calls.length, 4);
  await service.translate('软件', bothSettings());
  assert.equal(calls.length, 6, 'partial success is not cached');
});

test('service keeps the dictionary card and reports an inline error when the only enabled source fails', async () => {
  const calls = [];
  const service = createTranslationService({
    loadDictionary: async () => DICT,
    loadCedict: async () => CEDICT,
    fetchImpl: async (url) => {
      calls.push(url);
      return jsonResponse({ ResponseMetadata: { Error: { Code: 'AuthenticationError', Message: 'mock bad credentials' } } }, { ok: false, status: 401 });
    }
  });
  const result = await service.translate('hello', volcSettings());
  assert.equal(result.kind, 'combined');
  assert.equal(result.dictionary.source, 'local');
  assert.deepEqual(result.onlineTranslations, []);
  assert.equal(result.onlineErrors.length, 1);
  assert.equal(result.onlineErrors[0].provider, 'volcengine');
  assert.equal(result.onlineErrors[0].code, 'AUTH');
  assert.equal(result.onlineTranslation, null);
  assert.equal(result.translationError.code, 'AUTH');
  assert.equal(result.translationError.provider, 'volcengine');
  assert.match(result.translation, /喂|你好/);
  assert.equal(calls.length, 1);
});

test('service rejects empty/too long/letterless text and reports missing credentials clearly', async () => {
  let fetches = 0;
  const service = createTranslationService({
    loadDictionary: async () => DICT,
    loadCedict: async () => CEDICT,
    fetchImpl: async () => { fetches += 1; throw new Error('must not fetch'); }
  });
  await assert.rejects(() => service.translate('   ', bothSettings()), (error) => error.code === 'EMPTY');
  await assert.rejects(() => service.translate('a'.repeat(MAX_TEXT_LENGTH + 1), bothSettings()), (error) => error.code === 'TOO_LONG');
  await assert.rejects(() => service.translate('12345 !!!', bothSettings()), (error) => error.code === 'UNSUPPORTED_TEXT');
  await assert.rejects(
    () => service.translate('这是一句没有本地词典的中文测试句子', getDefaultSettings()),
    (error) => error.code === 'NO_CREDENTIALS' && /火山引擎/.test(error.message) && /百度翻译/.test(error.message) && /凭据还没填完整/.test(error.message)
  );
  await assert.rejects(
    () => service.translate('Good morning', mergeSettings({ enabledProviders: [] })),
    (error) => error.code === 'NO_CREDENTIALS' && /还没有启用在线翻译源/.test(error.message)
  );
  assert.equal(fetches, 0);
});

test('service reports ALL_PROVIDERS_FAILED and per-provider errors when both enabled sources fail', async () => {
  const calls = [];
  const service = createTranslationService({
    loadDictionary: async () => DICT,
    loadCedict: async () => CEDICT,
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.includes('volcengineapi.com')) return jsonResponse({}, { ok: false, status: 503 });
      return jsonResponse({ error_code: '54004', error_msg: 'mock quota exhausted' });
    }
  });
  const settings = bothSettings();
  await assert.rejects(
    () => service.translate('Good morning', settings),
    (error) => error.code === 'ALL_PROVIDERS_FAILED'
      && /火山引擎/.test(error.message) && /百度翻译/.test(error.message)
      && /volcengine: SERVICE_DOWN/.test(error.detail) && /baidu: QUOTA/.test(error.detail)
      && !error.detail.includes('baidu-secret-test-value')
  );
  assert.equal(calls.length, 2);

  const combined = await service.translate('hello', settings);
  assert.equal(combined.kind, 'combined');
  assert.equal(combined.dictionary.source, 'local');
  assert.deepEqual(combined.onlineTranslations, []);
  assert.equal(combined.onlineErrors.length, 2);
  assert.equal(combined.onlineErrors[0].provider, 'volcengine');
  assert.equal(combined.onlineErrors[0].code, 'SERVICE_DOWN');
  assert.equal(combined.onlineErrors[1].provider, 'baidu');
  assert.equal(combined.onlineErrors[1].code, 'QUOTA');
  assert.equal(combined.onlineTranslation, null);
  assert.equal(combined.translationError.code, 'ALL_PROVIDERS_FAILED');
  assert.equal(combined.translationError.provider, undefined);
  assert.match(combined.translationError.message, /火山引擎/);
  assert.match(combined.translationError.message, /百度翻译/);
  assert.match(combined.translationError.detail, /volcengine: SERVICE_DOWN/);
  assert.match(combined.translationError.detail, /baidu: QUOTA/);
  assert.match(combined.translation, /喂|你好/);
  assert.equal(calls.length, 4);
  // Failures are not cached: the next call retries both sources.
  const retry = await service.translate('hello', settings);
  assert.equal(retry.translationError.code, 'ALL_PROVIDERS_FAILED');
  assert.equal(calls.length, 6);
});

test('service testProvider queries all enabled sources and reports simultaneous success or partial errors', async () => {
  const calls = [];
  let failVolc = false;
  let failBaidu = false;
  const service = createTranslationService({
    loadDictionary: async () => { throw new Error('testProvider must not load dictionary'); },
    loadCedict: async () => { throw new Error('testProvider must not load dictionary'); },
    fetchImpl: async (url, init) => {
      const volc = url.includes('volcengineapi.com');
      const q = volc ? JSON.parse(init.body).TextList[0] : new URLSearchParams(init.body).get('q');
      calls.push({ provider: volc ? 'volcengine' : 'baidu', q });
      if (volc) return failVolc ? jsonResponse({}, { ok: false, status: 503 }) : volcOk('你好（火山）', 'en');
      return failBaidu ? jsonResponse({ error_code: '54004', error_msg: 'mock quota' }) : baiduOk('你好（百度）', 'en', 'zh');
    }
  });

  const both = await service.testProvider(bothSettings());
  assert.equal(both.kind, 'multi');
  assert.deepEqual(both.translations.map((item) => item.source), ['volcengine', 'baidu']);
  assert.deepEqual(both.translations.map((item) => item.translatedText), ['你好（火山）', '你好（百度）']);
  assert.deepEqual(both.errors, []);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map((item) => item.q), ['Hello', 'Hello']);

  // Not cached: test connection queries the sources again each time.
  await service.testProvider(bothSettings());
  assert.equal(calls.length, 4);

  // One source fails: include the other result and the failed provider's reason.
  failVolc = true;
  const partial = await service.testProvider(bothSettings());
  assert.equal(partial.kind, 'multi');
  assert.deepEqual(partial.translations.map((item) => item.source), ['baidu']);
  assert.equal(partial.translations[0].translatedText, '你好（百度）');
  assert.equal(partial.errors.length, 1);
  assert.equal(partial.errors[0].provider, 'volcengine');
  assert.equal(partial.errors[0].code, 'SERVICE_DOWN');
  assert.equal(calls.length, 6);

  // A single enabled source keeps the legacy single-result shape.
  failVolc = false;
  const single = await service.testProvider(volcSettings());
  assert.equal(single.kind, 'translation');
  assert.equal(single.source, 'volcengine');
  assert.equal(single.translatedText, '你好（火山）');

  // Both sources fail: combined diagnostic error, no leaked secrets.
  failVolc = true;
  failBaidu = true;
  await assert.rejects(
    () => service.testProvider(bothSettings()),
    (error) => error.code === 'ALL_PROVIDERS_FAILED'
      && /火山引擎/.test(error.message) && /百度翻译/.test(error.message)
      && /volcengine: SERVICE_DOWN/.test(error.detail) && /baidu: QUOTA/.test(error.detail)
  );

  // No enabled source at all / enabled but without credentials.
  await assert.rejects(
    () => service.testProvider(mergeSettings({ enabledProviders: [] })),
    (error) => error.code === 'NO_CREDENTIALS' && /还没有启用在线翻译源/.test(error.message)
  );
  await assert.rejects(
    () => service.testProvider(mergeSettings({ enabledProviders: ['volcengine', 'baidu'] })),
    (error) => error.code === 'NO_CREDENTIALS' && /火山引擎/.test(error.message) && /百度翻译/.test(error.message)
  );
});

test('background registers a native selection menu and forwards context-menu selectionText to its frame', async () => {
  const events = { installed: [], startup: [], clicked: [], message: [] };
  const createdMenus = [];
  const sent = [];
  let removed = 0;

  globalThis.chrome = {
    runtime: {
      lastError: null,
      onInstalled: { addListener: (cb) => events.installed.push(cb) },
      onStartup: { addListener: (cb) => events.startup.push(cb) },
      onMessage: { addListener: (cb) => events.message.push(cb) },
      getURL: (file) => `chrome-extension://test/${file}`,
      openOptionsPage: async () => {}
    },
    contextMenus: {
      removeAll(callback) { removed += 1; callback(); },
      create(options, callback) { createdMenus.push(options); callback?.(); },
      onClicked: { addListener: (cb) => events.clicked.push(cb) }
    },
    tabs: {
      sendMessage(...args) { sent.push(args); return Promise.resolve(); }
    },
    storage: {
      session: { set: async () => {} },
      local: {}
    }
  };

  const backgroundUrl = new URL('../extension/background.js', import.meta.url);
  backgroundUrl.searchParams.set('unit-test', String(Date.now()));
  await import(backgroundUrl.href);

  assert.equal(events.installed.length, 1);
  assert.equal(events.startup.length, 1);
  assert.equal(events.clicked.length, 1);
  assert.equal(events.message.length, 1);

  events.installed[0]();
  assert.equal(removed, 1);
  assert.deepEqual(createdMenus[0], {
    id: 'huaci-translate-selection',
    title: '翻译“%s”',
    contexts: ['selection']
  });
  assert.equal(createdMenus[0].parentId, undefined);

  events.clicked[0](
    { menuItemId: 'huaci-translate-selection', selectionText: '  Hello world  ', frameId: 7 },
    { id: 42 }
  );
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], 42);
  assert.deepEqual(sent[0][1], { type: 'showTranslation', text: 'Hello world' });
  assert.deepEqual(sent[0][2], { frameId: 7 });

  events.clicked[0]({ menuItemId: 'some-other-menu', selectionText: 'no' }, { id: 42 });
  events.clicked[0]({ menuItemId: 'huaci-translate-selection', selectionText: '   ', frameId: 0 }, { id: 42 });
  events.clicked[0]({ menuItemId: 'huaci-translate-selection', selectionText: 'no tab', frameId: 0 }, undefined);
  assert.equal(sent.length, 1, 'other/empty/missing-tab clicks must not message any tab');

  events.startup[0]();
  assert.equal(removed, 2);
  assert.equal(createdMenus.length, 2);
  delete globalThis.chrome;
});

/* ---------------------------------------------------------- static checks */

async function exists(relative) {
  await access(path.join(EXT, relative));
}

test('manifest is MV3 with minimal permissions and all referenced files exist', async () => {
  const manifest = JSON.parse(await readFile(path.join(EXT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, '划词快捷翻译');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(manifest.permissions, ['storage', 'contextMenus']);
  assert.match(manifest.description, /右键/);
  assert.deepEqual(manifest.host_permissions, [
    'https://translate.volcengineapi.com/*',
    'https://fanyi-api.baidu.com/*'
  ]);
  assert.equal(new Set(manifest.host_permissions).size, 2, 'only Volcengine and Baidu online endpoints are allowed');
  await assert.rejects(() => access(path.join(EXT, 'lib', 'azure.js')), 'Azure provider source must be removed');
  assert.equal(manifest.background.type, 'module');
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.equal(manifest.action.default_popup, 'popup.html');
  assert.equal(manifest.options_ui.page, 'options.html');
  assert.equal(manifest.options_ui.open_in_tab, true);
  assert.equal(manifest.content_scripts.length, 1);
  assert.deepEqual(manifest.content_scripts[0].js, ['content.js']);
  assert.deepEqual(manifest.content_scripts[0].matches, ['http://*/*', 'https://*/*']);
  assert.equal(manifest.content_scripts[0].all_frames, true);

  const files = new Set([
    manifest.background.service_worker,
    manifest.action.default_popup,
    ...manifest.content_scripts[0].js,
    manifest.options_ui.page,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon)
  ]);
  for (const file of files) await exists(file);

  for (const [size, file] of Object.entries(manifest.icons)) {
    const png = await readFile(path.join(EXT, file));
    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.equal(png.readUInt32BE(16), Number(size), `${file} width`);
    assert.equal(png.readUInt32BE(20), Number(size), `${file} height`);
  }
});

test('extension HTML pages load only local module scripts and local CSS, with no inline handlers', async () => {
  for (const htmlFile of ['popup.html', 'options.html']) {
    const html = await readFile(path.join(EXT, htmlFile), 'utf8');
    assert.match(html, /<script[^>]+type="module"[^>]+src="(?:popup|options)\.js"/);
    assert.match(html, /<link[^>]+rel="stylesheet"[^>]+href="(?:popup|options)\.css"/);
    assert.doesNotMatch(html, /https?:\/\//i);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, 'no inline scripts allowed by MV3 CSP');
    assert.doesNotMatch(html, /\son\w+\s*=/i, 'no inline event handlers');
  }
});

test('source code contains no committed API credentials and key is stored with storage.local', async () => {
  const files = [
    'background.js', 'content.js', 'popup.js', 'options.js',
    'lib/volcengine.js', 'lib/baidu.js', 'lib/settings.js', 'lib/translation-service.js'
  ];
  for (const file of files) {
    const source = await readFile(path.join(EXT, file), 'utf8');
    assert.doesNotMatch(source, /AKLT[A-Za-z0-9]{12,}/, `${file} must not contain a Volcengine key`);
    if (file === 'lib/settings.js') {
      assert.match(source, /storage\.local/);
      assert.doesNotMatch(source, /storage\.sync\.set|storage\.sync\.get/);
    }
  }
  const background = await readFile(path.join(EXT, 'background.js'), 'utf8');
  const popupSource = await readFile(path.join(EXT, 'popup.js'), 'utf8');
  assert.doesNotMatch(background, /storage\.session|LAST_POPUP_KEY/, 'background must not persist popup input/results');
  assert.doesNotMatch(popupSource, /storage\.session\.get|LAST_POPUP_KEY/, 'popup must not read persisted input/results');
  assert.match(popupSource, /storage\.session\.remove\('lastPopupState'\)/, 'popup cleans legacy state from older versions');
  assert.doesNotMatch(background, /console\.(log|info)\(/);
});
