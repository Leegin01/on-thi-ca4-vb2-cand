import crypto from 'node:crypto';
import { metric } from '@vercel/functions';
import { jsonResponse, optionsResponse, readJsonBody } from './_lib/http.js';
import { hashPassword, sanitizeUsername } from './_lib/auth.js';
import {
  getRedis,
  KEYS,
  ensureSeeded,
  sanitizeUser,
  authenticateRequest,
  getSystemConfig,
  getCustomExams,
  getUserSessions,
  appendAuditLog
} from './_lib/store.js';

export function OPTIONS() {
  return optionsResponse();
}

async function requireAdmin(request, redis) {
  await ensureSeeded(redis);
  const auth = await authenticateRequest(request, redis);
  if (!auth.ok) return auth;
  if (auth.user.role !== 'admin') {
    return { ok: false, status: 403, error: 'Bạn không có quyền Quản trị viên (Admin) để truy cập mục này.' };
  }
  return auth;
}

export async function GET(request) {
  const startedAt = performance.now();
  try {
    const redis = getRedis();
    const auth = await requireAdmin(request, redis);
    if (!auth.ok) {
      return jsonResponse({ ok: false, error: auth.error }, auth.status);
    }

    const url = new URL(request.url);
    const view = url.searchParams.get('view') || 'overview';
    const targetUsername = sanitizeUsername(url.searchParams.get('username') || '');

    if (view === 'user_detail' && targetUsername) {
      const [user, userData, sessions] = await Promise.all([
        redis.get(KEYS.user(targetUsername)),
        redis.get(KEYS.userData(targetUsername)),
        getUserSessions(redis, targetUsername)
      ]);
      if (!user) return jsonResponse({ ok: false, error: 'Không tìm thấy người dùng.' }, 404);
      return jsonResponse({
        ok: true,
        user: sanitizeUser(user),
        data: userData || null,
        sessions
      });
    }

    const usernames = (await redis.smembers(KEYS.usersIndex)) || [];
    const [config, customExams, auditLogs] = await Promise.all([
      getSystemConfig(redis),
      getCustomExams(redis),
      redis.lrange(KEYS.auditLogs, 0, 39)
    ]);

    const usersSummary = [];
    const recentSubmissions = [];
    let totalExamsSubmitted = 0;
    let totalMcqSum = 0;
    let activeSessionsTotal = 0;
    const now = Date.now();

    // Batch fetch users, data, sessions
    await Promise.all(
      usernames.map(async (uname) => {
        const [u, uData, sessions] = await Promise.all([
          redis.get(KEYS.user(uname)),
          redis.get(KEYS.userData(uname)),
          getUserSessions(redis, uname)
        ]);
        if (!u) return;
        const exams = (uData && Array.isArray(uData.fullExams)) ? uData.fullExams : [];
        const essays = (uData && Array.isArray(uData.savedEssays)) ? uData.savedEssays : [];
        const activeSess = sessions.filter((s) => !s.revoked && now - (s.lastSeenAt || 0) < 24 * 60 * 60 * 1000);
        activeSessionsTotal += activeSess.length;

        let bestMcq = 0;
        let avgMcq = 0;
        if (exams.length) {
          exams.forEach((ex) => {
            const sc = Number(ex.mcqScore) || 0;
            if (sc > bestMcq) bestMcq = sc;
            totalMcqSum += sc;
            totalExamsSubmitted++;
            recentSubmissions.push({
              username: u.username,
              displayName: u.displayName,
              sbd: u.sbd,
              examCode: ex.examCode,
              mcqScore: sc,
              mcqCorrect: ex.mcqCorrect,
              mcqTotal: ex.mcqTotal,
              essayWordCount: ex.essayWordCount || 0,
              completedAt: ex.completedAt
            });
          });
          avgMcq = exams.reduce((s, e) => s + (Number(e.mcqScore) || 0), 0) / exams.length;
        }

        usersSummary.push({
          ...sanitizeUser(u),
          examCount: exams.length,
          essayCount: essays.length,
          bestMcq,
          avgMcq,
          hasActiveDraft: Boolean(uData && uData.activeDraft),
          activeDraftCode: (uData && uData.activeDraft && uData.activeDraft.examId) || null,
          activeSessionsCount: activeSess.length,
          sessions: sessions.slice(0, 5)
        });
      })
    );

    usersSummary.sort((a, b) => (a.role === 'admin' ? -1 : 1) - (b.role === 'admin' ? -1 : 1) || a.username.localeCompare(b.username));
    recentSubmissions.sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));

    metric('ca4.admin.overview', 1, { outcome: 'success' });
    return jsonResponse({
      ok: true,
      stats: {
        totalUsers: usersSummary.length,
        adminCount: usersSummary.filter((u) => u.role === 'admin').length,
        activeSessionsTotal,
        totalExamsSubmitted,
        systemAvgMcq: totalExamsSubmitted ? totalMcqSum / totalExamsSubmitted : 0
      },
      users: usersSummary,
      recentSubmissions: recentSubmissions.slice(0, 30),
      config,
      customExams,
      auditLogs: auditLogs || [],
      serverTime: now
    });
  } catch (err) {
    console.error('admin GET error:', err);
    metric('ca4.admin.overview', 1, { outcome: 'error' });
    return jsonResponse({ ok: false, error: 'Lỗi tải bảng điều khiển Quản trị viên.' }, 500);
  } finally {
    metric('ca4.admin.duration_ms', performance.now() - startedAt);
  }
}

