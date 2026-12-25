export const LOCAL_ORIGIN = 'http://127.0.0.1:3210';

function parsedUrl(value) {
  if (typeof value !== 'string' || !value || value.length > 4096) return null;
  try { return new URL(value); } catch { return null; }
}

export function isLocalUrl(value, localOrigin = LOCAL_ORIGIN) {
  const url = parsedUrl(value);
  return Boolean(url && url.protocol === 'http:' && url.origin === localOrigin && !url.username && !url.password);
}

// Only explicit online-service and QQ group links may open externally. Do not hand arbitrary
// provider URLs, custom protocols, redirects or downloaded paths to the OS.
export function allowedExternalUrl(value) {
  if (value === 'https://qm.qq.com/q/uvvIn3bpzG') return value;
  const url = parsedUrl(value);
  if (!url || url.origin !== 'https://tiku.wankk.cn' || url.username || url.password) return null;
  if (!['/', '/online', '/online/'].includes(url.pathname) || url.search || !['', '#search'].includes(url.hash)) return null;
  return url.href;
}

export function allowClipboardWrite({ permission, sourceUrl, requestingUrl, isMainFrame = true, localOrigin = LOCAL_ORIGIN }) {
  return permission === 'clipboard-sanitized-write' && isMainFrame === true && isLocalUrl(sourceUrl, localOrigin) && isLocalUrl(requestingUrl, localOrigin);
}

export function allowQuestionExport({ url, filename, mimeType, initiatorOrigin, userGesture, localOrigin = LOCAL_ORIGIN }) {
  const blob = parsedUrl(url);
  return Boolean(blob && blob.protocol === 'blob:' && isLocalUrl(blob.pathname, localOrigin) &&
    isLocalUrl(initiatorOrigin, localOrigin) && userGesture === true &&
    /^chenxi-local-\d{4}-\d{2}-\d{2}\.json$/.test(filename || '') &&
    String(mimeType || '').split(';')[0].trim().toLowerCase() === 'application/json');
}

export function allowDesktopIpc({ senderId, mainId, sourceUrl, frameUrl, isMainFrame, localOrigin = LOCAL_ORIGIN }) {
  return Number.isInteger(senderId) && senderId === mainId && isMainFrame === true &&
    isLocalUrl(sourceUrl, localOrigin) && isLocalUrl(frameUrl, localOrigin);
}
