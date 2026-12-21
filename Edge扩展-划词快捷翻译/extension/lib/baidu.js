import { TranslateError } from './errors.js';

/**
 * 百度翻译开放平台 · 通用文本翻译 API.
 * Docs: https://fanyi-api.baidu.com/product/113 (API), https://fanyi-api.baidu.com/product/112 (pricing)
 *
 * POST https://fanyi-api.baidu.com/api/trans/vip/translate
 * form: q, from=auto, to=zh|en, appid, salt, sign=md5(appid + q + salt + secret_key)
 */

export const BAIDU_PROVIDER = 'baidu';
export const BAIDU_ENDPOINT = 'https://fanyi-api.baidu.com/api/trans/vip/translate';
export const BAIDU_TARGET_CODES = Object.freeze({ zh: 'zh', en: 'en' });

const encoder = new TextEncoder();

const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
];

// RFC 1321 K table: floor(abs(sin(i + 1)) * 2^32).
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

function rotateLeft(value, count) {
  return ((value << count) | (value >>> (32 - count))) >>> 0;
}

function bytesToHex(bytes) {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

/**
 * Small synchronous MD5 (RFC 1321). Web Crypto deliberately does not provide
 * MD5, but Baidu's general translation API still signs requests with it.
 */
export function md5Hex(input) {
  const bytes = typeof input === 'string' ? encoder.encode(input) : input;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  // Append the original message length in bits as a 64-bit little-endian integer.
  let bitLength = BigInt(bytes.length) * 8n;
  for (let i = 0; i < 8; i += 1) {
    padded[paddedLength - 8 + i] = Number(bitLength & 0xffn);
    bitLength >>= 8n;
  }

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const view = new DataView(padded.buffer);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    const words = new Uint32Array(16);
    for (let i = 0; i < 16; i += 1) words[i] = view.getUint32(offset + i * 4, true);

    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i += 1) {
      let f;
      let g;
      if (i < 16) {
        f = ((b & c) | (~b & d)) >>> 0;
        g = i;
      } else if (i < 32) {
        f = ((d & b) | (~d & c)) >>> 0;
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = (b ^ c ^ d) >>> 0;
        g = (3 * i + 5) % 16;
      } else {
        f = (c ^ (b | ~d)) >>> 0;
        g = (7 * i) % 16;
      }
      const nextD = c;
      const nextC = b;
      const mixed = (f + a + MD5_K[i] + words[g]) >>> 0;
      b = (b + rotateLeft(mixed, MD5_SHIFTS[i])) >>> 0;
      a = d;
      d = nextD;
      c = nextC;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }

  const digest = new Uint8Array(16);
  const out = new DataView(digest.buffer);
  out.setUint32(0, a0, true);
  out.setUint32(4, b0, true);
  out.setUint32(8, c0, true);
  out.setUint32(12, d0, true);
  return bytesToHex(digest);
}

function makeSalt() {
  return `${Date.now()}${Math.floor(Math.random() * 1_000_000).toString().padStart(6, '0')}`;
}

/** Build the signed form request separately so the MD5 signature can be tested. */
export function buildBaiduRequest({ appId, secretKey, text, target = 'zh', salt = makeSalt() }) {
  const to = BAIDU_TARGET_CODES[target] || BAIDU_TARGET_CODES.zh;
  const sign = md5Hex(`${appId}${text}${salt}${secretKey}`);
  const params = new URLSearchParams({
    q: text,
    from: 'auto',
    to,
    appid: appId,
    salt: String(salt),
    sign
  });
  return {
    url: BAIDU_ENDPOINT,
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
    },
    body: params.toString()
  };
}

const BAIDU_ERRORS = Object.freeze({
  '52001': ['TIMEOUT', '百度翻译请求超时，请稍后重试。'],
  '52002': ['SERVICE_DOWN', '百度翻译系统错误，请稍后重试。'],
  '52003': ['AUTH', '百度翻译认证失败：请检查 APP ID 和密钥是否正确。'],
  '54001': ['AUTH', '百度翻译签名失败：请检查 APP ID 和密钥是否正确。'],
  '54003': ['RATE_LIMIT', '百度翻译请求过于频繁，请降低查询频率后重试。'],
  '54004': ['QUOTA', '百度翻译账户余额不足或额度已用完，请到百度翻译开放平台查看账户和免费额度。'],
  '54005': ['RATE_LIMIT', '百度翻译长文本请求过于频繁，请稍后重试。'],
  '58000': ['ACCESS_DENIED', '百度翻译判定当前客户端 IP 非法（58000），请检查开放平台应用的 IP 白名单设置。'],
  '58001': ['UNSUPPORTED_LANGUAGE', '百度翻译不支持这个语言方向。'],
  '58002': ['SERVICE_DISABLED', '百度翻译服务当前已关闭，请到开放平台确认已开通“通用文本翻译”服务。'],
  '90107': ['AUTH', '百度翻译实名认证未通过或未生效，请到开放平台查看认证状态。']
});

