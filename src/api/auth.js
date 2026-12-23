import crypto from 'node:crypto';
import { metric } from '@vercel/functions';
import { jsonResponse, optionsResponse, readJsonBody, getDeviceLabel } from './_lib/http.js';
import { hashPassword, verifyPassword, signToken, sanitizeUsername } from './_lib/auth.js';
import {
  getRedis,
  KEYS,
  ensureSeeded,
  sanitizeUser,
  getSystemConfig,
  upsertSession,
  getUserSessions,
  authenticateRequest,
  appendAuditLog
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
    const url = new URL(request.url);
    const view = url.searchParams.get('view') || '';
    const currentView = url.searchParams.get('currentView') || 'home';
    const activeExamCode = url.searchParams.get('examCode') || null;
    const origin = request.headers.get('origin') || '';

    const sessions = await upsertSession(redis, auth.user.username, {
      sessionId: auth.payload.sid,
      deviceLabel: getDeviceLabel(request),
      origin,
      currentView,
      activeExamCode
    });

    metric('ca4.auth.me', 1, { outcome: 'success', role: auth.user.role });
    return jsonResponse({
      ok: true,
      user: sanitizeUser(auth.user),
      sessionId: auth.payload.sid,
      sessions: view === 'sessions' ? sessions : undefined,
      serverTime: Date.now()
    });
  } catch (err) {
    console.error('auth GET error:', err);
    metric('ca4.auth.me', 1, { outcome: 'error' });
    return jsonResponse({ ok: false, error: 'Lỗi xác thực hệ thống.' }, 500);
  } finally {
    metric('ca4.auth.duration_ms', performance.now() - startedAt);
  }
}

