import { TranslateError } from './errors.js';

/**
 * 火山引擎机器翻译（文本翻译）v4 签名请求。
 * Docs: https://www.volcengine.com/docs/4640/65067
 *
 * Host: translate.volcengineapi.com
 * Action: TranslateText, Version: 2020-06-01
 * Region: cn-north-1, Service: translate
 */

export const VOLC_HOST = 'translate.volcengineapi.com';
export const VOLC_ENDPOINT = `https://${VOLC_HOST}/`;
export const VOLC_QUERY = 'Action=TranslateText&Version=2020-06-01';
export const VOLC_REGION = 'cn-north-1';
export const VOLC_SERVICE = 'translate';
export const VOLC_ALGORITHM = 'HMAC-SHA256';
export const VOLC_PROVIDER = 'volcengine';
/** Logical direction (zh = Chinese target, en = English target) -> Volcengine language code. */
export const VOLC_TARGET_CODES = Object.freeze({ zh: 'zh', en: 'en' });

const encoder = new TextEncoder();

function toHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return toHex(new Uint8Array(digest));
}

export async function hmacSha256(key, text) {
  const rawKey = typeof key === 'string' ? encoder.encode(key) : key;
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(text));
  return new Uint8Array(signature);
}

/** Volcengine date format: 20261221T185230Z. */
export function formatVolcDate(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

async function deriveSigningKey(secretAccessKey, shortDate) {
  const kDate = await hmacSha256(secretAccessKey, shortDate);
  const kRegion = await hmacSha256(kDate, VOLC_REGION);
  const kService = await hmacSha256(kRegion, VOLC_SERVICE);
  return hmacSha256(kService, 'request');
}

/**
 * Build a complete signed request. Exported separately so the signature can be
 * verified against an independent implementation in the unit tests.
 */
export async function buildVolcengineRequest({
  accessKeyId,
  secretAccessKey,
  text,
  targetLanguage = 'zh',
  now = new Date()
}) {
  const target = VOLC_TARGET_CODES[targetLanguage] || VOLC_TARGET_CODES.zh;
  const body = JSON.stringify({ TargetLanguage: target, TextList: [text] });
  const xDate = formatVolcDate(now);
  const shortDate = xDate.slice(0, 8);
  const payloadHash = await sha256Hex(body);
  const signedHeaders = 'content-type;host;x-content-sha256;x-date';
  const canonicalHeaders =
    `content-type:application/json\n` +
    `host:${VOLC_HOST}\n` +
    `x-content-sha256:${payloadHash}\n` +
    `x-date:${xDate}\n`;
  const canonicalRequest =
    `POST\n/\n${VOLC_QUERY}\n` + `${canonicalHeaders}\n` + `${signedHeaders}\n` + payloadHash;
  const credentialScope = `${shortDate}/${VOLC_REGION}/${VOLC_SERVICE}/request`;
  const stringToSign = `${VOLC_ALGORITHM}\n${xDate}\n${credentialScope}\n${await sha256Hex(
    canonicalRequest
  )}`;
  const signingKey = await deriveSigningKey(secretAccessKey, shortDate);
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  return {
    url: `${VOLC_ENDPOINT}?${VOLC_QUERY}`,
    method: 'POST',
    body,
    headers: {
      'Content-Type': 'application/json',
      'X-Content-Sha256': payloadHash,
      'X-Date': xDate,
      Authorization:
        `${VOLC_ALGORITHM} Credential=${accessKeyId}/${credentialScope}, ` +
        `SignedHeaders=${signedHeaders}, Signature=${signature}`
    }
  };
}

function responseErrorDetail(data) {
  const error = data?.ResponseMetadata?.Error;
  if (!error) return '';
  return [error.Code, error.Message].filter((v) => v != null && v !== '').join(': ').slice(0, 500);
}

function volcHttpError(status, data) {
  const apiError = data?.ResponseMetadata?.Error;
  const rawCode = apiError?.Code;
  const codeText = String(rawCode ?? '');
  const detail = responseErrorDetail(data);
  let code = 'API_ERROR';
  let message = '火山引擎机器翻译返回了错误。';

  if (status === 401 || status === 403 || /Signature|AccessKey|Auth|Credential|Unauthorized/i.test(codeText)) {
    code = 'AUTH';
    message = '火山引擎鉴权失败：请检查 AccessKey ID 和 Secret Access Key 是否正确。';
  } else if (status === 429 || codeText === '-429' || /rate|throttl/i.test(detail)) {
    code = 'RATE_LIMIT';
    message = '火山引擎请求过于频繁或额度已用完，请稍后再试。';
  } else if (codeText === '-415') {
    code = 'UNSUPPORTED_LANGUAGE';
    message = '火山引擎不支持这个语言方向。';
  } else if (status === 408 || codeText === '-500') {
    code = 'SERVICE_DOWN';
    message = '火山引擎机器翻译服务暂时不可用，请稍后再试。';
  } else if (status === 400 || codeText === '-400') {
    code = 'BAD_REQUEST';
    message = '火山引擎无法处理这次请求（400）：请检查输入内容或账号配置。';
  } else if (status >= 500) {
    code = 'SERVICE_DOWN';
    message = `火山引擎机器翻译服务暂时不可用（${status}），请稍后再试。`;
  } else if (detail) {
    message = `火山引擎机器翻译返回错误：${detail}`;
  }

  return new TranslateError(code, message, {
    provider: VOLC_PROVIDER,
    status,
    detail
  });
}

/**
 * Translate arbitrary text; source language is auto-detected.
 * options.target: 'zh' (Simplified Chinese, default) or 'en' (English).
 */
export async function volcengineTranslate(
  text,
  settings,
  { fetchImpl = fetch, timeoutMs = 15000, target = 'zh' } = {}
) {
  if (!settings?.volcengine?.accessKeyId || !settings?.volcengine?.secretAccessKey) {
    throw new TranslateError('NO_CREDENTIALS', '还没有填写火山引擎的 AccessKey ID 和 Secret Access Key。', {
      provider: VOLC_PROVIDER
    });
  }

  const targetLanguage = target === 'en' ? 'en' : 'zh';
  const request = await buildVolcengineRequest({
    accessKeyId: settings.volcengine.accessKeyId,
    secretAccessKey: settings.volcengine.secretAccessKey,
    text,
    targetLanguage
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
      throw new TranslateError('TIMEOUT', '火山引擎机器翻译响应超时，请检查网络后重试。', {
        provider: VOLC_PROVIDER,
        detail: error?.message
      });
    }
    throw new TranslateError('NETWORK', '无法连接火山引擎机器翻译，请检查网络后重试。', {
      provider: VOLC_PROVIDER,
      detail: error?.message
    });
  }

  let raw = '';
  try {
    raw = await response.text();
  } catch {
    // handled as a malformed/empty response below
  }
  let data = null;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
  }

  const hasApiError = Boolean(data?.ResponseMetadata?.Error);
  if (!response.ok || hasApiError) throw volcHttpError(response.status, data);

  const first = Array.isArray(data?.TranslationList) ? data.TranslationList[0] : null;
  if (typeof first?.Translation !== 'string' || !first.Translation) {
    throw new TranslateError('BAD_RESPONSE', '火山引擎机器翻译没有返回译文。', {
      provider: VOLC_PROVIDER,
      status: response.status
    });
  }

  return {
    kind: 'translation',
    source: VOLC_PROVIDER,
    query: text,
    translation: first.Translation,
    translatedText: first.Translation,
    detectedLanguage: first.DetectedSourceLanguage || null,
    targetLanguage
  };
}
