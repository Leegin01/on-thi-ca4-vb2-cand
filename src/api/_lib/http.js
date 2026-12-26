export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-CA4-Session',
  'Access-Control-Max-Age': '86400'
};

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
      ...extraHeaders
    }
  });
}

export function optionsResponse() {
  return new Response(null, {
    status: 204,
    headers: {
      ...CORS_HEADERS
    }
  });
}

export async function readJsonBody(request, maxBytes = 2000000) {
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > maxBytes) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    throw new Error('INVALID_JSON');
  }
}

export function getDeviceLabel(request) {
  const ua = request.headers.get('user-agent') || '';
  if (/Android/i.test(ua)) return 'Android Mobile';
  if (/iPhone|iPad/i.test(ua)) return 'iOS Device';
  if (/Edg\//i.test(ua)) return 'Edge / Desktop';
  if (/Chrome\//i.test(ua)) return 'Chrome / Desktop';
  if (/Firefox\//i.test(ua)) return 'Firefox / Desktop';
  if (/Safari\//i.test(ua)) return 'Safari / Desktop';
  return 'Trình duyệt Web';
}
