import { Redis } from '@upstash/redis';
import crypto from 'node:crypto';
import { hashPassword, extractBearerToken, verifyToken } from './auth.js';

let redisInstance = null;

export function getRedis() {
  if (redisInstance) return redisInstance;
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    throw new Error('REDIS_NOT_CONFIGURED');
  }
  redisInstance = new Redis({ url, token });
  return redisInstance;
}

export const KEYS = {
  user: (u) => `ca4:user:${u}`,
  userData: (u) => `ca4:user_data:${u}`,
  sessions: (u) => `ca4:sessions:${u}`,
  usersIndex: 'ca4:users:index',
  config: 'ca4:config',
  customExams: 'ca4:custom_exams',
  auditLogs: 'ca4:audit_logs'
};

export const DEFAULT_CONFIG = {
  announcement:
    'Hệ thống Ôn thi Tổ hợp CA4 — Chuẩn cấu trúc BCA 6/2026 đã mở đồng bộ tài khoản. Đăng nhập để lưu và đồng bộ bài làm giữa nhiều thiết bị.',
  announcementType: 'info',
  allowRegistration: false,
  defaultStrictMode: true,
  maintenanceMode: false,
  updatedAt: null,
  updatedBy: 'system'
};

export function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, ...safe } = user;
  return safe;
}

export async function ensureSeeded(redis) {
  const existingAdmin = await redis.get(KEYS.user('admin'));
  if (!existingAdmin) {
    const initialPass = process.env.CA4_ADMIN_PASSWORD || 'Ca4Admin@2026';
    const now = new Date().toISOString();
    const adminUser = {
      username: 'admin',
      displayName: 'QUẢN TRỊ VIÊN CA4',
      sbd: 'ADMIN-CA4',
      room: 'Phòng Điều hành',
      school: 'Học viện An ninh nhân dân',
      role: 'admin',
      status: 'active',
      tokenVersion: 1,
      mustChangePassword: false,
      passwordHash: hashPassword(initialPass),
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
      lastSyncAt: null
    };
    await redis.set(KEYS.user('admin'), adminUser);
    await redis.sadd(KEYS.usersIndex, 'admin');
  }

  const existingCfg = await redis.get(KEYS.config);
  if (!existingCfg) {
    await redis.set(KEYS.config, { ...DEFAULT_CONFIG, updatedAt: new Date().toISOString() });
  }
}

export async function getSystemConfig(redis) {
  await ensureSeeded(redis);
  const cfg = await redis.get(KEYS.config);
  return { ...DEFAULT_CONFIG, ...(cfg || {}) };
}

export async function getCustomExams(redis) {
  const list = await redis.get(KEYS.customExams);
  return Array.isArray(list) ? list : [];
}

export async function getUserSessions(redis, username) {
  const list = await redis.get(KEYS.sessions(username));
  return Array.isArray(list) ? list : [];
}

export async function upsertSession(redis, username, sessionInfo) {
  const list = await getUserSessions(redis, username);
  const now = Date.now();
  const idx = list.findIndex((s) => s.sessionId === sessionInfo.sessionId);
  const nextItem = {
    sessionId: sessionInfo.sessionId,
    deviceLabel: sessionInfo.deviceLabel || 'Trình duyệt Web',
    origin: sessionInfo.origin || '',
    currentView: sessionInfo.currentView || 'home',
    activeExamCode: sessionInfo.activeExamCode || null,
    createdAt: idx >= 0 ? list[idx].createdAt : now,
    lastSeenAt: now,
    revoked: idx >= 0 ? Boolean(list[idx].revoked) : false
  };
  if (idx >= 0) list[idx] = nextItem;
  else list.unshift(nextItem);
  // Keep latest 10 sessions (or non-expired within 30 days)
  const pruned = list
    .filter((s) => now - (s.lastSeenAt || 0) < 30 * 24 * 60 * 60 * 1000)
    .slice(0, 10);
  await redis.set(KEYS.sessions(username), pruned);
  return pruned;
}

export async function authenticateRequest(request, redis) {
  const token = extractBearerToken(request);
  const payload = verifyToken(token);
  if (!payload) return { ok: false, status: 401, error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' };

  const user = await redis.get(KEYS.user(payload.sub));
  if (!user) return { ok: false, status: 401, error: 'Tài khoản không tồn tại.' };
  if (user.status === 'locked') {
    return { ok: false, status: 403, error: 'Tài khoản đã bị Quản trị viên tạm khóa.' };
  }
  if ((user.tokenVersion || 1) !== (payload.ver || 1)) {
    return { ok: false, status: 401, error: 'Phiên đăng nhập đã bị thu hồi do đổi mật khẩu hoặc cập nhật quyền.' };
  }

  const sessions = await getUserSessions(redis, user.username);
  const sess = sessions.find((s) => s.sessionId === payload.sid);
  if (sess && sess.revoked) {
    return { ok: false, status: 401, error: 'Phiên làm việc trên thiết bị này đã bị ngắt kết nối.' };
  }

  return { ok: true, user, payload, sessions };
}

export async function appendAuditLog(redis, actor, action, target, detail) {
  const entry = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    ts: new Date().toISOString(),
    actor,
    action,
    target: target || '',
    detail: detail || ''
  };
  await redis.lpush(KEYS.auditLogs, entry);
  await redis.ltrim(KEYS.auditLogs, 0, 99);
  return entry;
}

