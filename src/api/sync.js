import { metric } from '@vercel/functions';
import { jsonResponse, optionsResponse, readJsonBody, getDeviceLabel } from './_lib/http.js';
import {
  getRedis,
  KEYS,
  ensureSeeded,
  authenticateRequest,
  mergeUserData,
  upsertSession,
  sanitizeUser
} from './_lib/store.js';

export function OPTIONS() {
  return optionsResponse();
}

export async function GET(request) {
  const startedAt = performance.now();
  try {
    const redis = getRedis();
    await ensureSeeded(redis);
    const auth = await authenticateRequest(request, redis);
    if (!auth.ok) {
      return jsonResponse({ ok: false, error: auth.error }, auth.status);
    }

    const reqUrl = new URL(request.url);
    const sinceVersion = Number(reqUrl.searchParams.get('sinceVersion')) || 0;
    const data = await redis.get(KEYS.userData(auth.user.username));
    const sessions = await upsertSession(redis, auth.user.username, {
      sessionId: auth.payload.sid,
      deviceLabel: getDeviceLabel(request),
      origin: request.headers.get('origin') || '',
      currentView: reqUrl.searchParams.get('currentView') || 'home',
      activeExamCode: reqUrl.searchParams.get('examCode') || null
    });

    const serverVersion = (data && Number(data.version)) || 0;
    if (sinceVersion > 0 && serverVersion > 0 && serverVersion === sinceVersion) {
      metric('ca4.sync.pull', 1, { outcome: 'unchanged' });
      return jsonResponse({
        ok: true,
        unchanged: true,
        version: serverVersion,
        user: sanitizeUser(auth.user),
        sessions,
        serverTime: Date.now()
      });
    }

    metric('ca4.sync.pull', 1, { outcome: 'success' });
    return jsonResponse({
      ok: true,
      unchanged: false,
      version: serverVersion,
      user: sanitizeUser(auth.user),
      data: data || null,
      sessions,
      serverTime: Date.now()
    });
  } catch (err) {
    console.error('sync GET error:', err);
    metric('ca4.sync.pull', 1, { outcome: 'error' });
    return jsonResponse({ ok: false, error: 'Không thể tải dữ liệu đồng bộ.' }, 500);
  } finally {
    metric('ca4.sync.duration_ms', performance.now() - startedAt);
  }
}

export async function POST(request) {
  const startedAt = performance.now();
  try {
    const redis = getRedis();
    await ensureSeeded(redis);
    const auth = await authenticateRequest(request, redis);
    if (!auth.ok) {
      return jsonResponse({ ok: false, error: auth.error }, auth.status);
    }

    const body = await readJsonBody(request, 2500000);
    const clientData = body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : {};
    const serverData = await redis.get(KEYS.userData(auth.user.username));
    const merged = mergeUserData(serverData, clientData);

    await redis.set(KEYS.userData(auth.user.username), merged);

    auth.user.lastSyncAt = new Date().toISOString();
    await redis.set(KEYS.user(auth.user.username), auth.user);

    const sessions = await upsertSession(redis, auth.user.username, {
      sessionId: auth.payload.sid,
      deviceLabel: String(body.deviceLabel || getDeviceLabel(request)).slice(0, 80),
      origin: request.headers.get('origin') || '',
      currentView: String(body.currentView || 'home').slice(0, 40),
      activeExamCode: (merged.activeDraft && merged.activeDraft.examId) || body.examCode || null
    });

    metric('ca4.sync.push', 1, { outcome: 'success' });
    return jsonResponse({
      ok: true,
      data: merged,
      sessions,
      user: sanitizeUser(auth.user),
      serverTime: Date.now()
    });
  } catch (err) {
    console.error('sync POST error:', err);
    metric('ca4.sync.push', 1, { outcome: 'error' });
    return jsonResponse({ ok: false, error: 'Lỗi đồng bộ dữ liệu phiên làm việc.' }, 500);
  } finally {
    metric('ca4.sync.duration_ms', performance.now() - startedAt);
  }
}
