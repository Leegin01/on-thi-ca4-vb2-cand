(function () {
  'use strict';

  const DEFAULT_GOOGLE_CLIENT_ID = '372143247418-8bt1ave5orm4vecldgsu6k25pup05sak.apps.googleusercontent.com';
  const STORAGE_CLIENT_ID_KEY = 'ca4_google_client_id_v1';
  const STORAGE_PROFILE_KEY = 'ca4_google_profile_v1';
  const STORAGE_FILE_ID_KEY = 'ca4_gdrive_file_id_v1';
  const STORAGE_LAST_SYNC_KEY = 'ca4_gdrive_last_sync_v1';
  const STORAGE_DIRTY_KEY = 'ca4_gdrive_dirty_v1';
  const STORAGE_DRAFT_CLEARED_KEY = 'ca4_draft_cleared_at_v1';
  const STORAGE_PREFS_TS_KEY = 'ca4_prefs_updated_at_v1';
  const STORAGE_SEEN_BANK_KEY = 'ca4_seen_bank_v1';
  const SYNC_FILE_NAME = 'ca4-vb2-sync.json';
  const SCOPES = 'openid email profile https://www.googleapis.com/auth/drive.appdata';
  const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
  const AUTO_PULL_THROTTLE_MS = 5 * 60 * 1000; // 5 phút — siêu nhẹ hệ thống
  const PUSH_DEBOUNCE_MS = 8 * 1000; // 8 giây gom nhiều thay đổi thành 1 request

  const gState = {
    accessToken: null,
    tokenExpiresAt: 0,
    profile: null,
    fileId: null,
    status: 'idle', // 'idle' | 'syncing' | 'synced' | 'offline' | 'needs_reconnect' | 'error'
    lastSyncAt: 0,
    lastError: '',
    dirty: false,
    inFlight: false,
    queued: false,
    gisLoaded: false,
    gisLoading: null,
    tokenClient: null,
    tokenClientForId: ''
  };

  let pushTimer = null;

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
    gState.lastSyncAt = Number(localStorage.getItem(STORAGE_LAST_SYNC_KEY)) || 0;
    gState.dirty = localStorage.getItem(STORAGE_DIRTY_KEY) === '1';
    if (isConnected() && !isTokenValid()) {
      gState.status = 'needs_reconnect';
    }
  }

  function notifyUi() {
    document.dispatchEvent(new CustomEvent('ca4:google-sync-changed', { detail: getPublicState() }));
  }

  function getPublicState() {
    return {
      connected: isConnected(),
      hasValidToken: isTokenValid(),
      profile: gState.profile,
      status: gState.status,
      lastSyncAt: gState.lastSyncAt,
      lastError: gState.lastError,
      dirty: gState.dirty,
      hasClientId: Boolean(getClientId())
    };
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
        gState.accessToken = resp.access_token;
        const expiresIn = Number(resp.expires_in) || 3500;
        gState.tokenExpiresAt = Date.now() + expiresIn * 1000;
        resolve(resp.access_token);
      };
      if (!gState.tokenClient || gState.tokenClientForId !== clientId) {
        gState.tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: SCOPES,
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
      gState.tokenClient.requestAccessToken({ prompt: promptMode !== undefined ? promptMode : '' });
    } catch (err) {
      reject(err);
    }
  }

  function requestAccessToken(promptMode) {
    const clientId = getClientId();
    if (!clientId) {
      return Promise.reject(new Error('MISSING_CLIENT_ID'));
    }
    // Call synchronously inside click gesture whenever SDK is already loaded (prevents Safari/iOS popup block!)
    if (isGisReady()) {
      return new Promise((resolve, reject) => triggerTokenPopup(clientId, promptMode, resolve, reject));
    }
    return ensureGisLoaded().then(
      () => new Promise((resolve, reject) => triggerTokenPopup(clientId, promptMode, resolve, reject))
    );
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

  // ==================== CONFLICT-FREE MERGE ENGINE (CLIENT SIDE) ====================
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

    const topicProgress = Object.assign({}, s.topicProgress || {});
    Object.entries(c.topicProgress || {}).forEach(([tid, val]) => {
      if (!val || typeof val !== 'object') return;
      const prev = topicProgress[tid];
      if (!prev || toMs(val.updatedAt) >= toMs(prev.updatedAt)) topicProgress[tid] = val;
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

    const mergeTsMap = (a, b) => {
      const out = Object.assign({}, a || {});
      Object.entries(b || {}).forEach(([k, v]) => {
        if (!out[k] || Number(v) >= Number(out[k])) out[k] = v;
      });
      return out;
    };
    const resolvedMistakes = mergeTsMap(s.resolvedMistakes, c.resolvedMistakes);
    const starredFlashcards = mergeTsMap(s.starredFlashcards, c.starredFlashcards);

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

    const candidate = c.candidate && c.candidate.name ? c.candidate : s.candidate;

    return {
      schemaVersion: 2,
      syncEngine: 'google-drive-appdata',
      updatedAt: now,
      draftClearedAt: Math.max(Number(s.draftClearedAt) || 0, Number(c.draftClearedAt) || 0),
      historyClearedAt,
      deletedExams,
      deletedEssays,
      candidate: candidate || null,
      fullExams,
      savedEssays,
      topicProgress,
      activeDraft,
      clearDraft: !activeDraft,
      flashcardProgress,
      resolvedMistakes,
      starredFlashcards,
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
      schemaVersion: 2,
      syncEngine: 'google-drive-appdata',
      updatedAt: Date.now(),
      candidate: (B() && B().state && B().state.candidate) || null,
      fullExams: B() ? B().getHistory() : [],
      savedEssays: B() ? B().getSavedEssaysList() : [],
      deletedExams: B() && typeof B().getDeletedExamsMap === 'function' ? B().getDeletedExamsMap() : {},
      deletedEssays: B() && typeof B().getDeletedEssaysMap === 'function' ? B().getDeletedEssaysMap() : {},
      historyClearedAt: B() && typeof B().getHistoryClearedAt === 'function' ? B().getHistoryClearedAt() : 0,
      topicProgress: B() ? B().getTopicProgressMap() : {},
      activeDraft: activeDraft || null,
      clearDraft: !activeDraft,
      draftClearedAt: Number(localStorage.getItem(STORAGE_DRAFT_CLEARED_KEY)) || 0,
      flashcardProgress: extraData.flashcardProgress || {},
      resolvedMistakes: extraData.resolvedMistakes || {},
      starredFlashcards: extraData.starredFlashcards || {},
      dailyActivity: extraData.dailyActivity || {},
      studyGoals: extraData.studyGoals || null,
      essaySnapshots: extraData.essaySnapshots || {},
      seenBank: readLS(STORAGE_SEEN_BANK_KEY, { mcqHashes: [], essayIds: [] }),
      prefs: {
        theme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light',
        fontSizePx: (B() && B().state && B().state.fontSizePx) || 15,
        strictMode: B() && B().state ? Boolean(B().state.strictMode) : true,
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
    if (merged.candidate && merged.candidate.name) {
      B().state.candidate = Object.assign({}, B().state.candidate, merged.candidate);
      if (typeof B().saveCandidateProfile === 'function') B().saveCandidateProfile();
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

    B().emitCA4Event('ca4:restore-import', {
      extraData: {
        flashcardProgress: merged.flashcardProgress,
        resolvedMistakes: merged.resolvedMistakes,
        starredFlashcards: merged.starredFlashcards,
        dailyActivity: merged.dailyActivity,
        studyGoals: merged.studyGoals,
        essaySnapshots: merged.essaySnapshots
      }
    });

    if (merged.prefs && typeof merged.prefs === 'object') {
      const localPrefsTs = Number(localStorage.getItem(STORAGE_PREFS_TS_KEY)) || 0;
      const remotePrefsTs = Number(merged.prefs.updatedAt) || 0;
      if (remotePrefsTs >= localPrefsTs) {
        if (remotePrefsTs) localStorage.setItem(STORAGE_PREFS_TS_KEY, String(remotePrefsTs));
        if (typeof merged.prefs.fontSizePx === 'number' && merged.prefs.fontSizePx >= 12 && merged.prefs.fontSizePx <= 22) {
          B().state.fontSizePx = merged.prefs.fontSizePx;
          if (typeof B().applyExamFontSize === 'function') B().applyExamFontSize();
        }
        if (typeof merged.prefs.strictMode === 'boolean') {
          B().state.strictMode = merged.prefs.strictMode;
          const tgl = $('strict-mode-toggle');
          if (tgl) tgl.checked = merged.prefs.strictMode;
        }
        if (merged.prefs.theme === 'dark' || merged.prefs.theme === 'light') {
          B().emitCA4Event('ca4:apply-prefs', { theme: merged.prefs.theme });
        }
      }
    }

    if (typeof B().invalidateCaches === 'function') B().invalidateCaches();
    if (typeof B().updateHistoryCountBadge === 'function') B().updateHistoryCountBadge();
    B().emitCA4Event('ca4:data-synced', { viewName: B().state.currentView, source: 'google-drive' });
  }

  // ==================== GOOGLE DRIVE APPDATA REST API ====================
  async function findSyncFileId(token) {
    if (gState.fileId) return gState.fileId;
    const url =
      'https://www.googleapis.com/drive/v3/files?spaces=appDataFolder' +
      `&q=${encodeURIComponent(`name = '${SYNC_FILE_NAME}' and trashed = false`)}` +
      '&fields=files(id,name,modifiedTime)&pageSize=5';
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (res.status === 401) throw Object.assign(new Error('TOKEN_EXPIRED'), { status: 401 });
    if (!res.ok) throw new Error(`Drive list lỗi HTTP ${res.status}`);
    const j = await res.json();
    const first = Array.isArray(j.files) && j.files[0];
    if (first && first.id) {
      gState.fileId = first.id;
      try { localStorage.setItem(STORAGE_FILE_ID_KEY, first.id); } catch {}
      return first.id;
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
    if (!res.ok) throw new Error(`Drive read lỗi HTTP ${res.status}`);
    return await res.json().catch(() => null);
  }

  async function uploadSyncFile(token, fileId, dataObj) {
    const jsonText = JSON.stringify(dataObj);
    if (fileId) {
      const res = await fetch(
        `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,modifiedTime`,
        {
          method: 'PATCH',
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
        return uploadSyncFile(token, null, dataObj);
      }
      if (!res.ok) throw new Error(`Drive update lỗi HTTP ${res.status}`);
      return await res.json();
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
    if (!res.ok) throw new Error(`Drive create lỗi HTTP ${res.status}`);
    const created = await res.json();
    if (created && created.id) {
      gState.fileId = created.id;
      try { localStorage.setItem(STORAGE_FILE_ID_KEY, created.id); } catch {}
    }
    return created;
  }

  // ==================== PUBLIC SYNC WORKFLOWS ====================
  async function syncNow(opts) {
    const options = opts && typeof opts === 'object' ? opts : {};
    const silent = Boolean(options.silent);
    if (navigator.onLine === false) {
      gState.status = 'offline';
      notifyUi();
      if (!silent && B()) B().showToast('Đang mất mạng — sẽ tự đồng bộ Google khi có mạng lại.');
      return false;
    }
    if (gState.inFlight) {
      gState.queued = true;
      return false;
    }
    if (!isTokenValid()) {
      if (options.interactive) {
        try {
          await requestAccessToken('');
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

    gState.inFlight = true;
    gState.status = 'syncing';
    gState.lastError = '';
    notifyUi();

    try {
      const token = gState.accessToken;
      let fileId = await findSyncFileId(token);
      let remoteData = fileId ? await downloadSyncFile(token, fileId) : null;
      const localData = collectLocalSnapshot();
      const merged = mergeSnapshots(remoteData, localData);
      applyMergedSnapshot(merged);
      await uploadSyncFile(token, gState.fileId, merged);

      setDirty(false);
      gState.status = 'synced';
      gState.lastSyncAt = Date.now();
      localStorage.setItem(STORAGE_LAST_SYNC_KEY, String(gState.lastSyncAt));
      notifyUi();
      if (!silent && B()) {
        B().showToast(`✓ Đã đồng bộ Google Drive (${merged.fullExams.length} lượt thi • ${merged.savedEssays.length} bài TL).`);
      }
      return true;
    } catch (err) {
      if (err && err.status === 401) {
        gState.accessToken = null;
        gState.tokenExpiresAt = 0;
        gState.status = 'needs_reconnect';
        gState.lastError = 'Phiên Google hết hạn';
      } else {
        gState.status = navigator.onLine === false ? 'offline' : 'error';
        gState.lastError = (err && err.message) || 'Lỗi đồng bộ Google Drive';
      }
      notifyUi();
      if (!silent && B()) B().showToast('Đồng bộ Google lỗi: ' + gState.lastError);
      return false;
    } finally {
      gState.inFlight = false;
      if (gState.queued && isTokenValid()) {
        gState.queued = false;
        schedulePush();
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
    // Initiate requestAccessToken immediately in the click gesture before any await!
    return requestAccessToken('select_account')
      .then(async (token) => {
        const profile = await fetchGoogleProfile(token);
        gState.profile = profile;
        writeLS(STORAGE_PROFILE_KEY, profile);
        notifyUi();
        await syncNow({ silent: false, interactive: false });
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
    if (pushTimer) {
      clearTimeout(pushTimer);
      pushTimer = null;
    }
    try {
      if (gState.accessToken && window.google && window.google.accounts && window.google.accounts.oauth2) {
        window.google.accounts.oauth2.revoke(gState.accessToken, () => {});
      }
    } catch {}
    gState.accessToken = null;
    gState.tokenExpiresAt = 0;
    gState.profile = null;
    gState.fileId = null;
    gState.status = 'idle';
    gState.lastError = '';
    setDirty(false);
    try {
      localStorage.removeItem(STORAGE_PROFILE_KEY);
      localStorage.removeItem(STORAGE_FILE_ID_KEY);
      localStorage.removeItem(STORAGE_LAST_SYNC_KEY);
    } catch {}
    notifyUi();
    if (B()) B().showToast('Đã ngắt kết nối Google Drive (dữ liệu trên máy vẫn được giữ nguyên).');
  }

  function schedulePush() {
    if (!isConnected()) return;
    setDirty(true);
    notifyUi();
    if (!isTokenValid()) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushTimer = null;
      syncNow({ silent: true, interactive: false });
    }, PUSH_DEBOUNCE_MS);
  }

  // ==================== MODAL UI (CONNECT / CONFIG / STATUS) ====================
  function openModal() {
    if (!B()) return;
    // Preload Google Identity Services SDK silently while user reads modal so the click opens popup synchronously!
    if (getClientId() && navigator.onLine !== false) {
      ensureGisLoaded().catch(() => {});
    }
    const esc = B().escapeHtml;
    const cid = getClientId();
    const serverCid = Boolean(
      (window.CA4_BOOTSTRAP_CONFIG && window.CA4_BOOTSTRAP_CONFIG.googleClientId) || cid === DEFAULT_GOOGLE_CLIENT_ID
    );
    const origin = window.location.origin;

    if (isConnected()) {
      const lastStr = gState.lastSyncAt ? new Date(gState.lastSyncAt).toLocaleString('vi-VN') : 'Chưa đồng bộ';
      const tokenNote = isTokenValid()
        ? '<span class="badge badge-emerald">Đang kết nối</span>'
        : '<span class="badge badge-gold">Cần làm mới quyền Google (1 chạm)</span>';
      const body = `
        <div style="display:grid;gap:14px;">
          <div class="gdrive-profile-card">
            <div class="gdrive-avatar">${esc((gState.profile.name || 'G').slice(0, 1).toUpperCase())}</div>
            <div style="min-width:0;flex:1;">
              <strong style="display:block;font-size:15px;">${esc(gState.profile.name)}</strong>
              <div style="font-size:13px;color:var(--ui-text-secondary);word-break:break-all;">${esc(gState.profile.email)}</div>
              <div style="margin-top:6px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                ${tokenNote}
                <span style="font-size:12px;color:var(--ui-text-muted);">Gần nhất: ${esc(lastStr)}</span>
              </div>
            </div>
          </div>
          <div class="info-notice-box" style="margin:0;font-size:13px;">
            <strong>⚡ Siêu nhẹ hệ thống:</strong> Dữ liệu ôn thi (60 đề cố định, lịch sử, bài Tự luận, Flashcard, độ phủ kho đề) được lưu trực tiếp vào thư mục ẩn <code>appDataFolder</code> trên <strong>Google Drive cá nhân của bạn</strong> — không tốn tải máy chủ, chỉ đọc/ghi đúng 1 file <code>${SYNC_FILE_NAME}</code>.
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
        { label: 'Đóng', className: 'btn btn-outline' },
        {
          label: isTokenValid() ? '🔄 Đồng bộ ngay' : '🔗 Kết nối lại & Đồng bộ',
          className: 'btn btn-primary',
          keepOpen: true,
          onClick: async () => {
            const ok = await syncNow({ silent: false, interactive: true });
            if (ok) B().hideModal();
          }
        }
      ]);
      bindCidSave();
      return;
    }

    const setupHtml = `
      <details class="gdrive-setup-details" ${cid ? '' : 'open'}>
        <summary>⚙ ${cid ? 'Đổi Google OAuth Client ID' : 'Cấu hình Google OAuth Client ID (chỉ làm 1 lần, miễn phí)'}</summary>
        <div style="margin-top:10px;display:grid;gap:8px;font-size:12.8px;color:var(--ui-text-body);">
          <ol style="margin:0;padding-left:18px;display:grid;gap:4px;">
            <li>Mở <strong>Google Cloud Console</strong> → tạo Project miễn phí → bật <strong>Google Drive API</strong>.</li>
            <li>Vào <em>APIs &amp; Services → Credentials → Create OAuth client ID (Web application)</em>.</li>
            <li>Thêm <strong>Authorized JavaScript origins</strong>:
              <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:4px;">
                <code id="gdrive-origin-val">${esc(origin)}</code>
                <button type="button" class="btn btn-outline btn-sm" id="btn-gdrive-copy-origin">Sao chép</button>
              </div>
            </li>
            <li>Dán Client ID vào ô dưới (hoặc Admin cấu hình chung 1 lần trong <em>Quản trị → Cấu hình</em> để tất cả thí sinh dùng ngay!).</li>
          </ol>
          <div class="form-field" style="margin:0;">
            <label for="gdrive-cid-input">Google OAuth Client ID</label>
            <input type="text" id="gdrive-cid-input" value="${esc(cid)}" placeholder="1234567890-abcdef.apps.googleusercontent.com" />
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-outline btn-sm" id="btn-gdrive-save-cid">💾 Lưu Client ID</button>
          </div>
        </div>
      </details>
    `;

    const body = `
      <div style="display:grid;gap:12px;">
        <div class="info-notice-box" style="margin:0;font-size:13px;">
          <strong>Tại sao nên đồng bộ bằng Google?</strong><br />
          • <strong>Nhẹ hệ thống tuyệt đối:</strong> 0 request nặng về máy chủ, không cần tạo tài khoản/mật khẩu.<br />
          • <strong>Riêng tư 100%:</strong> Lưu đúng 1 file ẩn (<code>${SYNC_FILE_NAME}</code>) trong <em>AppDataFolder</em> trên Google Drive của bạn, không truy cập các file Drive khác.<br />
          • <strong>Chạy mọi nơi:</strong> Đồng bộ mượt giữa Vercel, GitHub Pages, điện thoại và máy tính.
        </div>
        ${serverCid ? '<div class="badge badge-emerald" style="justify-self:start;">✓ Hệ thống đã sẵn sàng — bấm nút bên dưới để chọn tài khoản Google</div>' : setupHtml}
        <div id="gdrive-modal-err" class="hidden" style="color:var(--ui-crimson-ink);font-size:13px;font-weight:600;"></div>
      </div>
    `;

    B().showModal('Đồng bộ siêu nhẹ bằng Tài khoản Google', body, [
      { label: 'Đóng', className: 'btn btn-outline' },
      {
        label: 'G Đăng nhập & Đồng bộ Google',
        className: 'btn btn-primary',
        keepOpen: true,
        onClick: () => {
          const inp = $('gdrive-cid-input');
          if (inp && inp.value.trim()) {
            const saved = saveLocalClientId(inp.value);
            if (!saved.ok) {
              const eBox = $('gdrive-modal-err');
              if (eBox) { eBox.textContent = saved.error; eBox.classList.remove('hidden'); }
              return;
            }
          }
          if (!getClientId()) {
            const eBox = $('gdrive-modal-err');
            if (eBox) { eBox.textContent = 'Vui lòng nhập Google OAuth Client ID trước khi đăng nhập (hoặc nhờ Admin cấu hình chung).'; eBox.classList.remove('hidden'); }
            return;
          }
          B().hideModal();
          connect();
        }
      }
    ]);
    bindCidSave();
  }

  function bindCidSave() {
    const copyBtn = $('btn-gdrive-copy-origin');
    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        const origin = window.location.origin;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(origin).then(() => B() && B().showToast('Đã sao chép: ' + origin)).catch(() => {});
        }
      });
    }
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
    const onChange = () => schedulePush();
    document.addEventListener('ca4:draft-saved', onChange);
    document.addEventListener('ca4:draft-cleared', onChange);
    document.addEventListener('ca4:essay-saved', onChange);
    document.addEventListener('ca4:topic-answered', onChange);
    document.addEventListener('ca4:study-updated', onChange);
    document.addEventListener('ca4:exam-submitted', () => {
      if (!isConnected()) return;
      setDirty(true);
      notifyUi();
      if (isTokenValid()) syncNow({ silent: true, interactive: false });
    });

    document.addEventListener('visibilitychange', () => {
      if (!isConnected() || !isTokenValid()) return;
      if (document.visibilityState === 'hidden' && gState.dirty) {
        if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
        syncNow({ silent: true, interactive: false });
      } else if (document.visibilityState === 'visible') {
        if (Date.now() - gState.lastSyncAt > AUTO_PULL_THROTTLE_MS) {
          syncNow({ silent: true, interactive: false });
        }
      }
    });

    window.addEventListener('online', () => {
      if (isConnected() && isTokenValid() && gState.dirty) {
        syncNow({ silent: true, interactive: false });
      }
    });
  }

  function init() {
    loadStoredMeta();
    bindEvents();
    notifyUi();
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