export async function POST(request) {
  const startedAt = performance.now();
  let action = 'unknown';
  try {
    const redis = getRedis();
    const auth = await requireAdmin(request, redis);
    if (!auth.ok) {
      return jsonResponse({ ok: false, error: auth.error }, auth.status);
    }

    const body = await readJsonBody(request, 2000000);
    action = String(body.action || '');
    const actor = auth.user.username;

    if (action === 'create_user') {
      const username = sanitizeUsername(body.username);
      const password = String(body.password || '');
      const role = body.role === 'admin' ? 'admin' : 'user';
      if (!username || username.length < 3 || password.length < 6) {
        return jsonResponse({ ok: false, error: 'Tên đăng nhập (≥3 ký tự) và mật khẩu (≥6 ký tự) không hợp lệ.' }, 400);
      }
      const existing = await redis.get(KEYS.user(username));
      if (existing) {
        return jsonResponse({ ok: false, error: 'Tên đăng nhập đã tồn tại.' }, 409);
      }
      const now = new Date().toISOString();
      const newUser = {
        username,
        displayName: String(body.displayName || username).trim().toUpperCase(),
        sbd: String(body.sbd || 'BCA-' + username.toUpperCase()).trim().toUpperCase(),
        room: String(body.room || 'Phòng thi 01').trim(),
        school: String(body.school || 'Học viện An ninh nhân dân').trim(),
        role,
        status: 'active',
        tokenVersion: 1,
        passwordHash: hashPassword(password),
        createdAt: now,
        updatedAt: now,
        lastLoginAt: null,
        lastSyncAt: null
      };
      await redis.set(KEYS.user(username), newUser);
      await redis.sadd(KEYS.usersIndex, username);
      await appendAuditLog(redis, actor, 'CREATE_USER', username, `Vai trò: ${role}, SBD: ${newUser.sbd}`);
      metric('ca4.admin.action', 1, { action: 'create_user' });
      return jsonResponse({ ok: true, user: sanitizeUser(newUser) }, 201);
    }

    if (action === 'update_user') {
      const username = sanitizeUsername(body.username);
      const user = await redis.get(KEYS.user(username));
      if (!user) return jsonResponse({ ok: false, error: 'Không tìm thấy tài khoản.' }, 404);

      if (username === actor && body.role && body.role !== 'admin') {
        return jsonResponse({ ok: false, error: 'Không thể tự hạ quyền Admin của chính mình.' }, 400);
      }
      if (username === actor && body.status === 'locked') {
        return jsonResponse({ ok: false, error: 'Không thể tự khóa tài khoản của chính mình.' }, 400);
      }

      const changes = [];
      if (body.role === 'admin' || body.role === 'user') {
        if (user.role !== body.role) {
          user.role = body.role;
          user.tokenVersion = (user.tokenVersion || 1) + 1;
          changes.push(`quyền → ${body.role}`);
        }
      }
      if (body.status === 'active' || body.status === 'locked') {
        if (user.status !== body.status) {
          user.status = body.status;
          if (body.status === 'locked') user.tokenVersion = (user.tokenVersion || 1) + 1;
          changes.push(`trạng thái → ${body.status}`);
        }
      }
      if (body.displayName) user.displayName = String(body.displayName).trim().toUpperCase();
      if (body.sbd) user.sbd = String(body.sbd).trim().toUpperCase();
      if (body.school) user.school = String(body.school).trim();
      if (body.newPassword && String(body.newPassword).length >= 6) {
        user.passwordHash = hashPassword(String(body.newPassword));
        user.tokenVersion = (user.tokenVersion || 1) + 1;
        changes.push('đặt lại mật khẩu');
      }
      user.updatedAt = new Date().toISOString();
      await redis.set(KEYS.user(username), user);
      await appendAuditLog(redis, actor, 'UPDATE_USER', username, changes.join(', ') || 'Cập nhật hồ sơ');
      metric('ca4.admin.action', 1, { action: 'update_user' });
      return jsonResponse({ ok: true, user: sanitizeUser(user) });
    }

    if (action === 'delete_user') {
      const username = sanitizeUsername(body.username);
      if (!username || username === actor || username === 'admin') {
        return jsonResponse({ ok: false, error: 'Không thể xóa tài khoản Admin gốc hoặc tài khoản đang đăng nhập.' }, 400);
      }
      await Promise.all([
        redis.del(KEYS.user(username)),
        redis.del(KEYS.userData(username)),
        redis.del(KEYS.sessions(username)),
        redis.srem(KEYS.usersIndex, username)
      ]);
      await appendAuditLog(redis, actor, 'DELETE_USER', username, 'Đã xóa tài khoản & dữ liệu đồng bộ');
      metric('ca4.admin.action', 1, { action: 'delete_user' });
      return jsonResponse({ ok: true });
    }

    if (action === 'revoke_user_session') {
      const username = sanitizeUsername(body.username);
      const sessionId = String(body.sessionId || '');
      const list = await getUserSessions(redis, username);
      const updated = list.map((s) => (!sessionId || s.sessionId === sessionId ? { ...s, revoked: true } : s));
      await redis.set(KEYS.sessions(username), updated);
      await appendAuditLog(redis, actor, 'REVOKE_SESSION', username, sessionId || 'Tất cả phiên');
      metric('ca4.admin.action', 1, { action: 'revoke_session' });
      return jsonResponse({ ok: true, sessions: updated });
    }

    if (action === 'update_config') {
      const cur = await getSystemConfig(redis);
      let nextGoogleClientId = cur.googleClientId || '';
      if (body.googleClientId !== undefined) {
        const cleaned = String(body.googleClientId || '').trim().slice(0, 200);
        if (cleaned && !/^[a-zA-Z0-9._-]+\.apps\.googleusercontent\.com$/.test(cleaned)) {
          return jsonResponse({ ok: false, error: 'Google OAuth Client ID phải có dạng "...apps.googleusercontent.com".' }, 400);
        }
        nextGoogleClientId = cleaned;
      }
      const next = {
        ...cur,
        announcement: body.announcement !== undefined ? String(body.announcement).trim() : cur.announcement,
        announcementType: ['info', 'warning', 'danger'].includes(body.announcementType) ? body.announcementType : cur.announcementType,
        allowRegistration: false,
        defaultStrictMode: body.defaultStrictMode !== undefined ? Boolean(body.defaultStrictMode) : cur.defaultStrictMode,
        maintenanceMode: body.maintenanceMode !== undefined ? Boolean(body.maintenanceMode) : cur.maintenanceMode,
        googleClientId: nextGoogleClientId,
        updatedAt: new Date().toISOString(),
        updatedBy: actor
      };
      await redis.set(KEYS.config, next);
      await appendAuditLog(redis, actor, 'UPDATE_CONFIG', 'system', `Thi chuẩn=${next.defaultStrictMode}, Bảo trì=${next.maintenanceMode}, GoogleSync=${Boolean(next.googleClientId)}`);
      metric('ca4.admin.action', 1, { action: 'update_config' });
      return jsonResponse({ ok: true, config: next });
    }

    if (action === 'save_custom_exam') {
      const ex = body.exam || {};
      if (!ex.code || !ex.title) {
        return jsonResponse({ ok: false, error: 'Thiếu mã đề hoặc tiêu đề đề thi.' }, 400);
      }
      const list = await getCustomExams(redis);
      const id = ex.id || 'custom-' + (crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Date.now());
      const item = {
        id,
        code: String(ex.code).trim().toUpperCase(),
        title: String(ex.title).trim(),
        essayIdx: Number(ex.essayIdx) || 0,
        seed: Number(ex.seed) || Math.floor(Date.now() % 1000000),
        essayMinutes: Number(ex.essayMinutes) || 60,
        mcqMinutes: Number(ex.mcqMinutes) || 90,
        mcqOnly: Boolean(ex.mcqOnly),
        note: String(ex.note || '').trim(),
        createdBy: actor,
        updatedAt: new Date().toISOString()
      };
      const idx = list.findIndex((x) => x.id === id);
      if (idx >= 0) list[idx] = item;
      else list.unshift(item);
      await redis.set(KEYS.customExams, list.slice(0, 50));
      await appendAuditLog(redis, actor, 'SAVE_CUSTOM_EXAM', item.code, item.title);
      metric('ca4.admin.action', 1, { action: 'save_custom_exam' });
      return jsonResponse({ ok: true, customExams: list });
    }

    if (action === 'delete_custom_exam') {
      const id = String(body.id || '');
      const list = (await getCustomExams(redis)).filter((x) => x.id !== id);
      await redis.set(KEYS.customExams, list);
      await appendAuditLog(redis, actor, 'DELETE_CUSTOM_EXAM', id, 'Xóa đề thi tùy chỉnh');
      return jsonResponse({ ok: true, customExams: list });
    }

    return jsonResponse({ ok: false, error: 'Hành động quản trị không hợp lệ.' }, 400);
  } catch (err) {
    console.error('admin POST error:', err);
    metric('ca4.admin.action', 1, { action, outcome: 'error' });
    return jsonResponse({ ok: false, error: 'Lỗi xử lý thao tác Quản trị viên.' }, 500);
  } finally {
    metric('ca4.admin.duration_ms', performance.now() - startedAt);
  }
}
