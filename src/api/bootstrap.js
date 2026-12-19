import { jsonResponse, optionsResponse } from './_lib/http.js';
import { getRedis, getSystemConfig, getCustomExams } from './_lib/store.js';

export function OPTIONS() {
  return optionsResponse();
}

export async function GET() {
  try {
    const redis = getRedis();
    const [config, customExams] = await Promise.all([getSystemConfig(redis), getCustomExams(redis)]);
    return jsonResponse({
      ok: true,
      config,
      customExams,
      serverTime: Date.now()
    });
  } catch (err) {
    console.error('bootstrap error:', err);
    return jsonResponse({ ok: false, error: 'Không thể tải cấu hình hệ thống.' }, 500);
  }
}
