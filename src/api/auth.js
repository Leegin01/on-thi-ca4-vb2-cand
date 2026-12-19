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
      const user = await redis.get(KEYS.user(username));
      if (!user || !verifyPassword(password, user.passwordHash)) {
        metric('ca4.auth.login', 1, { outcome: 'invalid' });
        return jsonResponse({ ok: false, error: 'Tên đăng nhập hoặc mật khẩu không đúng.' }, 401);
      }
      if (user.status === 'locked') {
        metric('ca4.auth.login', 1, { outcome: 'locked' });
        return jsonResponse({ ok: false, error: 'Tài khoản này đang bị tạm khóa. Liên hệ Quản trị viên.' }, 403);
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
      const cfg = await getSystemConfig(redis);
      if (!cfg.allowRegistration) {
        return jsonResponse({ ok: false, error: 'Quản trị viên hiện đang tạm đóng đăng ký tài khoản mới.' }, 403);
      }
      const username = sanitizeUsername(body.username);
      const password = String(body.password || '');
      const displayName = String(body.displayName || '').trim().toUpperCase();
      const sbd = String(body.sbd || '').trim().toUpperCase();
      const school = String(body.school || 'Học viện An ninh nhân dân').trim();

      if (!username || username.length < 3 || username.length > 32) {
        return jsonResponse({ ok: false, error: 'Tên đăng nhập phải từ 3–32 ký tự (chữ thường, số, ., _, -).' }, 400);
      }
      if (password.length < 6) {
        return jsonResponse({ ok: false, error: 'Mật khẩu phải có ít nhất 6 ký tự.' }, 400);
      }

      const existing = await redis.get(KEYS.user(username));
      if (existing) {
        return jsonResponse({ ok: false, error: 'Tên đăng nhập này đã có người sử dụng.' }, 409);
      }

      const now = new Date().toISOString();
      const sessionId = crypto.randomUUID ? crypto.randomUUID() : 'sess_' + Date.now();
      const newUser = {
        username,
        displayName: displayName || username.toUpperCase(),
        sbd: sbd || 'BCA-' + username.toUpperCase().slice(0, 8),
        room: String(body.room || 'Thí sinh tự do').trim(),
        school,
        role: 'user', // Always force standard user role on self-registration
        status: 'active',
        tokenVersion: 1,
        passwordHash: hashPassword(password),
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
        lastSyncAt: null
      };

      await redis.set(KEYS.user(username), newUser);
      await redis.sadd(KEYS.usersIndex, username);
      const sessions = await upsertSession(redis, username, {
        sessionId,
        deviceLabel,
        origin,
        currentView: 'home'
      });

      const token = signToken({
        sub: newUser.username,
        role: newUser.role,
        ver: newUser.tokenVersion,
        sid: sessionId
      });

      await appendAuditLog(redis, username, 'REGISTER', username, `Đăng ký tài khoản thí sinh (${school})`);
      metric('ca4.auth.register', 1, { outcome: 'success' });

      return jsonResponse({
        ok: true,
        token,
        sessionId,
        user: sanitizeUser(newUser),
        sessions,
        serverTime: Date.now()
      }, 201);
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