function baiduApiError(status, data) {
  const rawCode = data?.error_code;
  const codeText = String(rawCode ?? '').trim();
  const apiMessage = String(data?.error_msg || '').slice(0, 500);
  const mapped = BAIDU_ERRORS[codeText];
  if (mapped) {
    return new TranslateError(mapped[0], mapped[1], {
      provider: BAIDU_PROVIDER,
      status,
      detail: `百度翻译 ${codeText}${apiMessage ? `: ${apiMessage}` : ''}`
    });
  }

  let code = 'API_ERROR';
  let message = '百度翻译返回了错误。';
  const detail = codeText || apiMessage ? `百度翻译 ${codeText}${apiMessage ? `: ${apiMessage}` : ''}`.trim() : '';
  if (status === 401 || status === 403) {
    code = 'AUTH';
    message = '百度翻译鉴权失败：请检查 APP ID 和密钥是否正确。';
  } else if (status === 429) {
    code = 'RATE_LIMIT';
    message = '百度翻译请求过于频繁或额度已用完，请稍后重试。';
  } else if (status === 400) {
    code = 'BAD_REQUEST';
    message = '百度翻译无法处理这次请求（400）：请检查输入内容或账号配置。';
  } else if (status >= 500) {
    code = 'SERVICE_DOWN';
    message = `百度翻译服务暂时不可用（${status}），请稍后重试。`;
  } else if (detail) {
    message = `百度翻译返回错误：${detail}`;
  }
  return new TranslateError(code, message, { provider: BAIDU_PROVIDER, status, detail });
}

/**
 * Translate arbitrary text with Baidu's general text translation API.
 * options.target: 'zh' (Simplified Chinese, default) or 'en' (English).
 */
export async function baiduTranslate(
  text,
  settings,
  { fetchImpl = fetch, timeoutMs = 15000, target = 'zh', salt = makeSalt() } = {}
) {
  if (!settings?.baidu?.appId || !settings?.baidu?.secretKey) {
    throw new TranslateError('NO_CREDENTIALS', '还没有填写百度翻译的 APP ID 和密钥。', {
      provider: BAIDU_PROVIDER
    });
  }

  const targetLanguage = target === 'en' ? 'en' : 'zh';
  const request = buildBaiduRequest({
    appId: settings.baidu.appId,
    secretKey: settings.baidu.secretKey,
    text,
    target: targetLanguage,
    salt
  });

  let response;
  try {
    response = await fetchImpl(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new TranslateError('TIMEOUT', '百度翻译响应超时，请检查网络后重试。', {
        provider: BAIDU_PROVIDER,
        detail: error?.message
      });
    }
    throw new TranslateError('NETWORK', '无法连接百度翻译，请检查网络后重试。', {
      provider: BAIDU_PROVIDER,
      detail: error?.message
    });
  }

  let raw = '';
  try {
    raw = await response.text();
  } catch {
    // handled as malformed/empty below
  }
  let data = null;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
  }

  if (data?.error_code || data?.error_msg) throw baiduApiError(response.status, data);
  if (!response.ok) throw baiduApiError(response.status, data);

  const parts = Array.isArray(data?.trans_result)
    ? data.trans_result
        .map((item) => item?.dst)
        .filter((item) => typeof item === 'string' && item.length > 0)
    : [];
  if (!parts.length) {
    throw new TranslateError('BAD_RESPONSE', '百度翻译没有返回译文。', {
      provider: BAIDU_PROVIDER,
      status: response.status
    });
  }
  const translated = parts.join('\n');
  return {
    kind: 'translation',
    source: BAIDU_PROVIDER,
    query: text,
    translation: translated,
    translatedText: translated,
    detectedLanguage: data.from || null,
    targetLanguage
  };
}
