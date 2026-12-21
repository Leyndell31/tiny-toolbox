/**
 * Settings schema.  API credentials live only in chrome.storage.local
 * (never in source files and never in storage.sync).
 */

/** Online sources in display order. Azure has been removed. */
export const ONLINE_PROVIDERS = Object.freeze(['volcengine', 'baidu']);

export const PROVIDERS = Object.freeze({
  volcengine: '火山引擎',
  baidu: '百度翻译'
});

export const STORAGE_KEY = 'settings';

export function getDefaultSettings() {
  return {
    enabledProviders: ['volcengine', 'baidu'],
    volcengine: {
      accessKeyId: '',
      secretAccessKey: ''
    },
    baidu: {
      appId: '',
      secretKey: ''
    },
    speech: {
      englishVoice: '',
      chineseVoice: ''
    }
  };
}

function cleanString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function isProvider(value) {
  return value === 'volcengine' || value === 'baidu';
}

/** Merge arbitrary stored data with defaults, dropping unknown/invalid values. */
export function mergeSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const rawVolc =
    source.volcengine && typeof source.volcengine === 'object' ? source.volcengine : {};
  const rawBaidu = source.baidu && typeof source.baidu === 'object' ? source.baidu : {};
  const speech = source.speech && typeof source.speech === 'object' ? source.speech : {};

  const volcengine = {
    accessKeyId: cleanString(rawVolc.accessKeyId),
    secretAccessKey: cleanString(rawVolc.secretAccessKey)
  };
  const baidu = {
    appId: cleanString(rawBaidu.appId),
    secretKey: cleanString(rawBaidu.secretKey)
  };

  let enabledProviders;
  if (Array.isArray(source.enabledProviders)) {
    enabledProviders = ONLINE_PROVIDERS.filter((provider) => source.enabledProviders.includes(provider));
  } else {
    // Migrate v0.9.x single-choice settings. Enable the previously selected
    // source; if the other source already has complete credentials, enable it
    // too so it can be queried simultaneously. Old primaryProvider is ignored.
    const legacy = isProvider(source.provider) ? source.provider : null;
    const enabled = legacy ? [legacy] : [...ONLINE_PROVIDERS];
    if (legacy === 'volcengine' && baidu.appId && baidu.secretKey) enabled.push('baidu');
    if (legacy === 'baidu' && volcengine.accessKeyId && volcengine.secretAccessKey) enabled.push('volcengine');
    enabledProviders = ONLINE_PROVIDERS.filter((provider) => enabled.includes(provider));
  }

  return {
    enabledProviders,
    volcengine,
    baidu,
    speech: {
      // SpeechSynthesisVoice.voiceURI values. Empty means "pick automatically".
      englishVoice: cleanString(speech.englishVoice),
      chineseVoice: cleanString(speech.chineseVoice)
    }
  };
}

export function hasCredentials(settings, provider = settings?.enabledProviders?.[0]) {
  if (!settings) return false;
  if (provider === 'volcengine') {
    return Boolean(settings.volcengine?.accessKeyId && settings.volcengine?.secretAccessKey);
  }
  if (provider === 'baidu') return Boolean(settings.baidu?.appId && settings.baidu?.secretKey);
  return false;
}

/** Read settings from chrome.storage.local. Only the extension can access this store. */
export async function loadSettings(storage = chrome.storage.local) {
  const stored = await storage.get(STORAGE_KEY);
  return mergeSettings(stored?.[STORAGE_KEY]);
}

export async function saveSettings(settings, storage = chrome.storage.local) {
  const merged = mergeSettings(settings);
  await storage.set({ [STORAGE_KEY]: merged });
  return merged;
}