export function mergeUserData(serverRaw, clientRaw) {
  const s = serverRaw && typeof serverRaw === 'object' ? serverRaw : {};
  const c = clientRaw && typeof clientRaw === 'object' ? clientRaw : {};

  // Merge fullExams by completedAt|examCode
  const examMap = new Map();
  (Array.isArray(s.fullExams) ? s.fullExams : []).forEach((h) => {
    if (h && h.examCode && h.completedAt) examMap.set(`${h.completedAt}|${h.examCode}`, h);
  });
  (Array.isArray(c.fullExams) ? c.fullExams : []).forEach((h) => {
    if (h && h.examCode && h.completedAt) examMap.set(`${h.completedAt}|${h.examCode}`, h);
  });
  const fullExams = Array.from(examMap.values())
    .sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt))
    .slice(0, 150);

  // Merge savedEssays by essayIdx keeping newest updatedAt
  const essayMap = new Map();
  (Array.isArray(s.savedEssays) ? s.savedEssays : []).forEach((e) => {
    if (e && typeof e.essayIdx === 'number') essayMap.set(e.essayIdx, e);
  });
  (Array.isArray(c.savedEssays) ? c.savedEssays : []).forEach((e) => {
    if (!e || typeof e.essayIdx !== 'number') return;
    const prev = essayMap.get(e.essayIdx);
    if (!prev || new Date(e.updatedAt || 0) >= new Date(prev.updatedAt || 0)) {
      essayMap.set(e.essayIdx, e);
    }
  });
  const savedEssays = Array.from(essayMap.values());

  // Merge topicProgress keeping higher updatedAt or progress
  const topicProgress = { ...(s.topicProgress || {}) };
  Object.entries(c.topicProgress || {}).forEach(([tid, val]) => {
    if (!val || typeof val !== 'object') return;
    const prev = topicProgress[tid];
    if (!prev || new Date(val.updatedAt || 0) >= new Date(prev.updatedAt || 0)) {
      topicProgress[tid] = val;
    }
  });

  // Merge activeDraft keeping the newest savedAt
  let activeDraft = null;
  if (c.clearDraft && (!s.activeDraft || (c.draftClearedAt || 0) >= (s.activeDraft.savedAt || 0))) {
    activeDraft = null;
  } else {
    const sSaved = (s.activeDraft && Number(s.activeDraft.savedAt)) || 0;
    const cSaved = (c.activeDraft && Number(c.activeDraft.savedAt)) || 0;
    activeDraft = cSaved >= sSaved ? (c.activeDraft || s.activeDraft || null) : s.activeDraft;
  }

  // Merge flashcardProgress
  const flashcardProgress = { ...(s.flashcardProgress || {}), ...(c.flashcardProgress || {}) };
  const resolvedMistakes = { ...(s.resolvedMistakes || {}), ...(c.resolvedMistakes || {}) };
  const starredFlashcards = { ...(s.starredFlashcards || {}), ...(c.starredFlashcards || {}) };

  // Merge dailyActivity taking max per field per day
  const dailyActivity = { ...(s.dailyActivity || {}) };
  Object.entries(c.dailyActivity || {}).forEach(([day, rec]) => {
    if (!rec || typeof rec !== 'object') return;
    const prev = dailyActivity[day] || { mcq: 0, essay: 0, flashcard: 0, exams: 0 };
    dailyActivity[day] = {
      mcq: Math.max(Number(prev.mcq) || 0, Number(rec.mcq) || 0),
      essay: Math.max(Number(prev.essay) || 0, Number(rec.essay) || 0),
      flashcard: Math.max(Number(prev.flashcard) || 0, Number(rec.flashcard) || 0),
      exams: Math.max(Number(prev.exams) || 0, Number(rec.exams) || 0)
    };
  });

  const essaySnapshots = { ...(s.essaySnapshots || {}), ...(c.essaySnapshots || {}) };

  return {
    version: Math.max(Number(s.version) || 0, Number(c.version) || 0) + 1,
    updatedAt: Date.now(),
    candidate: c.candidate || s.candidate || null,
    fullExams,
    savedEssays,
    topicProgress,
    activeDraft,
    draftClearedAt: Math.max(Number(s.draftClearedAt) || 0, Number(c.draftClearedAt) || 0),
    flashcardProgress,
    resolvedMistakes,
    starredFlashcards,
    dailyActivity,
    studyGoals: c.studyGoals || s.studyGoals || null,
    essaySnapshots,
    prefs: { ...(s.prefs || {}), ...(c.prefs || {}) }
  };
}
