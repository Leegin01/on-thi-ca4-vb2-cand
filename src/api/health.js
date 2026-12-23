import { jsonResponse, optionsResponse } from './_lib/http.js';
import { getRedis } from './_lib/store.js';

export function OPTIONS() {
  return optionsResponse();
}

export async function GET() {
  try {
    const redis = getRedis();
    await redis.ping();
    return jsonResponse({ ok: true, storageReady: true, serverTime: Date.now() });
  } catch (err) {
    console.error('health check error:', err);
    return jsonResponse({ ok: false, storageReady: false, error: 'Dịch vụ lưu trữ tạm thời gián đoạn.' }, 500);
  }
}
