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
    'Hệ thống Ôn thi Tổ hợp CA4 — Chuẩn cấu trúc BCA 6/2026 hỗ trợ đồng bộ trực tiếp bằng Tài khoản Google (Google Drive nhẹ hệ thống, không tốn tải máy chủ).',
  announcementType: 'info',
  allowRegistration: false,
  defaultStrictMode: true,
  maintenanceMode: false,
  googleClientId: '',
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
  const envGoogleId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  const merged = { ...DEFAULT_CONFIG, ...(cfg || {}) };
  if (!merged.googleClientId && envGoogleId) merged.googleClientId = envGoogleId;
  return merged;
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
  const now = Date.now();
  const maxAllowedTs = now + 60 * 1000;
  const TOMBSTONE_TTL_MS = 60 * 24 * 60 * 60 * 1000;

  const toMs = (v) => {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim()) {
      const n = Number(v);
      if (Number.isFinite(n)) return n;
      const p = new Date(v).getTime();
      if (Number.isFinite(p)) return p;
    }
    return 0;
  };

  const clampTs = (v) => {
    const t = toMs(v);
    if (t <= 0) return 0;
    return Math.min(t, maxAllowedTs);
  };

  const mergeTombstoneMap = (a, b) => {
    const out = {};
    const add = (src) => {
      if (!src || typeof src !== 'object' || Array.isArray(src)) return;
      Object.entries(src).forEach(([k, v]) => {
        if (!k) return;
        const ts = clampTs(v);
        if (!ts || now - ts > TOMBSTONE_TTL_MS) return;
        if (!out[k] || ts > out[k]) out[k] = ts;
      });
    };
    add(a);
    add(b);
    const entries = Object.entries(out).sort((x, y) => y[1] - x[1]).slice(0, 300);
    return Object.fromEntries(entries);
  };

  const deletedExams = mergeTombstoneMap(s.deletedExams, c.deletedExams);
  const deletedEssays = mergeTombstoneMap(s.deletedEssays, c.deletedEssays);
  const historyClearedAt = Math.max(clampTs(s.historyClearedAt), clampTs(c.historyClearedAt));

  // Merge fullExams by completedAt|examCode, preserving newest essayRubric & enforcing tombstones
  const examMap = new Map();
  const upsertExam = (h) => {
    if (!h || !h.examCode || !h.completedAt) return;
    const key = `${h.completedAt}|${h.examCode}`;
    const prev = examMap.get(key);
    if (!prev) {
      examMap.set(key, h);
      return;
    }
    const prevRubTs = (prev.essayRubric && Number(prev.essayRubric.updatedAt)) || (prev.essayRubric ? 1 : 0);
    const nextRubTs = (h.essayRubric && Number(h.essayRubric.updatedAt)) || (h.essayRubric ? 1 : 0);
    const mergedRubric = nextRubTs >= prevRubTs ? (h.essayRubric || prev.essayRubric) : prev.essayRubric;
    const mergedRestored = Math.max(clampTs(prev.restoredAt), clampTs(h.restoredAt));
    examMap.set(key, {
      ...prev,
      ...h,
      restoredAt: mergedRestored || undefined,
      essayRubric: mergedRubric || undefined
    });
  };
  (Array.isArray(s.fullExams) ? s.fullExams : []).forEach(upsertExam);
  (Array.isArray(c.fullExams) ? c.fullExams : []).forEach(upsertExam);
  const fullExams = Array.from(examMap.values())
    .filter((h) => {
      const key = `${h.completedAt}|${h.examCode}`;
      const effectiveTs = Math.max(toMs(h.completedAt), clampTs(h.restoredAt));
      if (historyClearedAt > 0 && effectiveTs <= historyClearedAt) return false;
      const delTs = deletedExams[key] || 0;
      if (delTs > 0 && delTs >= effectiveTs) return false;
      return true;
    })
    .sort((a, b) => toMs(b.completedAt) - toMs(a.completedAt))
    .slice(0, 150);

  // Merge savedEssays by essayIdx keeping newest updatedAt & enforcing tombstones
  const essayMap = new Map();
  const upsertEssay = (e) => {
    if (!e || typeof e.essayIdx !== 'number') return;
    const prev = essayMap.get(e.essayIdx);
    const prevTs = prev ? Math.max(toMs(prev.updatedAt), clampTs(prev.restoredAt)) : 0;
    const nextTs = Math.max(toMs(e.updatedAt), clampTs(e.restoredAt));
    if (!prev || nextTs >= prevTs) {
      essayMap.set(e.essayIdx, e);
    }
  };
  (Array.isArray(s.savedEssays) ? s.savedEssays : []).forEach(upsertEssay);
  (Array.isArray(c.savedEssays) ? c.savedEssays : []).forEach(upsertEssay);
  const savedEssays = Array.from(essayMap.values()).filter((e) => {
    const key = String(e.essayIdx);
    const effectiveTs = Math.max(toMs(e.updatedAt), clampTs(e.restoredAt));
    if (historyClearedAt > 0 && effectiveTs <= historyClearedAt) return false;
    const delTs = deletedEssays[key] || 0;
    if (delTs > 0 && delTs >= effectiveTs) return false;
    return true;
  });

  // Merge topicProgress keeping newest updatedAt
  const topicProgress = { ...(s.topicProgress || {}) };
  Object.entries(c.topicProgress || {}).forEach(([tid, val]) => {
    if (!val || typeof val !== 'object') return;
    const prev = topicProgress[tid];
    const sTs = Number(prev && prev.updatedAt) || new Date((prev && prev.updatedAt) || 0).getTime() || 0;
    const cTs = Number(val.updatedAt) || new Date(val.updatedAt || 0).getTime() || 0;
    if (!prev || cTs >= sTs) {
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

  // Merge flashcardProgress conflict-free (newest updatedAt wins, fallback to higher reps)
  const flashcardProgress = { ...(s.flashcardProgress || {}) };
  Object.entries(c.flashcardProgress || {}).forEach(([k, cVal]) => {
    const sVal = flashcardProgress[k];
    if (!sVal) {
      flashcardProgress[k] = cVal;
      return;
    }
    const sTs = (sVal && typeof sVal === 'object' && Number(sVal.updatedAt)) || 0;
    const cTs = (cVal && typeof cVal === 'object' && Number(cVal.updatedAt)) || 0;
    if (cTs && sTs) {
      flashcardProgress[k] = cTs >= sTs ? cVal : sVal;
    } else {
      const sReps = (sVal && typeof sVal === 'object' && Number(sVal.reps)) || (sVal === 'mastered' ? 1 : 0);
      const cReps = (cVal && typeof cVal === 'object' && Number(cVal.reps)) || (cVal === 'mastered' ? 1 : 0);
      flashcardProgress[k] = cReps >= sReps ? cVal : sVal;
    }
  });

  // Merge resolvedMistakes & starredFlashcards keeping latest timestamp
  const mergeTsMap = (a, b) => {
    const out = { ...(a || {}) };
    Object.entries(b || {}).forEach(([k, v]) => {
      if (!out[k] || Number(v) >= Number(out[k])) out[k] = v;
    });
    return out;
  };
  const resolvedMistakes = mergeTsMap(s.resolvedMistakes, c.resolvedMistakes);
  const starredFlashcards = mergeTsMap(s.starredFlashcards, c.starredFlashcards);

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

  // Merge essaySnapshots per examKey keeping unique timestamps, newest 8
  const essaySnapshots = { ...(s.essaySnapshots || {}) };
  Object.entries(c.essaySnapshots || {}).forEach(([examKey, cList]) => {
    const sList = Array.isArray(essaySnapshots[examKey]) ? essaySnapshots[examKey] : [];
    const byTs = new Map();
    sList.forEach((sn) => { if (sn && sn.ts) byTs.set(sn.ts, sn); });
    (Array.isArray(cList) ? cList : []).forEach((sn) => { if (sn && sn.ts) byTs.set(sn.ts, sn); });
    essaySnapshots[examKey] = Array.from(byTs.values())
      .sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0))
      .slice(0, 8);
  });

  // Merge studyGoals keeping newest updatedAt (preserve examDate when unset on older client)
  const sGoal = s.studyGoals && typeof s.studyGoals === 'object' ? s.studyGoals : null;
  const cGoal = c.studyGoals && typeof c.studyGoals === 'object' ? c.studyGoals : null;
  let studyGoals = sGoal || cGoal || null;
  if (sGoal && cGoal) {
    const sGTs = Number(sGoal.updatedAt) || 0;
    const cGTs = Number(cGoal.updatedAt) || 0;
    studyGoals = cGTs >= sGTs ? { ...sGoal, ...cGoal } : { ...cGoal, ...sGoal };
  }

  // Merge prefs keeping newest updatedAt
  const sPrefs = s.prefs && typeof s.prefs === 'object' ? s.prefs : {};
  const cPrefs = c.prefs && typeof c.prefs === 'object' ? c.prefs : {};
  const prefs = (Number(cPrefs.updatedAt) || 0) >= (Number(sPrefs.updatedAt) || 0)
    ? { ...sPrefs, ...cPrefs }
    : { ...cPrefs, ...sPrefs };

  return {
    version: Math.max(Number(s.version) || 0, Number(c.version) || 0) + 1,
    updatedAt: Date.now(),
    candidate: c.candidate || s.candidate || null,
    fullExams,
    savedEssays,
    deletedExams,
    deletedEssays,
    historyClearedAt,
    topicProgress,
    activeDraft,
    draftClearedAt: Math.max(Number(s.draftClearedAt) || 0, Number(c.draftClearedAt) || 0),
    flashcardProgress,
    resolvedMistakes,
    starredFlashcards,
    dailyActivity,
    studyGoals,
    essaySnapshots,
    prefs
  };
}