export async function POST(request) {
  const startedAt = performance.now();
  let action = 'unknown';
  try {
    const redis = getRedis();
    await ensureSeeded(redis);
    const body = await readJsonBody(request);
    action = String(body.action || 'login');
    const origin = request.headers.get('origin') || '';
    const deviceLabel = String(body.deviceLabel || getDeviceLabel(request)).slice(0, 80);

    if (action === 'login') {
      const username = sanitizeUsername(body.username);
      const password = String(body.password || '');
      if (!username || !password) {
        return jsonResponse({ ok: false, error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' }, 400);
      }

      // Brute-force protection: max 10 failed attempts per 10 minutes per IP+username
      const fwd = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown';
      const clientIp = String(fwd).split(',')[0].trim().slice(0, 64);
      const rlKey = `ca4:rl:login:${clientIp}:${username}`;
      try {
        const attempts = Number(await redis.get(rlKey)) || 0;
        if (attempts >= 10) {
          metric('ca4.auth.login', 1, { outcome: 'rate_limited' });
          return jsonResponse(
            { ok: false, error: 'Bạn đã nhập sai quá nhiều lần. Vui lòng thử lại sau 10 phút.' },
            429,
            { 'Retry-After': '600' }
          );
        }
      } catch {
        // Do not block login if rate-limit read fails
      }

      const user = await redis.get(KEYS.user(username));
      if (!user || !verifyPassword(password, user.passwordHash)) {
        try {
          const nextCnt = await redis.incr(rlKey);
          if (nextCnt === 1) await redis.expire(rlKey, 600);
        } catch {
          // Ignore
        }
        metric('ca4.auth.login', 1, { outcome: 'invalid' });
        return jsonResponse({ ok: false, error: 'Tên đăng nhập hoặc mật khẩu không đúng.' }, 401);
      }
      if (user.status === 'locked') {
        metric('ca4.auth.login', 1, { outcome: 'locked' });
        return jsonResponse({ ok: false, error: 'Tài khoản này đang bị tạm khóa. Liên hệ Quản trị viên.' }, 403);
      }

      try {
        await redis.del(rlKey);
      } catch {
        // Ignore
      }

      const sessionId = crypto.randomUUID ? crypto.randomUUID() : 'sess_' + Date.now();
      const now = new Date().toISOString();
      user.lastLoginAt = now;
      user.updatedAt = now;
      await redis.set(KEYS.user(username), user);

      const sessions = await upsertSession(redis, username, {
        sessionId,
        deviceLabel,
        origin,
        currentView: 'home'
      });

      const token = signToken({
        sub: user.username,
        role: user.role,
        ver: user.tokenVersion || 1,
        sid: sessionId
      });

      metric('ca4.auth.login', 1, { outcome: 'success', role: user.role });
      return jsonResponse({
        ok: true,
        token,
        sessionId,
        user: sanitizeUser(user),
        sessions,
        serverTime: Date.now()
      });
    }

    if (action === 'register') {
      return jsonResponse(
        {
          ok: false,
          error: 'Hệ thống không cho phép tự đăng ký. Tài khoản thí sinh chỉ được cấp bởi Quản trị viên (Admin).'
        },
        403
      );
    }

    // Authenticated actions below
    const auth = await authenticateRequest(request, redis);
    if (!auth.ok) {
      return jsonResponse({ ok: false, error: auth.error }, auth.status);
    }

    if (action === 'change_password') {
      const oldPassword = String(body.oldPassword || '');
      const newPassword = String(body.newPassword || '');
      if (newPassword.length < 6) {
        return jsonResponse({ ok: false, error: 'Mật khẩu mới phải có ít nhất 6 ký tự.' }, 400);
      }
      if (!verifyPassword(oldPassword, auth.user.passwordHash)) {
        return jsonResponse({ ok: false, error: 'Mật khẩu hiện tại không chính xác.' }, 400);
      }
      auth.user.passwordHash = hashPassword(newPassword);
      auth.user.tokenVersion = (auth.user.tokenVersion || 1) + 1;
      auth.user.updatedAt = new Date().toISOString();
      await redis.set(KEYS.user(auth.user.username), auth.user);

      const newToken = signToken({
        sub: auth.user.username,
        role: auth.user.role,
        ver: auth.user.tokenVersion,
        sid: auth.payload.sid
      });
      metric('ca4.auth.change_password', 1, { outcome: 'success' });
      return jsonResponse({ ok: true, token: newToken, user: sanitizeUser(auth.user) });
    }

    if (action === 'update_profile') {
      if (body.displayName) auth.user.displayName = String(body.displayName).trim().toUpperCase();
      if (body.sbd) auth.user.sbd = String(body.sbd).trim().toUpperCase();
      if (body.room) auth.user.room = String(body.room).trim();
      if (body.school) auth.user.school = String(body.school).trim();
      auth.user.updatedAt = new Date().toISOString();
      await redis.set(KEYS.user(auth.user.username), auth.user);
      return jsonResponse({ ok: true, user: sanitizeUser(auth.user) });
    }

    if (action === 'revoke_session') {
      const targetSid = String(body.sessionId || '');
      const list = await getUserSessions(redis, auth.user.username);
      const updated = list.map((s) => (s.sessionId === targetSid ? { ...s, revoked: true } : s));
      await redis.set(KEYS.sessions(auth.user.username), updated);
      return jsonResponse({ ok: true, sessions: updated });
    }

    if (action === 'logout') {
      const list = await getUserSessions(redis, auth.user.username);
      const updated = list.map((s) => (s.sessionId === auth.payload.sid ? { ...s, revoked: true } : s));
      await redis.set(KEYS.sessions(auth.user.username), updated);
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ ok: false, error: 'Hành động không hợp lệ.' }, 400);
  } catch (err) {
    console.error('auth POST error:', err);
    metric('ca4.auth.error', 1, { action });
    return jsonResponse({ ok: false, error: 'Lỗi xử lý yêu cầu xác thực.' }, 500);
  } finally {
    metric('ca4.auth.duration_ms', performance.now() - startedAt);
  }
}
