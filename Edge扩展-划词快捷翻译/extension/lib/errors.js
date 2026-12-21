/**
 * Error type shared by providers and the service worker.
 * `code` is a stable value used by the UI; `message` is already user-facing Chinese.
 */
export class TranslateError extends Error {
  constructor(code, message, { provider = null, status = null, detail = null } = {}) {
    super(message);
    this.name = 'TranslateError';
    this.code = code;
    this.provider = provider;
    this.status = status;
    this.detail = detail;
  }
}

/** Convert an error into a small plain object that can cross sendMessage(). */
export function errorPayload(error) {
  if (error instanceof TranslateError) {
    const payload = { code: error.code, message: error.message };
    if (error.provider) payload.provider = error.provider;
    if (error.status != null) payload.status = error.status;
    if (error.detail) payload.detail = String(error.detail).slice(0, 500);
    return payload;
  }
  console.error('[划词快捷翻译] 未预期的错误：', error);
  return { code: 'UNKNOWN', message: '翻译时发生未知错误，请重试。' };
}
