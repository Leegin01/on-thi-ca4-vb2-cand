(function () {
  'use strict';

  const DEFAULT_GOOGLE_CLIENT_ID = '372143247418-8bt1ave5orm4vecldgsu6k25pup05sak.apps.googleusercontent.com';
  const STORAGE_CLIENT_ID_KEY = 'ca4_google_client_id_v1';
  const STORAGE_PROFILE_KEY = 'ca4_google_profile_v1';
  const STORAGE_FILE_ID_KEY = 'ca4_gdrive_file_id_v1';
  const STORAGE_MOD_TIME_KEY = 'ca4_gdrive_mod_time_v1';
  const STORAGE_LAST_SYNC_KEY = 'ca4_gdrive_last_sync_v1';
  const STORAGE_LAST_SIZE_KEY = 'ca4_gdrive_last_size_v1';
  const STORAGE_DIRTY_KEY = 'ca4_gdrive_dirty_v1';
  const STORAGE_DRAFT_CLEARED_KEY = 'ca4_draft_cleared_at_v1';
  const STORAGE_PREFS_TS_KEY = 'ca4_prefs_updated_at_v1';
  const STORAGE_SEEN_BANK_KEY = 'ca4_seen_bank_v1';
  const STORAGE_TOPIC_RESET_KEY = 'ca4_topic_reset_at_v1';
  const SESSION_TOKEN_KEY = 'ca4_gdrive_sess_tok_v1';
  const SYNC_FILE_NAME = 'ca4-vb2-sync.json';
  const SCOPES = 'openid email profile https://www.googleapis.com/auth/drive.appdata';
  const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

  // Snappy yet ultra-lightweight intervals (metadata check is ~100 bytes!)
  const AUTO_PULL_THROTTLE_MS = 60 * 1000; // 1 phút kiểm tra modifiedTime khi quay lại tab
  const AUTO_HEARTBEAT_MS = 2 * 60 * 1000; // 2 phút kiểm tra metadata khi đang mở tab
  const PUSH_DEBOUNCE_MS = 3 * 1000; // 3 giây gom thao tác gõ/trắc nghiệm
  const PUSH_FAST_MS = 900; // ~0.9 giây cho thao tác quan trọng (nộp/xóa/flashcard/mục tiêu)
  const TOKEN_REFRESH_LEAD_MS = 120 * 1000; // tự làm mới token trước khi hết hạn 2 phút

  const FAST_SOURCES = new Set([
    'history-delete',
    'essay-delete',
    'history-clear',
    'import',
    'topic-reset',
    'goals',
    'candidate',
    'cheatsheet',
    'starred',
    'mistakes',
    'flashcard',
    'theme',
    'sound',
    'tts',
    'prefs',
    'rubric'
  ]);
  const PREF_SOURCES = new Set(['prefs', 'theme', 'sound', 'tts']);

  const gState = {
    accessToken: null,
    tokenExpiresAt: 0,
    profile: null,
    fileId: null,
    remoteModifiedTime: '',
    lastPayloadBytes: 0,
    status: 'idle', // 'idle' | 'syncing' | 'synced' | 'offline' | 'needs_reconnect' | 'error'
    needsConsent: false,
    lastSyncAt: 0,
    lastError: '',
    dirty: false,
    inFlight: false,
    queued: false,
    queuedFast: false,
    silentRefreshTried: false,
    gisLoaded: false,
    gisLoading: null,
    tokenClient: null,
    tokenClientForId: ''
  };

  let pushTimer = null;
  let heartbeatTimer = null;
  let retryTimer = null;
  let retryCount = 0;

  function B() {
    return window.CA4_BRIDGE;
  }

  function $(id) {
    return document.getElementById(id);
  }

  function readLS(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeLS(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // Ignore quota errors
    }
  }

  function toMs(v) {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim()) {
      const n = Number(v);
      if (Number.isFinite(n)) return n;
      const p = new Date(v).getTime();
      if (Number.isFinite(p)) return p;
    }
    return 0;
  }

  function getClientId() {
    const serverCfg = window.CA4_BOOTSTRAP_CONFIG;
    if (serverCfg && serverCfg.googleClientId) {
      return String(serverCfg.googleClientId).trim();
    }
    try {
      const localCid = String(localStorage.getItem(STORAGE_CLIENT_ID_KEY) || '').trim();
      if (localCid) return localCid;
    } catch {
      // Ignore
    }
    return DEFAULT_GOOGLE_CLIENT_ID;
  }

  function saveLocalClientId(raw) {
    const cleaned = String(raw || '').trim();
    if (!cleaned) {
      try {
        localStorage.removeItem(STORAGE_CLIENT_ID_KEY);
      } catch {}
      return { ok: true, value: '' };
    }
    if (!/^[a-zA-Z0-9._-]+\.apps\.googleusercontent\.com$/.test(cleaned)) {
      return { ok: false, error: 'Client ID phải có dạng "...apps.googleusercontent.com".' };
    }
    try {
      localStorage.setItem(STORAGE_CLIENT_ID_KEY, cleaned);
    } catch {}
    gState.tokenClient = null;
    gState.tokenClientForId = '';
    return { ok: true, value: cleaned };
  }

  function saveSessionToken(token, expiresAt) {
    gState.accessToken = token || null;
    gState.tokenExpiresAt = Number(expiresAt) || 0;
    try {
      if (token && gState.tokenExpiresAt > Date.now()) {
        sessionStorage.setItem(SESSION_TOKEN_KEY, JSON.stringify({ t: token, e: gState.tokenExpiresAt }));
      } else {
        sessionStorage.removeItem(SESSION_TOKEN_KEY);
      }
    } catch {
      // Ignore sessionStorage errors (private browsing)
    }
  }

  function loadSessionToken() {
    try {
      const raw = sessionStorage.getItem(SESSION_TOKEN_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.t && Number(parsed.e) > Date.now() + 30000) {
        gState.accessToken = String(parsed.t);
        gState.tokenExpiresAt = Number(parsed.e);
      } else {
        sessionStorage.removeItem(SESSION_TOKEN_KEY);
      }
    } catch {
      // Ignore
    }
  }

  function isTokenValid() {
    return Boolean(gState.accessToken && Date.now() < gState.tokenExpiresAt - 30000);
  }

  function isConnected() {
    return Boolean(gState.profile && gState.profile.email);
  }

  function setDirty(flag) {
    gState.dirty = Boolean(flag);
    try {
      if (flag) localStorage.setItem(STORAGE_DIRTY_KEY, '1');
      else localStorage.removeItem(STORAGE_DIRTY_KEY);
    } catch {}
  }

  function loadStoredMeta() {
    gState.profile = readLS(STORAGE_PROFILE_KEY, null);
    gState.fileId = localStorage.getItem(STORAGE_FILE_ID_KEY) || null;
    gState.remoteModifiedTime = localStorage.getItem(STORAGE_MOD_TIME_KEY) || '';
    gState.lastSyncAt = Number(localStorage.getItem(STORAGE_LAST_SYNC_KEY)) || 0;
    gState.lastPayloadBytes = Number(localStorage.getItem(STORAGE_LAST_SIZE_KEY)) || 0;
    gState.dirty = localStorage.getItem(STORAGE_DIRTY_KEY) === '1';
    loadSessionToken();
    if (isConnected()) {
      if (navigator.onLine === false) gState.status = 'offline';
      else if (isTokenValid()) gState.status = gState.dirty ? 'synced' : 'synced';
      else gState.status = 'needs_reconnect';
    }
  }

  function getPublicState() {
    return {
      connected: isConnected(),
      hasValidToken: isTokenValid(),
      profile: gState.profile,
      status: gState.status,
      lastSyncAt: gState.lastSyncAt,
      lastPayloadBytes: gState.lastPayloadBytes,
      lastError: gState.lastError,
      needsConsent: gState.needsConsent,
      dirty: gState.dirty,
      hasClientId: Boolean(getClientId())
    };
  }

  function notifyUi() {
    document.dispatchEvent(new CustomEvent('ca4:google-sync-changed', { detail: getPublicState() }));
  }

  // ==================== LAZY LOAD GOOGLE IDENTITY SERVICES ====================
  function isGisReady() {
    return Boolean(window.google && window.google.accounts && window.google.accounts.oauth2);
  }

  function ensureGisLoaded() {
    if (isGisReady()) {
      gState.gisLoaded = true;
      return Promise.resolve();
    }
    if (gState.gisLoading) return gState.gisLoading;
    gState.gisLoading = new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
      if (existing) {
        existing.addEventListener('load', () => {
          gState.gisLoaded = true;
          resolve();
        });
        existing.addEventListener('error', () => {
          gState.gisLoading = null;
          reject(new Error('Không thể tải Google Identity Services (có thể bị chặn bởi trình chặn quảng cáo hoặc mạng).'));
        });
        return;
      }
      const script = document.createElement('script');
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.onload = () => {
        gState.gisLoaded = true;
        resolve();
      };
      script.onerror = () => {
        gState.gisLoading = null;
        reject(new Error('Không thể tải SDK Google (kiểm tra mạng hoặc trình chặn quảng cáo).'));
      };
      document.head.appendChild(script);
    });
    return gState.gisLoading;
  }

  function triggerTokenPopup(clientId, promptMode, resolve, reject) {
    try {
      const callback = (resp) => {
        if (!resp || resp.error) {
          const msg = (resp && (resp.error_description || resp.error)) || 'Đã hủy đăng nhập Google.';
          reject(new Error(msg));
          return;
        }
        const grantedScope = String(resp.scope || '');
        if (grantedScope && !grantedScope.includes('drive.appdata')) {
          gState.needsConsent = true;
          saveSessionToken(null, 0);
          reject(
            new Error(
              'Bạn chưa tích chọn quyền Google Drive (appDataFolder). Vui lòng bấm lại và tích chọn ô quyền Google Drive khi Google hỏi.'
            )
          );
          return;
        }
        gState.needsConsent = false;
        const expiresIn = Number(resp.expires_in) || 3500;
        saveSessionToken(resp.access_token, Date.now() + expiresIn * 1000);
        gState.silentRefreshTried = false;
        resolve(resp.access_token);
      };
      if (!gState.tokenClient || gState.tokenClientForId !== clientId) {
        gState.tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: SCOPES,
          include_granted_scopes: true,
          callback,
          error_callback: (err) => {
            const errType = (err && err.type) || '';
            const friendly =
              errType === 'popup_closed'
                ? 'Bạn đã đóng cửa sổ đăng nhập Google.'
                : errType === 'popup_failed_to_open'
                ? 'Trình duyệt đã chặn cửa sổ bật lên (popup). Vui lòng cho phép popup cho trang này rồi bấm lại.'
                : (err && err.message) || 'Không thể mở cửa sổ đăng nhập Google.';
            reject(new Error(friendly));
          }
        });
        gState.tokenClientForId = clientId;
      } else {
        gState.tokenClient.callback = callback;
      }
      const reqOpts = { prompt: promptMode !== undefined ? promptMode : '' };
      if (isConnected() && gState.profile && gState.profile.email && promptMode !== 'select_account') {
        reqOpts.hint = gState.profile.email;
      }
      gState.tokenClient.requestAccessToken(reqOpts);
    } catch (err) {
      reject(err);
    }
  }

  function requestAccessToken(promptMode) {
    const clientId = getClientId();
    if (!clientId) {
      return Promise.reject(new Error('MISSING_CLIENT_ID'));
    }
    if (isGisReady()) {
      return new Promise((resolve, reject) => triggerTokenPopup(clientId, promptMode, resolve, reject));
    }
    return ensureGisLoaded().then(
      () => new Promise((resolve, reject) => triggerTokenPopup(clientId, promptMode, resolve, reject))
    );
  }

  async function trySilentTokenRefresh() {
    if (!isConnected() || isTokenValid() || gState.silentRefreshTried || navigator.onLine === false) {
      return false;
    }
    gState.silentRefreshTried = true;
    try {
      await ensureGisLoaded();
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('SILENT_TIMEOUT')), 7000);
        triggerTokenPopup(
          getClientId(),
          'none',
          (tok) => {
            clearTimeout(timer);
            resolve(tok);
          },
          (err) => {
            clearTimeout(timer);
            reject(err);
          }
        );
      });
      notifyUi();
      return true;
    } catch {
      return false;
    }
  }

  async function fetchGoogleProfile(token) {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: 'Bearer ' + token }
    });
    if (!res.ok) throw new Error('Không thể lấy thông tin tài khoản Google.');
    const info = await res.json();
    return {
      sub: info.sub || '',
      email: info.email || '',
      name: info.name || (info.email ? info.email.split('@')[0] : 'Google User'),
      picture: info.picture || ''
    };
  }

  // ==================== CONFLICT-FREE MERGE ENGINE (v3 — FULL COVERAGE) ====================
  function mergeSnapshots(remoteRaw, localRaw) {
    const s = remoteRaw && typeof remoteRaw === 'object' ? remoteRaw : {};
    const c = localRaw && typeof localRaw === 'object' ? localRaw : {};
    const now = Date.now();
    const maxAllowedTs = now + 60 * 1000;
    const TOMBSTONE_TTL_MS = 60 * 24 * 60 * 60 * 1000;

    const clampTs = (v) => {
      const t = toMs(v);
      return t > 0 ? Math.min(t, maxAllowedTs) : 0;
    };

    const mergeTombstones = (a, b) => {
      const out = {};
      const add = (src) => {
        if (!src || typeof src !== 'object' || Array.isArray(src)) return;
        Object.entries(src).forEach(([k, v]) => {
          const ts = clampTs(v);
          if (!k || !ts || now - ts > TOMBSTONE_TTL_MS) return;
          if (!out[k] || ts > out[k]) out[k] = ts;
        });
      };
      add(a);
      add(b);
      const entries = Object.entries(out).sort((x, y) => y[1] - x[1]).slice(0, 300);
      return Object.fromEntries(entries);
    };

    const mergeTsMap = (a, b) => {
      const out = Object.assign({}, a || {});
      Object.entries(b || {}).forEach(([k, v]) => {
        const ts = toMs(v);
        if (!k) return;
        if (!out[k] || ts >= toMs(out[k])) out[k] = v;
      });
      return out;
    };

    const deletedExams = mergeTombstones(s.deletedExams, c.deletedExams);
    const deletedEssays = mergeTombstones(s.deletedEssays, c.deletedEssays);
    const historyClearedAt = Math.max(clampTs(s.historyClearedAt), clampTs(c.historyClearedAt));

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
      examMap.set(key, Object.assign({}, prev, h, {
        restoredAt: mergedRestored || undefined,
        essayRubric: mergedRubric || undefined
      }));
    };
    (Array.isArray(s.fullExams) ? s.fullExams : []).forEach(upsertExam);
    (Array.isArray(c.fullExams) ? c.fullExams : []).forEach(upsertExam);
    const fullExams = Array.from(examMap.values())
      .filter((h) => {
        const key = `${h.completedAt}|${h.examCode}`;
        const effTs = Math.max(toMs(h.completedAt), clampTs(h.restoredAt));
        if (historyClearedAt > 0 && effTs <= historyClearedAt) return false;
        const delTs = deletedExams[key] || 0;
        if (delTs > 0 && delTs >= effTs) return false;
        return true;
      })
      .sort((a, b) => toMs(b.completedAt) - toMs(a.completedAt))
      .slice(0, 150);

    const essayMap = new Map();
    const upsertEssay = (e) => {
      if (!e || typeof e.essayIdx !== 'number') return;
      const prev = essayMap.get(e.essayIdx);
      const prevTs = prev ? Math.max(toMs(prev.updatedAt), clampTs(prev.restoredAt)) : 0;
      const nextTs = Math.max(toMs(e.updatedAt), clampTs(e.restoredAt));
      if (!prev || nextTs >= prevTs) essayMap.set(e.essayIdx, e);
    };
    (Array.isArray(s.savedEssays) ? s.savedEssays : []).forEach(upsertEssay);
    (Array.isArray(c.savedEssays) ? c.savedEssays : []).forEach(upsertEssay);
    const savedEssays = Array.from(essayMap.values()).filter((e) => {
      const key = String(e.essayIdx);
      const effTs = Math.max(toMs(e.updatedAt), clampTs(e.restoredAt));
      if (historyClearedAt > 0 && effTs <= historyClearedAt) return false;
      const delTs = deletedEssays[key] || 0;
      if (delTs > 0 && delTs >= effTs) return false;
      return true;
    });

    // Topic progress + reset tombstones so resetting a topic stays reset on all devices
    const topicResetAt = mergeTombstones(s.topicResetAt, c.topicResetAt);
    const topicProgress = Object.assign({}, s.topicProgress || {});
    Object.entries(c.topicProgress || {}).forEach(([tid, val]) => {
      if (!val || typeof val !== 'object') return;
      const prev = topicProgress[tid];
      if (!prev || toMs(val.updatedAt) >= toMs(prev.updatedAt)) topicProgress[tid] = val;
    });
    Object.keys(topicProgress).forEach((tid) => {
      const rTs = topicResetAt[tid] || 0;
      const pTs = toMs(topicProgress[tid] && topicProgress[tid].updatedAt);
      if (rTs > 0 && rTs >= pTs) delete topicProgress[tid];
    });

    let activeDraft = null;
    if (c.clearDraft && (!s.activeDraft || (c.draftClearedAt || 0) >= (s.activeDraft.savedAt || 0))) {
      activeDraft = null;
    } else if (s.clearDraft && (!c.activeDraft || (s.draftClearedAt || 0) >= (c.activeDraft.savedAt || 0))) {
      activeDraft = null;
    } else {
      const sSaved = (s.activeDraft && Number(s.activeDraft.savedAt)) || 0;
      const cSaved = (c.activeDraft && Number(c.activeDraft.savedAt)) || 0;
      activeDraft = cSaved >= sSaved ? (c.activeDraft || s.activeDraft || null) : s.activeDraft;
    }

    const flashcardProgress = Object.assign({}, s.flashcardProgress || {});
    Object.entries(c.flashcardProgress || {}).forEach(([k, cVal]) => {
      const sVal = flashcardProgress[k];
      if (!sVal) {
        flashcardProgress[k] = cVal;
        return;
      }
      const sTs = (sVal && typeof sVal === 'object' && Number(sVal.updatedAt)) || 0;
      const cTs = (cVal && typeof cVal === 'object' && Number(cVal.updatedAt)) || 0;
      if (cTs || sTs) flashcardProgress[k] = cTs >= sTs ? cVal : sVal;
      else flashcardProgress[k] = cVal;
    });

    const resolvedMistakes = mergeTsMap(s.resolvedMistakes, c.resolvedMistakes);
    const starredFlashcards = mergeTsMap(s.starredFlashcards, c.starredFlashcards);
    const cheatsheetMastered = mergeTsMap(s.cheatsheetMastered, c.cheatsheetMastered);

    // Exam scratchpad (supports both plain string legacy and { text, updatedAt })
    const sPad = s.examScratchpad && typeof s.examScratchpad === 'object' ? s.examScratchpad : {};
    const cPad = c.examScratchpad && typeof c.examScratchpad === 'object' ? c.examScratchpad : {};
    const sPadMeta = s.examScratchpadMeta && typeof s.examScratchpadMeta === 'object' ? s.examScratchpadMeta : {};
    const cPadMeta = c.examScratchpadMeta && typeof c.examScratchpadMeta === 'object' ? c.examScratchpadMeta : {};
    const examScratchpad = {};
    const examScratchpadMeta = {};
    const padKeys = new Set([].concat(Object.keys(sPad), Object.keys(cPad)));
    padKeys.forEach((k) => {
      const hasS = Object.prototype.hasOwnProperty.call(sPad, k);
      const hasC = Object.prototype.hasOwnProperty.call(cPad, k);
      const sTs = toMs(sPadMeta[k]);
      const cTs = toMs(cPadMeta[k]);
      if (hasC && (!hasS || cTs >= sTs)) {
        const val = String(cPad[k] || '');
        if (val) examScratchpad[k] = val;
        if (cTs) examScratchpadMeta[k] = cTs;
      } else if (hasS) {
        const val = String(sPad[k] || '');
        if (val) examScratchpad[k] = val;
        if (sTs) examScratchpadMeta[k] = sTs;
      }
    });

    const dailyActivity = Object.assign({}, s.dailyActivity || {});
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

    const essaySnapshots = Object.assign({}, s.essaySnapshots || {});
    Object.entries(c.essaySnapshots || {}).forEach(([ek, cList]) => {
      const byTs = new Map();
      (Array.isArray(essaySnapshots[ek]) ? essaySnapshots[ek] : []).forEach((sn) => { if (sn && sn.ts) byTs.set(sn.ts, sn); });
      (Array.isArray(cList) ? cList : []).forEach((sn) => { if (sn && sn.ts) byTs.set(sn.ts, sn); });
      essaySnapshots[ek] = Array.from(byTs.values()).sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0)).slice(0, 8);
    });

    const sGoal = s.studyGoals && typeof s.studyGoals === 'object' ? s.studyGoals : null;
    const cGoal = c.studyGoals && typeof c.studyGoals === 'object' ? c.studyGoals : null;
    let studyGoals = sGoal || cGoal || null;
    if (sGoal && cGoal) {
      studyGoals = (Number(cGoal.updatedAt) || 0) >= (Number(sGoal.updatedAt) || 0)
        ? Object.assign({}, sGoal, cGoal)
        : Object.assign({}, cGoal, sGoal);
    }

    const sSeen = s.seenBank && typeof s.seenBank === 'object' ? s.seenBank : {};
    const cSeen = c.seenBank && typeof c.seenBank === 'object' ? c.seenBank : {};
    const seenBank = {
      mcqHashes: Array.from(new Set([].concat(sSeen.mcqHashes || [], cSeen.mcqHashes || []))).slice(-5500),
      essayIds: Array.from(new Set([].concat(sSeen.essayIds || [], cSeen.essayIds || []))).slice(-850)
    };

    const sPrefs = s.prefs && typeof s.prefs === 'object' ? s.prefs : {};
    const cPrefs = c.prefs && typeof c.prefs === 'object' ? c.prefs : {};
    const prefs = (Number(cPrefs.updatedAt) || 0) >= (Number(sPrefs.updatedAt) || 0)
      ? Object.assign({}, sPrefs, cPrefs)
      : Object.assign({}, cPrefs, sPrefs);

    // Candidate profile: newest updatedAt wins
    const sCand = s.candidate && s.candidate.name ? s.candidate : null;
    const cCand = c.candidate && c.candidate.name ? c.candidate : null;
    let candidate = cCand || sCand || null;
    if (sCand && cCand) {
      candidate = toMs(cCand.updatedAt) >= toMs(sCand.updatedAt) ? cCand : sCand;
    }

    return {
      schemaVersion: 3,
      syncEngine: 'google-drive-appdata',
      updatedAt: now,
      draftClearedAt: Math.max(Number(s.draftClearedAt) || 0, Number(c.draftClearedAt) || 0),
      historyClearedAt,
      deletedExams,
      deletedEssays,
      topicResetAt,
      candidate,
      fullExams,
      savedEssays,
      topicProgress,
      activeDraft,
      clearDraft: !activeDraft,
      flashcardProgress,
      resolvedMistakes,
      starredFlashcards,
      cheatsheetMastered,
      examScratchpad,
      examScratchpadMeta,
      dailyActivity,
      studyGoals,
      essaySnapshots,
      seenBank,
      prefs
    };
  }

  function collectLocalSnapshot() {
    const extraData = {};
    if (B() && typeof B().emitCA4Event === 'function') {
      B().emitCA4Event('ca4:collect-export', { extraData });
    }
    const activeDraft = B() && typeof B().getActiveDraft === 'function' ? B().getActiveDraft() : readLS('ca4_active_draft_v1', null);
    return {
      schemaVersion: 3,
      syncEngine: 'google-drive-appdata',
      updatedAt: Date.now(),
      candidate: (B() && B().state && B().state.candidate) || null,
      fullExams: B() ? B().getHistory() : [],
      savedEssays: B() ? B().getSavedEssaysList() : [],
      deletedExams: B() && typeof B().getDeletedExamsMap === 'function' ? B().getDeletedExamsMap() : {},
      deletedEssays: B() && typeof B().getDeletedEssaysMap === 'function' ? B().getDeletedEssaysMap() : {},
      historyClearedAt: B() && typeof B().getHistoryClearedAt === 'function' ? B().getHistoryClearedAt() : 0,
      topicResetAt: readLS(STORAGE_TOPIC_RESET_KEY, {}),
      topicProgress: B() ? B().getTopicProgressMap() : {},
      activeDraft: activeDraft || null,
      clearDraft: !activeDraft,
      draftClearedAt: Number(localStorage.getItem(STORAGE_DRAFT_CLEARED_KEY)) || 0,
      flashcardProgress: extraData.flashcardProgress || {},
      resolvedMistakes: extraData.resolvedMistakes || {},
      starredFlashcards: extraData.starredFlashcards || {},
      cheatsheetMastered: extraData.cheatsheetMastered || {},
      examScratchpad: extraData.examScratchpad || {},
      examScratchpadMeta: extraData.examScratchpadMeta || {},
      dailyActivity: extraData.dailyActivity || {},
      studyGoals: extraData.studyGoals || null,
      essaySnapshots: extraData.essaySnapshots || {},
      seenBank: readLS(STORAGE_SEEN_BANK_KEY, { mcqHashes: [], essayIds: [] }),
      prefs: {
        theme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light',
        fontSizePx: (B() && B().state && B().state.fontSizePx) || 15,
        strictMode: B() && B().state ? Boolean(B().state.strictMode) : true,
        autoAdvance: B() && B().state ? Boolean(B().state.autoAdvance) : false,
        soundEnabled: extraData.soundEnabled !== undefined ? Boolean(extraData.soundEnabled) : true,
        ttsRate: typeof extraData.ttsRate === 'number' ? extraData.ttsRate : 1,
        updatedAt: Number(localStorage.getItem(STORAGE_PREFS_TS_KEY)) || 0
      }
    };
  }

  function applyMergedSnapshot(merged) {
    if (!merged || typeof merged !== 'object' || !B()) return;

    if (typeof B().setHistoryClearedAt === 'function') {
      B().setHistoryClearedAt(Number(merged.historyClearedAt) || 0);
    }
    if (typeof B().persistDeletedExamsMap === 'function') {
      B().persistDeletedExamsMap(merged.deletedExams || {});
    }
    if (typeof B().persistDeletedEssaysMap === 'function') {
      B().persistDeletedEssaysMap(merged.deletedEssays || {});
    }
    if (merged.topicResetAt && typeof merged.topicResetAt === 'object') {
      writeLS(STORAGE_TOPIC_RESET_KEY, merged.topicResetAt);
    }
    if (merged.candidate && merged.candidate.name) {
      B().state.candidate = Object.assign({}, B().state.candidate, merged.candidate);
      try {
        localStorage.setItem('ca4_candidate_profile_v1', JSON.stringify(B().state.candidate));
      } catch {}
    }
    if (Array.isArray(merged.fullExams)) {
      B().persistHistory(merged.fullExams);
    }
    if (Array.isArray(merged.savedEssays)) {
      const map = {};
      merged.savedEssays.forEach((e) => {
        if (e && typeof e.essayIdx === 'number') map[String(e.essayIdx)] = e;
      });
      if (Object.keys(map).length) writeLS('ca4_saved_essays_v1', map);
      else {
        try { localStorage.removeItem('ca4_saved_essays_v1'); } catch {}
      }
    }
    if (merged.topicProgress && typeof merged.topicProgress === 'object') {
      writeLS('ca4_topic_progress_v1', merged.topicProgress);
    }
    if (merged.activeDraft) {
      writeLS('ca4_active_draft_v1', merged.activeDraft);
    } else if (merged.clearDraft) {
      const curDraft = readLS('ca4_active_draft_v1', null);
      if (curDraft && (Number(merged.draftClearedAt) || 0) >= (Number(curDraft.savedAt) || 0)) {
        try { localStorage.removeItem('ca4_active_draft_v1'); } catch {}
      }
    }
    if (merged.seenBank && typeof merged.seenBank === 'object') {
      writeLS(STORAGE_SEEN_BANK_KEY, {
        mcqHashes: Array.isArray(merged.seenBank.mcqHashes) ? merged.seenBank.mcqHashes.slice(-5500) : [],
        essayIds: Array.isArray(merged.seenBank.essayIds) ? merged.seenBank.essayIds.slice(-850) : []
      });
    }

    const prefsObj = merged.prefs && typeof merged.prefs === 'object' ? merged.prefs : {};
    const localPrefsTs = Number(localStorage.getItem(STORAGE_PREFS_TS_KEY)) || 0;
    const remotePrefsTs = Number(prefsObj.updatedAt) || 0;
    const applyPrefs = remotePrefsTs >= localPrefsTs;

    B().emitCA4Event('ca4:restore-import', {
      extraData: {
        flashcardProgress: merged.flashcardProgress,
        resolvedMistakes: merged.resolvedMistakes,
        starredFlashcards: merged.starredFlashcards,
        cheatsheetMastered: merged.cheatsheetMastered,
        examScratchpad: merged.examScratchpad,
        examScratchpadMeta: merged.examScratchpadMeta,
        dailyActivity: merged.dailyActivity,
        studyGoals: merged.studyGoals,
        essaySnapshots: merged.essaySnapshots,
        soundEnabled: applyPrefs ? prefsObj.soundEnabled : undefined,
        ttsRate: applyPrefs ? prefsObj.ttsRate : undefined
      }
    });

    if (applyPrefs && remotePrefsTs > 0) {
      localStorage.setItem(STORAGE_PREFS_TS_KEY, String(remotePrefsTs));
      if (typeof prefsObj.fontSizePx === 'number' && prefsObj.fontSizePx >= 12 && prefsObj.fontSizePx <= 22) {
        B().state.fontSizePx = prefsObj.fontSizePx;
        if (typeof B().applyExamFontSize === 'function') B().applyExamFontSize();
      }
      if (typeof prefsObj.strictMode === 'boolean') {
        B().state.strictMode = prefsObj.strictMode;
        const tgl = $('strict-mode-toggle');
        if (tgl) tgl.checked = prefsObj.strictMode;
      }
      if (typeof prefsObj.autoAdvance === 'boolean') {
        B().state.autoAdvance = prefsObj.autoAdvance;
        const aa = $('mcq-auto-advance');
        if (aa) aa.checked = prefsObj.autoAdvance;
      }
      if (prefsObj.theme === 'dark' || prefsObj.theme === 'light') {
        B().emitCA4Event('ca4:apply-prefs', { theme: prefsObj.theme, soundEnabled: prefsObj.soundEnabled, ttsRate: prefsObj.ttsRate });
      }
    }

    if (typeof B().invalidateCaches === 'function') B().invalidateCaches();
    if (typeof B().updateHistoryCountBadge === 'function') B().updateHistoryCountBadge();
    B().emitCA4Event('ca4:data-synced', { viewName: B().state.currentView, source: 'google-drive' });
  }

  // ==================== GOOGLE DRIVE APPDATA REST API ====================
  async function parseDriveApiError(res, label) {
    let reason = '';
    let detailMsg = '';
    try {
      const body = await res.json();
      const errObj = body && body.error;
      if (errObj) {
        detailMsg = String(errObj.message || '');
        const firstErr = Array.isArray(errObj.errors) && errObj.errors[0];
        reason = String((firstErr && firstErr.reason) || errObj.status || '');
      }
    } catch {
      // Ignore non-JSON error body
    }
    const rLow = reason.toLowerCase();
    const mLow = detailMsg.toLowerCase();
    const isScopeIssue =
      rLow === 'insufficientpermissions' ||
      rLow === 'permission_denied' && mLow.includes('insufficient') ||
      mLow.includes('insufficient authentication scopes') ||
      mLow.includes('access_token_scope_insufficient');
    const isApiDisabled =
      rLow === 'accessnotconfigured' ||
      mLow.includes('has not been used in project') ||
      mLow.includes('api has not been enabled');

    if (res.status === 403 && isScopeIssue) {
      return Object.assign(
        new Error('Chưa cấp quyền Google Drive (appDataFolder). Bấm "Kết nối lại & Đồng bộ" và tích chọn ô quyền Google Drive.'),
        { status: 403, reason: 'insufficientPermissions', needsConsent: true }
      );
    }
    if (res.status === 403 && isApiDisabled) {
      return Object.assign(
        new Error('Google Drive API chưa bật hoặc đang cập nhật trên dự án ca4-vb2-sync (chờ 1–2 phút rồi thử lại).'),
        { status: 403, reason: 'accessNotConfigured' }
      );
    }
    const extra = [reason, detailMsg].filter(Boolean).join(': ');
    return Object.assign(
      new Error(`${label} lỗi HTTP ${res.status}${extra ? ` (${extra.slice(0, 140)})` : ''}`),
      { status: res.status, reason }
    );
  }

  async function findSyncFileMeta(token) {
    if (gState.fileId) {
      // Lightweight metadata-only probe (~100 bytes!)
      const res = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(gState.fileId)}?fields=id,modifiedTime,trashed`,
        { headers: { Authorization: 'Bearer ' + token } }
      );
      if (res.status === 401) throw Object.assign(new Error('TOKEN_EXPIRED'), { status: 401 });
      if (res.status === 404) {
        gState.fileId = null;
        gState.remoteModifiedTime = '';
        try {
          localStorage.removeItem(STORAGE_FILE_ID_KEY);
          localStorage.removeItem(STORAGE_MOD_TIME_KEY);
        } catch {}
      } else if (!res.ok) {
        throw await parseDriveApiError(res, 'Drive check');
      } else {
        const meta = await res.json();
        if (meta && !meta.trashed) return meta;
        gState.fileId = null;
      }
    }

    const url =
      'https://www.googleapis.com/drive/v3/files?spaces=appDataFolder' +
      `&q=${encodeURIComponent(`name = '${SYNC_FILE_NAME}' and trashed = false`)}` +
      '&fields=files(id,name,modifiedTime)&pageSize=5';
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (res.status === 401) throw Object.assign(new Error('TOKEN_EXPIRED'), { status: 401 });
    if (!res.ok) throw await parseDriveApiError(res, 'Drive list');
    const j = await res.json();
    const first = Array.isArray(j.files) && j.files[0];
    if (first && first.id) {
      gState.fileId = first.id;
      try { localStorage.setItem(STORAGE_FILE_ID_KEY, first.id); } catch {}
      return first;
    }
    return null;
  }

  async function downloadSyncFile(token, fileId) {
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
      headers: { Authorization: 'Bearer ' + token }
    });
    if (res.status === 401) throw Object.assign(new Error('TOKEN_EXPIRED'), { status: 401 });
    if (res.status === 404) {
      gState.fileId = null;
      try { localStorage.removeItem(STORAGE_FILE_ID_KEY); } catch {}
      return null;
    }
    if (!res.ok) throw await parseDriveApiError(res, 'Drive read');
    return await res.json().catch(() => null);
  }

  async function uploadSyncFile(token, fileId, dataObj, keepalive) {
    const jsonText = JSON.stringify(dataObj);
    const bytes = new Blob([jsonText]).size;
    const canKeepalive = Boolean(keepalive && bytes < 60000);
    if (fileId) {
      const res = await fetch(
        `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,modifiedTime`,
        {
          method: 'PATCH',
          keepalive: canKeepalive,
          headers: {
            Authorization: 'Bearer ' + token,
            'Content-Type': 'application/json; charset=UTF-8'
          },
          body: jsonText
        }
      );
      if (res.status === 401) throw Object.assign(new Error('TOKEN_EXPIRED'), { status: 401 });
      if (res.status === 404) {
        gState.fileId = null;
        try { localStorage.removeItem(STORAGE_FILE_ID_KEY); } catch {}
        return uploadSyncFile(token, null, dataObj, false);
      }
      if (!res.ok) throw await parseDriveApiError(res, 'Drive update');
      const out = await res.json();
      out._bytes = bytes;
      return out;
    }

    const boundary = 'ca4_gdrive_' + Math.random().toString(36).slice(2);
    const meta = {
      name: SYNC_FILE_NAME,
      parents: ['appDataFolder'],
      mimeType: 'application/json'
    };
    const multipartBody =
      `--${boundary}\r\n` +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(meta) +
      `\r\n--${boundary}\r\n` +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      jsonText +
      `\r\n--${boundary}--`;
    const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body: multipartBody
    });
    if (res.status === 401) throw Object.assign(new Error('TOKEN_EXPIRED'), { status: 401 });
    if (!res.ok) throw await parseDriveApiError(res, 'Drive create');
    const created = await res.json();
    if (created && created.id) {
      gState.fileId = created.id;
      try { localStorage.setItem(STORAGE_FILE_ID_KEY, created.id); } catch {}
    }
    created._bytes = bytes;
    return created;
  }

  function recordSyncSuccess(modifiedTime, bytes) {
    setDirty(false);
    retryCount = 0;
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    gState.status = 'synced';
    gState.lastError = '';
    gState.lastSyncAt = Date.now();
    try { localStorage.setItem(STORAGE_LAST_SYNC_KEY, String(gState.lastSyncAt)); } catch {}
    if (modifiedTime) {
      gState.remoteModifiedTime = String(modifiedTime);
      try { localStorage.setItem(STORAGE_MOD_TIME_KEY, gState.remoteModifiedTime); } catch {}
    }
    if (typeof bytes === 'number' && bytes > 0) {
      gState.lastPayloadBytes = bytes;
      try { localStorage.setItem(STORAGE_LAST_SIZE_KEY, String(bytes)); } catch {}
    }
  }

  function scheduleRetry() {
    if (retryTimer || !isConnected() || navigator.onLine === false) return;
    if (retryCount >= 3) return;
    retryCount++;
    const delayMs = retryCount * 12000;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (isConnected() && isTokenValid() && gState.dirty) {
        syncNow({ silent: true, interactive: false });
      }
    }, delayMs);
  }

  // ==================== PUBLIC SYNC WORKFLOWS ====================
  async function syncNow(opts) {
    const options = opts && typeof opts === 'object' ? opts : {};
    const silent = Boolean(options.silent);
    const forceFull = Boolean(options.forceFull);
    const keepalive = Boolean(options.keepalive);

    if (navigator.onLine === false) {
      gState.status = 'offline';
      notifyUi();
      if (!silent && B()) B().showToast('Đang mất mạng — sẽ tự đồng bộ Google ngay khi có mạng lại.');
      return false;
    }
    if (gState.inFlight) {
      gState.queued = true;
      if (forceFull) gState.queuedFast = true;
      return false;
    }
    if (!isTokenValid()) {
      const refreshed = gState.needsConsent ? false : await trySilentTokenRefresh();
      if (!refreshed) {
        if (options.interactive) {
          try {
            await requestAccessToken(gState.needsConsent ? 'consent' : '');
          } catch (err) {
            gState.status = 'needs_reconnect';
            gState.lastError = err.message || '';
            notifyUi();
            if (!silent && B()) B().showToast('Không thể làm mới phiên Google: ' + (err.message || ''));
            return false;
          }
        } else {
          gState.status = 'needs_reconnect';
          notifyUi();
          return false;
        }
      }
    }

    gState.inFlight = true;
    gState.status = 'syncing';
    gState.lastError = '';
    notifyUi();

    try {
      const token = gState.accessToken;
      const meta = await findSyncFileMeta(token);

      // Fast path: remote unchanged & local clean -> skip full download & upload (~100 bytes total!)
      if (!forceFull && !gState.dirty && meta && meta.modifiedTime && meta.modifiedTime === gState.remoteModifiedTime) {
        recordSyncSuccess(meta.modifiedTime);
        notifyUi();
        return true;
      }

      const remoteData = meta && meta.id ? await downloadSyncFile(token, meta.id) : null;
      const localData = collectLocalSnapshot();
      const merged = mergeSnapshots(remoteData, localData);
      applyMergedSnapshot(merged);

      // Only upload if local was dirty, remote file didn't exist yet, or remote schema was older
      const shouldUpload = gState.dirty || !meta || !remoteData || Number(remoteData.schemaVersion) < 3 || forceFull;
      if (shouldUpload) {
        const uploaded = await uploadSyncFile(token, gState.fileId, merged, keepalive);
        recordSyncSuccess(uploaded && uploaded.modifiedTime, uploaded && uploaded._bytes);
      } else {
        const estBytes = new Blob([JSON.stringify(merged)]).size;
        recordSyncSuccess(meta && meta.modifiedTime, estBytes);
      }

      notifyUi();
      if (!silent && B()) {
        B().showToast(`✓ Đã đồng bộ Google Drive (${merged.fullExams.length} lượt thi • ${merged.savedEssays.length} bài TL • ${Object.keys(merged.flashcardProgress || {}).length} thẻ).`);
      }
      return true;
    } catch (err) {
      if (err && err.needsConsent) {
        saveSessionToken(null, 0);
        gState.needsConsent = true;
        gState.status = 'needs_reconnect';
        gState.lastError = err.message;
      } else if (err && err.status === 401) {
        saveSessionToken(null, 0);
        gState.status = 'needs_reconnect';
        gState.lastError = 'Phiên Google hết hạn';
      } else {
        gState.status = navigator.onLine === false ? 'offline' : 'error';
        gState.lastError = (err && err.message) || 'Lỗi đồng bộ Google Drive';
        scheduleRetry();
      }
      notifyUi();
      if (!silent && B()) B().showToast('Đồng bộ Google lỗi: ' + gState.lastError);
      return false;
    } finally {
      gState.inFlight = false;
      if (gState.queued && isTokenValid()) {
        const fast = gState.queuedFast;
        gState.queued = false;
        gState.queuedFast = false;
        schedulePush(fast ? 'flashcard' : 'general');
      }
    }
  }

  function connect() {
    if (!getClientId()) {
      openModal();
      return Promise.resolve(false);
    }
    gState.status = 'syncing';
    notifyUi();
    return requestAccessToken('select_account consent')
      .then(async (token) => {
        const profile = await fetchGoogleProfile(token);
        gState.profile = profile;
        writeLS(STORAGE_PROFILE_KEY, profile);
        notifyUi();
        await syncNow({ silent: false, interactive: false, forceFull: true });
        return true;
      })
      .catch((err) => {
        gState.status = isConnected() ? 'needs_reconnect' : 'idle';
        gState.lastError = (err && err.message) || '';
        notifyUi();
        if (err && err.message === 'MISSING_CLIENT_ID') {
          openModal();
        } else if (B()) {
          B().showToast('Đăng nhập Google chưa hoàn tất: ' + (err.message || ''));
        }
        return false;
      });
  }

  function disconnect() {
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    try {
      if (gState.accessToken && window.google && window.google.accounts && window.google.accounts.oauth2) {
        window.google.accounts.oauth2.revoke(gState.accessToken, () => {});
      }
    } catch {}
    saveSessionToken(null, 0);
    gState.profile = null;
    gState.fileId = null;
    gState.remoteModifiedTime = '';
    gState.lastPayloadBytes = 0;
    gState.status = 'idle';
    gState.needsConsent = false;
    gState.lastError = '';
    gState.silentRefreshTried = false;
    setDirty(false);
    try {
      [
        STORAGE_PROFILE_KEY,
        STORAGE_FILE_ID_KEY,
        STORAGE_MOD_TIME_KEY,
        STORAGE_LAST_SYNC_KEY,
        STORAGE_LAST_SIZE_KEY
      ].forEach((k) => localStorage.removeItem(k));
    } catch {}
    notifyUi();
    if (B()) B().showToast('Đã ngắt kết nối Google Drive (dữ liệu trên máy vẫn được giữ nguyên).');
  }

  function schedulePush(source) {
    if (!isConnected()) return;
    setDirty(true);
    notifyUi();
    if (!isTokenValid()) return;
    const isFast = FAST_SOURCES.has(source);
    const delay = isFast ? PUSH_FAST_MS : PUSH_DEBOUNCE_MS;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushTimer = null;
      syncNow({ silent: true, interactive: false });
    }, delay);
  }

  function flushSyncNow(keepalive) {
    if (!isConnected() || !isTokenValid() || !gState.dirty) return;
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
    syncNow({ silent: true, interactive: false, keepalive: Boolean(keepalive) });
  }

  // ==================== MODAL UI (SYNC DASHBOARD) ====================
  function buildSyncSummaryGridHtml() {
    const snap = collectLocalSnapshot();
    const fcCount = Object.keys(snap.flashcardProgress || {}).length;
    const csCount = Object.keys(snap.cheatsheetMastered || {}).length;
    const seenMcq = (snap.seenBank && Array.isArray(snap.seenBank.mcqHashes) && snap.seenBank.mcqHashes.length) || 0;
    const sizeKb = gState.lastPayloadBytes ? (gState.lastPayloadBytes / 1024).toFixed(1) + ' KB' : 'Tự tính';
    return `
      <div class="gdrive-stats-grid">
        <div class="gdrive-stat-tile"><span>Lượt thi</span><strong>${snap.fullExams.length}</strong></div>
        <div class="gdrive-stat-tile"><span>Bài Tự luận</span><strong>${snap.savedEssays.length}</strong></div>
        <div class="gdrive-stat-tile"><span>Flashcard</span><strong>${fcCount}</strong></div>
        <div class="gdrive-stat-tile"><span>Mẹo nhớ</span><strong>${csCount}</strong></div>
        <div class="gdrive-stat-tile"><span>Câu đã gặp</span><strong>${seenMcq}</strong></div>
        <div class="gdrive-stat-tile"><span>Gói Drive</span><strong>${sizeKb}</strong></div>
      </div>
    `;
  }

  function openModal() {
    if (!B()) return;
    if (getClientId() && navigator.onLine !== false) {
      ensureGisLoaded().catch(() => {});
    }
    const esc = B().escapeHtml;
    const cid = getClientId();
    const serverCid = Boolean(
      (window.CA4_BOOTSTRAP_CONFIG && window.CA4_BOOTSTRAP_CONFIG.googleClientId) || cid === DEFAULT_GOOGLE_CLIENT_ID
    );

    if (isConnected()) {
      const lastStr = gState.lastSyncAt ? new Date(gState.lastSyncAt).toLocaleString('vi-VN') : 'Chưa đồng bộ';
      const tokenNote = isTokenValid()
        ? '<span class="badge badge-emerald">Đang tự động đồng bộ</span>'
        : '<span class="badge badge-gold">Cần làm mới quyền Google (1 chạm)</span>';
      const dirtyNote = gState.dirty ? '<span class="badge badge-crimson">Có thay đổi chưa đẩy</span>' : '';
      const errBanner = gState.lastError
        ? `<div class="info-notice-box" style="margin:0;font-size:12.8px;border-left-color:var(--crimson-600);color:var(--ui-crimson-ink);"><strong>⚠ Lưu ý đồng bộ:</strong> ${esc(gState.lastError)}</div>`
        : '';
      const body = `
        <div style="display:grid;gap:14px;">
          <div class="gdrive-profile-card">
            <div class="gdrive-avatar">${esc((gState.profile.name || 'G').slice(0, 1).toUpperCase())}</div>
            <div style="min-width:0;flex:1;">
              <strong style="display:block;font-size:15px;">${esc(gState.profile.name)}</strong>
              <div style="font-size:13px;color:var(--ui-text-secondary);word-break:break-all;">${esc(gState.profile.email)}</div>
              <div style="margin-top:6px;display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                ${tokenNote}
                ${dirtyNote}
                <span style="font-size:12px;color:var(--ui-text-muted);">Gần nhất: ${esc(lastStr)}</span>
              </div>
            </div>
          </div>
          ${errBanner}
          ${buildSyncSummaryGridHtml()}
          <div class="info-notice-box" style="margin:0;font-size:12.8px;">
            <strong>⚡ Đồng bộ toàn bộ &amp; Siêu nhẹ:</strong> Tự động gộp lịch sử thi (kèm mã phiên ngẫu nhiên), bài Tự luận, tiến độ 3 dạng thức, Flashcard, <strong>Mẹo nhớ thần tốc</strong>, sổ nháp phòng thi, độ phủ kho đề và cài đặt Sáng/Tối/Âm thanh/Tốc độ đọc — lưu đúng 1 file ẩn <code>${SYNC_FILE_NAME}</code> trên Google Drive riêng của bạn.
          </div>
          ${
            !serverCid
              ? `<details class="gdrive-setup-details">
                  <summary>⚙ Thay đổi Google OAuth Client ID cá nhân</summary>
                  <div class="form-field" style="margin-top:10px;">
                    <input type="text" id="gdrive-cid-input" value="${esc(cid)}" placeholder="123456789-xxx.apps.googleusercontent.com" />
                    <button type="button" class="btn btn-outline btn-sm" id="btn-gdrive-save-cid" style="margin-top:6px;">Lưu Client ID</button>
                  </div>
                </details>`
              : ''
          }
        </div>
      `;
      B().showModal('Đồng bộ bằng Tài khoản Google', body, [
        { label: 'Ngắt kết nối', className: 'btn btn-outline-danger', onClick: () => disconnect() },
        {
          label: '⬇ Sao lưu JSON',
          className: 'btn btn-outline',
          onClick: () => downloadLocalBackup()
        },
        { label: 'Đóng', className: 'btn btn-outline' },
        {
          label: isTokenValid() ? '🔄 Đồng bộ ngay' : '🔗 Kết nối lại & Đồng bộ',
          className: 'btn btn-primary',
          keepOpen: true,
          onClick: async () => {
            const ok = await syncNow({ silent: false, interactive: true, forceFull: true });
            if (ok) B().hideModal();
          }
        }
      ]);
      bindCidSave();
      return;
    }

    const gsiBtnMarkup =
      typeof window.CA4_GOOGLE_BTN_HTML === 'function'
        ? window.CA4_GOOGLE_BTN_HTML('btn-modal-google-connect', 'Sign in with Google', 'is-full')
        : '<button type="button" id="btn-modal-google-connect" class="btn btn-primary full-width">Sign in with Google</button>';

    const body = `
      <div style="display:grid;gap:14px;">
        <div class="info-notice-box" style="margin:0;font-size:13px;">
          <strong>Đồng bộ tự động bằng Google Drive riêng của bạn:</strong><br />
          • <strong>Đầy đủ 100%:</strong> Lịch sử thi, bài Tự luận, Flashcard, Mẹo nhớ, Sổ nháp, Tiến độ 3 dạng thức, Độ phủ kho đề &amp; Cài đặt.<br />
          • <strong>Siêu nhẹ hệ thống:</strong> 0 tải máy chủ, kiểm tra thay đổi chỉ ~100 byte metadata.<br />
          • <strong>Riêng tư tuyệt đối:</strong> Chỉ dùng 1 file ẩn (<code>${SYNC_FILE_NAME}</code>) trong <em>AppDataFolder</em>.
        </div>
        <div class="badge badge-emerald" style="justify-self:start;">✓ Đã sẵn sàng — bấm nút bên dưới để chọn tài khoản Google</div>
        <div class="gsi-modal-cta-wrap">${gsiBtnMarkup}</div>
        <div id="gdrive-modal-err" class="hidden" style="color:var(--ui-crimson-ink);font-size:13px;font-weight:600;"></div>
      </div>
    `;

    B().showModal('Đồng bộ siêu nhẹ bằng Tài khoản Google', body, [
      { label: 'Đóng', className: 'btn btn-outline' }
    ]);
    const gConnectBtn = $('btn-modal-google-connect');
    if (gConnectBtn) {
      gConnectBtn.addEventListener('click', () => {
        B().hideModal();
        connect();
      });
    }
    bindCidSave();
  }

  function downloadLocalBackup() {
    try {
      const snap = collectLocalSnapshot();
      const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ca4-google-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (B()) B().showToast('Đã tải bản sao lưu dữ liệu (.json).');
    } catch {
      if (B()) B().showToast('Không thể tạo file sao lưu JSON.');
    }
  }

  function bindCidSave() {
    const saveBtn = $('btn-gdrive-save-cid');
    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        const inp = $('gdrive-cid-input');
        const res = saveLocalClientId(inp ? inp.value : '');
        const eBox = $('gdrive-modal-err');
        if (!res.ok) {
          if (eBox) { eBox.textContent = res.error; eBox.classList.remove('hidden'); }
          else if (B()) B().showToast(res.error);
          return;
        }
        if (eBox) eBox.classList.add('hidden');
        notifyUi();
        if (B()) B().showToast(res.value ? 'Đã lưu Google OAuth Client ID.' : 'Đã xóa Client ID cá nhân.');
      });
    }
  }

  // ==================== EVENT LISTENERS ====================
  function bindEvents() {
    document.addEventListener('ca4:draft-saved', () => schedulePush('draft'));
    document.addEventListener('ca4:draft-cleared', () => {
      try { localStorage.setItem(STORAGE_DRAFT_CLEARED_KEY, String(Date.now())); } catch {}
      schedulePush('draft-cleared');
    });
    document.addEventListener('ca4:essay-saved', () => schedulePush('essay'));
    document.addEventListener('ca4:topic-answered', () => schedulePush('topic'));
    document.addEventListener('ca4:study-updated', (e) => {
      const src = e && e.detail && e.detail.source;
      if (PREF_SOURCES.has(src)) {
        try { localStorage.setItem(STORAGE_PREFS_TS_KEY, String(Date.now())); } catch {}
      }
      schedulePush(src || 'study');
    });
    document.addEventListener('ca4:exam-submitted', () => {
      if (!isConnected()) return;
      setDirty(true);
      notifyUi();
      if (isTokenValid()) {
        if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
        syncNow({ silent: true, interactive: false, forceFull: true });
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (!isConnected()) return;
      if (document.visibilityState === 'hidden') {
        flushSyncNow(true);
        return;
      }
      if (!isTokenValid()) {
        trySilentTokenRefresh().then((ok) => {
          if (ok) syncNow({ silent: true, interactive: false });
        });
        return;
      }
      if (gState.dirty || Date.now() - gState.lastSyncAt > AUTO_PULL_THROTTLE_MS) {
        syncNow({ silent: true, interactive: false });
      }
    });

    window.addEventListener('pagehide', () => flushSyncNow(true));

    window.addEventListener('online', () => {
      if (!isConnected()) return;
      if (isTokenValid()) {
        syncNow({ silent: true, interactive: false });
      } else {
        trySilentTokenRefresh().then((ok) => {
          if (ok) syncNow({ silent: true, interactive: false });
        });
      }
    });

    // Periodic ultra-light metadata check (~100 bytes) + proactive token refresh
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = setInterval(async () => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false || !isConnected()) return;
      if (!isTokenValid() || Date.now() > gState.tokenExpiresAt - TOKEN_REFRESH_LEAD_MS) {
        const refreshed = await trySilentTokenRefresh();
        if (!refreshed && !isTokenValid()) {
          gState.status = 'needs_reconnect';
          notifyUi();
          return;
        }
      }
      syncNow({ silent: true, interactive: false });
    }, AUTO_HEARTBEAT_MS);
  }

  function init() {
    loadStoredMeta();
    bindEvents();
    notifyUi();

    if (isConnected() && navigator.onLine !== false) {
      if (isTokenValid()) {
        syncNow({ silent: true, interactive: false });
      } else {
        // One quiet background attempt to keep Google Drive seamlessly synced after page reload
        setTimeout(() => {
          trySilentTokenRefresh().then((ok) => {
            if (ok) syncNow({ silent: true, interactive: false });
          });
        }, 1200);
      }
    }
  }

  window.CA4_GOOGLE_MERGE_SNAPSHOT = mergeSnapshots;
  window.CA4_GOOGLE_SYNC = {
    isConnected,
    isTokenValid,
    getState: getPublicState,
    getClientId,
    saveLocalClientId,
    connect,
    syncNow,
    disconnect,
    openModal,
    mergeSnapshots
  };

  if (window.CA4_BRIDGE) init();
  else document.addEventListener('ca4:ready', init, { once: true });
})();
