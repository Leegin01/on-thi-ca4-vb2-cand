(function () {
  'use strict';

  const STORAGE_TOKEN_KEY = 'ca4_auth_token_v1';
  const STORAGE_USER_KEY = 'ca4_auth_user_v1';
  const STORAGE_SESSION_ID_KEY = 'ca4_auth_sid_v1';
  const STORAGE_LAST_SYNC_KEY = 'ca4_last_sync_ts_v1';
  const STORAGE_DRAFT_CLEARED_KEY = 'ca4_draft_cleared_at_v1';
  const STORAGE_SYNC_DIRTY_KEY = 'ca4_sync_dirty_v1';
  const STORAGE_PREFS_TS_KEY = 'ca4_prefs_updated_at_v1';
  const PROD_API_ORIGIN = 'https://on-thi-ca4-vb2-cand.vercel.app';
  const TAB_ID = 'tab_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);

  const authState = {
    apiBase: location.hostname.endsWith('.vercel.app') ? '' : PROD_API_ORIGIN,
    token: null,
    user: null,
    sessionId: null,
    sessions: [],
    systemConfig: null,
    customExams: [],
    leaderboard: [],
    syncStatus: 'idle', // 'idle' | 'syncing' | 'synced' | 'offline' | 'error'
    lastSyncAt: 0,
    lastSyncError: '',
    syncDirty: false,
    syncInFlight: false,
    syncQueued: false,
    adminTab: 'overview',
    adminData: null,
    adminUserQuery: '',
    bc: null
  };
  window.CA4_API_BASE = authState.apiBase;

  let syncTimer = null;
  let periodicTimer = null;
  let localChangeSeq = 0;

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
      // Ignore
    }
  }

  async function detectLocalApiBase() {
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
      try {
        const res = await fetch('/api/health', { method: 'GET' });
        if (res.ok) {
          const j = await res.json().catch(() => null);
          if (j && j.ok) {
            authState.apiBase = '';
            window.CA4_API_BASE = authState.apiBase;
            return;
          }
        }
      } catch {
        // Fallback to Vercel prod API
      }
      authState.apiBase = PROD_API_ORIGIN;
    }
    window.CA4_API_BASE = authState.apiBase;
  }

  async function apiFetch(path, options) {
    const opts = Object.assign({}, options || {});
    const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    if (authState.token) {
      headers.Authorization = 'Bearer ' + authState.token;
    }
    opts.headers = headers;
    if (!opts.signal && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      opts.signal = AbortSignal.timeout(12000);
    }
    const res = await fetch(authState.apiBase + path, opts);
    const data = await res.json().catch(() => ({ ok: false, error: 'Phản hồi máy chủ không hợp lệ.' }));
    if (!res.ok) {
      if (res.status === 401 && authState.token) {
        clearAuthSession(false);
        renderAuthUI();
        B().showToast(data.error || 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.');
      }
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  // ==================== BROADCAST CHANNEL (MULTI-TAB SYNC) ====================
  function initBroadcastChannel() {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      authState.bc = new BroadcastChannel('ca4_session_sync_v1');
      authState.bc.onmessage = (ev) => {
        const msg = ev && ev.data;
        if (!msg || !msg.type) return;
        if (msg.senderTabId && msg.senderTabId === TAB_ID) return;
        if (msg.type === 'auth_changed') {
          loadStoredAuth();
          renderAuthUI();
          if (authState.token) pullCloudSync(true);
          else refreshVisibleViews();
        } else if (msg.type === 'local_updated') {
          invalidateCachesSafe();
          loadCandidateSafe();
          updateBadgeSafe();
          applyLivePrefsFromStorage();
          if (msg.payload && msg.payload.source === 'draft') {
            handleRemoteDraftUpdate();
          }
          refreshVisibleViews();
        } else if (msg.type === 'cloud_synced') {
          invalidateCachesSafe();
          loadCandidateSafe();
          updateBadgeSafe();
          authState.lastSyncAt = Number(localStorage.getItem(STORAGE_LAST_SYNC_KEY)) || Date.now();
          authState.syncDirty = false;
          localStorage.removeItem(STORAGE_SYNC_DIRTY_KEY);
          applyLivePrefsFromStorage();
          handleRemoteDraftUpdate();
          refreshVisibleViews();
        }
      };
    } catch {
      // Ignore
    }
  }

  function broadcastMessage(type, payload) {
    if (!authState.bc) return;
    try {
      authState.bc.postMessage({ type, payload: payload || {}, senderTabId: TAB_ID, ts: Date.now() });
    } catch {
      // Ignore
    }
  }

  function setDirtyFlag(val) {
    authState.syncDirty = Boolean(val);
    if (val) localChangeSeq++;
    try {
      if (val) localStorage.setItem(STORAGE_SYNC_DIRTY_KEY, '1');
      else localStorage.removeItem(STORAGE_SYNC_DIRTY_KEY);
    } catch {
      // Ignore
    }
  }

  function applyLivePrefsFromStorage() {
    try {
      const savedTheme = localStorage.getItem('ca4_theme_v1');
      if (savedTheme) {
        const parsed = JSON.parse(savedTheme);
        if (parsed === 'dark' || parsed === 'light') {
          B().emitCA4Event && B().emitCA4Event('ca4:apply-prefs', { theme: parsed });
        }
      }
    } catch {
      // Ignore
    }
  }

  function handleRemoteDraftUpdate() {
    const st = B().state;
    if (!st || !st.activeExam) return;
    if (st.currentView !== 'exam-essay' && st.currentView !== 'exam-mcq') return;
    const d = getActiveDraftSafe();
    if (!d || d.examId !== st.activeExam.id) return;
    // Only pull remote draft into live view if remote is meaningfully newer and user isn't mid-keystroke
    const activeEl = document.activeElement;
    if (activeEl && (activeEl.id === 'essay-textarea' || activeEl.id === 'short-answer-input')) return;
    if (d.examPhase === 'mcq' && st.currentView === 'exam-mcq' && d.answers) {
      if (JSON.stringify(d.answers) !== JSON.stringify(st.answers) || JSON.stringify(d.flagged || {}) !== JSON.stringify(st.flagged || {})) {
        st.answers = Object.assign({}, d.answers);
        st.flagged = d.flagged ? Object.assign({}, d.flagged) : {};
        st.eliminated = d.eliminated ? Object.assign({}, d.eliminated) : {};
        if (typeof B().renderMcqPhase === 'function') B().renderMcqPhase();
        B().showToast('🔄 Đã đồng bộ câu trả lời mới từ phiên khác.');
      }
    } else if (d.examPhase === 'essay' && st.currentView === 'exam-essay' && typeof d.essayText === 'string') {
      if (d.essayText.length > (st.essayText || '').length + 10) {
        const area = $('essay-textarea');
        if (area) {
          area.value = d.essayText;
          if (typeof B().updateWordCounterUI === 'function') B().updateWordCounterUI();
          B().showToast('🔄 Đã đồng bộ nội dung Tự luận mới nhất từ phiên khác.');
        }
      }
    }
  }

  function saveCandidateSafe() {
    if (B() && typeof B().saveCandidateProfile === 'function') {
      B().saveCandidateProfile();
      return;
    }
    try {
      if (B() && B().state && B().state.candidate) {
        localStorage.setItem('ca4_candidate_profile_v1', JSON.stringify(B().state.candidate));
      }
    } catch {
      // Ignore
    }
  }

  function loadCandidateSafe() {
    if (B() && typeof B().loadCandidateProfile === 'function') {
      B().loadCandidateProfile();
    }
  }

  function invalidateCachesSafe() {
    if (B() && typeof B().invalidateCaches === 'function') {
      B().invalidateCaches();
    }
  }

  function updateBadgeSafe() {
    if (B() && typeof B().updateHistoryCountBadge === 'function') {
      B().updateHistoryCountBadge();
    }
  }

  function getActiveDraftSafe() {
    if (B() && typeof B().getActiveDraft === 'function') {
      return B().getActiveDraft();
    }
    try {
      const raw = localStorage.getItem('ca4_active_draft_v1');
      const d = raw ? JSON.parse(raw) : null;
      return d && d.examId && (d.examPhase === 'essay' || d.examPhase === 'mcq') ? d : null;
    } catch {
      return null;
    }
  }

  function refreshVisibleViews() {
    const v = B().state.currentView;
    if (v === 'home') {
      if (typeof B().renderExamDirectory === 'function') B().renderExamDirectory();
      renderCustomExamsBanner();
    } else if (v === 'history') {
      if (typeof B().renderHistoryView === 'function') B().renderHistoryView();
    } else if (v === 'essay-bank') {
      if (typeof B().renderEssayBankView === 'function') B().renderEssayBankView();
    } else if (v === 'topic-practice') {
      if (typeof B().renderTopicCards === 'function') B().renderTopicCards();
    }
    renderSyncStatusBar();
    if (typeof B().emitCA4Event === 'function') B().emitCA4Event('ca4:data-synced', { viewName: v });
  }

  // ==================== AUTH SESSION MANAGEMENT ====================
  function loadStoredAuth() {
    authState.token = localStorage.getItem(STORAGE_TOKEN_KEY) || null;
    authState.user = readLS(STORAGE_USER_KEY, null);
    authState.sessionId = localStorage.getItem(STORAGE_SESSION_ID_KEY) || null;
    authState.lastSyncAt = Number(localStorage.getItem(STORAGE_LAST_SYNC_KEY)) || 0;
    authState.syncDirty = localStorage.getItem(STORAGE_SYNC_DIRTY_KEY) === '1';
  }

  const USER_SCOPED_STORAGE_KEYS = [
    'ca4_exam_history_v1',
    'ca4_active_draft_v1',
    'ca4_saved_essays_v1',
    'ca4_deleted_exams_v1',
    'ca4_deleted_essays_v1',
    'ca4_history_cleared_at_v1',
    'ca4_topic_progress_v1',
    'ca4_flashcard_progress_v1',
    'ca4_resolved_mistakes_v1',
    'ca4_custom_flashcards_v1',
    'ca4_daily_activity_v1',
    'ca4_study_goals_v1',
    'ca4_essay_snapshots_v1',
    'ca4_sync_version_v1',
    'ca4_last_sync_ts_v1',
    'ca4_draft_cleared_at_v1',
    'ca4_sync_dirty_v1'
  ];

  function clearUserScopedLocalData() {
    USER_SCOPED_STORAGE_KEYS.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {
        // Ignore
      }
    });
    if (B()) {
      invalidateCachesSafe();
      updateBadgeSafe();
    }
  }

  function setAuthSession(token, user, sessionId, sessions) {
    const prevUsername = (authState.user && authState.user.username) || localStorage.getItem('ca4_last_auth_username_v1') || '';
    const nextUsername = (user && user.username) || '';
    if (prevUsername && nextUsername && prevUsername !== nextUsername) {
      clearUserScopedLocalData();
    }

    authState.token = token;
    authState.user = user;
    authState.sessionId = sessionId || authState.sessionId;
    if (Array.isArray(sessions)) authState.sessions = sessions;
    localStorage.setItem(STORAGE_TOKEN_KEY, token);
    writeLS(STORAGE_USER_KEY, user);
    if (nextUsername) localStorage.setItem('ca4_last_auth_username_v1', nextUsername);
    if (authState.sessionId) localStorage.setItem(STORAGE_SESSION_ID_KEY, authState.sessionId);

    // Sync candidate profile from account
    if (user) {
      B().state.candidate = {
        name: user.displayName || user.username.toUpperCase(),
        sbd: user.sbd || B().state.candidate.sbd,
        room: user.room || B().state.candidate.room,
        school: user.school || B().state.candidate.school
      };
      saveCandidateSafe();
    }
    broadcastMessage('auth_changed');
  }

  function clearAuthSession(notifyBroadcast, wipeLocalData) {
    authState.token = null;
    authState.user = null;
    authState.sessionId = null;
    authState.sessions = [];
    authState.adminData = null;
    authState.syncStatus = 'idle';
    localStorage.removeItem(STORAGE_TOKEN_KEY);
    localStorage.removeItem(STORAGE_USER_KEY);
    localStorage.removeItem(STORAGE_SESSION_ID_KEY);
    if (wipeLocalData) {
      clearUserScopedLocalData();
      localStorage.removeItem('ca4_last_auth_username_v1');
    }
    if (B().state.currentView === 'admin') {
      B().switchView('home');
    }
    refreshVisibleViews();
    if (notifyBroadcast !== false) broadcastMessage('auth_changed');
  }

  function isAdmin() {
    return Boolean(authState.user && authState.user.role === 'admin');
  }

  // ==================== LOCAL <-> CLOUD SYNC ENGINE ====================
  function collectLocalSnapshot() {
    const extraData = {};
    B().emitCA4Event('ca4:collect-export', { extraData });
    return {
      version: Number(localStorage.getItem('ca4_sync_version_v1')) || 1,
      candidate: B().state.candidate,
      fullExams: B().getHistory(),
      savedEssays: B().getSavedEssaysList(),
      deletedExams: typeof B().getDeletedExamsMap === 'function' ? B().getDeletedExamsMap() : {},
      deletedEssays: typeof B().getDeletedEssaysMap === 'function' ? B().getDeletedEssaysMap() : {},
      historyClearedAt: typeof B().getHistoryClearedAt === 'function' ? B().getHistoryClearedAt() : 0,
      topicProgress: B().getTopicProgressMap(),
      activeDraft: getActiveDraftSafe(),
      clearDraft: !getActiveDraftSafe(),
      draftClearedAt: Number(localStorage.getItem(STORAGE_DRAFT_CLEARED_KEY)) || 0,
      flashcardProgress: extraData.flashcardProgress || {},
      resolvedMistakes: extraData.resolvedMistakes || {},
      starredFlashcards: extraData.starredFlashcards || {},
      dailyActivity: extraData.dailyActivity || {},
      studyGoals: extraData.studyGoals || null,
      essaySnapshots: extraData.essaySnapshots || {},
      prefs: {
        theme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light',
        fontSizePx: B().state.fontSizePx,
        strictMode: B().state.strictMode,
        updatedAt: Number(localStorage.getItem(STORAGE_PREFS_TS_KEY)) || 0
      }
    };
  }

  function mergeLocalAndServerTombstones(localMap, serverMap) {
    const out = {};
    const add = (src) => {
      if (!src || typeof src !== 'object' || Array.isArray(src)) return;
      Object.entries(src).forEach(([k, v]) => {
        const ts = Number(v) || 0;
        if (k && ts > 0 && (!out[k] || ts > out[k])) out[k] = ts;
      });
    };
    add(localMap);
    add(serverMap);
    return out;
  }

  function applyCloudSnapshot(serverData, options) {
    if (!serverData || typeof serverData !== 'object') return;
    const skipContent = Boolean(options && options.skipContentIfDirty);
    if (serverData.version) localStorage.setItem('ca4_sync_version_v1', String(serverData.version));

    // Merge tombstones first so deletions from any device are enforced immediately
    const localCleared = typeof B().getHistoryClearedAt === 'function' ? B().getHistoryClearedAt() : 0;
    const serverCleared = Number(serverData.historyClearedAt) || 0;
    if (typeof B().setHistoryClearedAt === 'function') {
      B().setHistoryClearedAt(Math.max(localCleared, serverCleared));
    }
    if (typeof B().persistDeletedExamsMap === 'function' && typeof B().getDeletedExamsMap === 'function') {
      B().persistDeletedExamsMap(mergeLocalAndServerTombstones(B().getDeletedExamsMap(), serverData.deletedExams));
    }
    if (typeof B().persistDeletedEssaysMap === 'function' && typeof B().getDeletedEssaysMap === 'function') {
      B().persistDeletedEssaysMap(mergeLocalAndServerTombstones(B().getDeletedEssaysMap(), serverData.deletedEssays));
    }

    if (serverData.candidate && serverData.candidate.name) {
      B().state.candidate = Object.assign({}, B().state.candidate, serverData.candidate);
      saveCandidateSafe();
    }

    if (!skipContent) {
      if (Array.isArray(serverData.fullExams)) {
        B().persistHistory(serverData.fullExams);
      }

      if (Array.isArray(serverData.savedEssays)) {
        const map = {};
        serverData.savedEssays.forEach((e) => {
          if (e && typeof e.essayIdx === 'number') map[String(e.essayIdx)] = e;
        });
        if (Object.keys(map).length) writeLS('ca4_saved_essays_v1', map);
        else {
          try {
            localStorage.removeItem('ca4_saved_essays_v1');
          } catch {
            // Ignore
          }
        }
      }
    }

    if (serverData.topicProgress && typeof serverData.topicProgress === 'object') {
      writeLS('ca4_topic_progress_v1', serverData.topicProgress);
    }

    // Active draft sync across devices/tabs
    if (!skipContent) {
      const localDraft = getActiveDraftSafe();
      const serverDraft = serverData.activeDraft;
      const clearedAt = Number(serverData.draftClearedAt) || 0;
      if (serverDraft && (!localDraft || (serverDraft.savedAt || 0) > (localDraft.savedAt || 0))) {
        writeLS('ca4_active_draft_v1', serverDraft);
      } else if (!serverDraft && localDraft && clearedAt > (localDraft.savedAt || 0)) {
        localStorage.removeItem('ca4_active_draft_v1');
      }
    }

    B().emitCA4Event('ca4:restore-import', {
      extraData: {
        flashcardProgress: serverData.flashcardProgress,
        resolvedMistakes: serverData.resolvedMistakes,
        starredFlashcards: serverData.starredFlashcards,
        dailyActivity: serverData.dailyActivity,
        studyGoals: serverData.studyGoals,
        essaySnapshots: serverData.essaySnapshots
      }
    });

    if (serverData.prefs && typeof serverData.prefs === 'object') {
      const localPrefsTs = Number(localStorage.getItem(STORAGE_PREFS_TS_KEY)) || 0;
      const serverPrefsTs = Number(serverData.prefs.updatedAt) || 0;
      if (serverPrefsTs >= localPrefsTs) {
        if (serverPrefsTs) localStorage.setItem(STORAGE_PREFS_TS_KEY, String(serverPrefsTs));
        if (typeof serverData.prefs.fontSizePx === 'number' && serverData.prefs.fontSizePx >= 12 && serverData.prefs.fontSizePx <= 22) {
          B().state.fontSizePx = serverData.prefs.fontSizePx;
          if (typeof B().applyExamFontSize === 'function') B().applyExamFontSize();
        }
        if (typeof serverData.prefs.strictMode === 'boolean') {
          B().state.strictMode = serverData.prefs.strictMode;
          const tgl = $('strict-mode-toggle');
          if (tgl) tgl.checked = serverData.prefs.strictMode;
        }
        if (serverData.prefs.theme === 'dark' || serverData.prefs.theme === 'light') {
          B().emitCA4Event && B().emitCA4Event('ca4:apply-prefs', { theme: serverData.prefs.theme });
        }
      }
    }

    invalidateCachesSafe();
    updateBadgeSafe();
  }

  async function pushCloudSync(silent, useKeepalive) {
    if (!authState.token) return;
    if (syncTimer) {
      clearTimeout(syncTimer);
      syncTimer = null;
    }
    if (authState.syncInFlight && !useKeepalive) {
      authState.syncQueued = true;
      return;
    }
    const sentSeq = localChangeSeq;
    const payload = {
      data: collectLocalSnapshot(),
      currentView: B().state.currentView,
      examCode: (B().state.activeExam && B().state.activeExam.code) || null
    };
    if (useKeepalive) {
      try {
        fetch(authState.apiBase + '/api/sync', {
          method: 'POST',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + authState.token
          },
          body: JSON.stringify(payload)
        }).catch(() => {});
      } catch {
        // Ignore
      }
      return;
    }
    authState.syncInFlight = true;
    authState.syncStatus = 'syncing';
    renderSyncStatusBar();
    try {
      const res = await apiFetch('/api/sync', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      if (res && res.ok) {
        const editedDuringFlight = localChangeSeq !== sentSeq;
        applyCloudSnapshot(res.data, { skipContentIfDirty: editedDuringFlight });
        if (editedDuringFlight) {
          authState.syncQueued = true;
        } else {
          setDirtyFlag(false);
        }
        if (Array.isArray(res.sessions)) authState.sessions = res.sessions;
        if (res.user) {
          authState.user = res.user;
          writeLS(STORAGE_USER_KEY, res.user);
        }
        authState.syncStatus = 'synced';
        authState.lastSyncError = '';
        authState.lastSyncAt = Date.now();
        localStorage.setItem(STORAGE_LAST_SYNC_KEY, String(authState.lastSyncAt));
        if (!editedDuringFlight) {
          handleRemoteDraftUpdate();
        }
        refreshVisibleViews();
        broadcastMessage('cloud_synced');
        if (!silent) B().showToast('✓ Đã đồng bộ dữ liệu phiên làm việc lên đám mây.');
      }
    } catch (err) {
      authState.syncStatus = err.status ? 'error' : 'offline';
      authState.lastSyncError = (err && err.message) || 'Mất kết nối máy chủ';
      renderSyncStatusBar();
      if (!silent) B().showToast('Không thể đồng bộ: ' + authState.lastSyncError);
    } finally {
      authState.syncInFlight = false;
      if (authState.syncQueued) {
        authState.syncQueued = false;
        pushCloudSync(true);
      }
    }
  }

  async function pullCloudSync(silent) {
    if (!authState.token) return;
    if (authState.syncInFlight) return;
    // If local has unpushed changes, push/merge conflict-free instead of overwriting
    if (authState.syncDirty) {
      await pushCloudSync(true);
      return;
    }
    let needPushAfter = false;
    authState.syncInFlight = true;
    if (!silent) {
      authState.syncStatus = 'syncing';
      renderSyncStatusBar();
    }
    try {
      const localVer = Number(localStorage.getItem('ca4_sync_version_v1')) || 0;
      const qs = new URLSearchParams({
        currentView: B().state.currentView || 'home',
        examCode: (B().state.activeExam && B().state.activeExam.code) || '',
        sinceVersion: localVer > 0 && silent ? String(localVer) : '0'
      });
      const res = await apiFetch('/api/sync?' + qs.toString(), { method: 'GET' });
      if (res && res.ok) {
        if (res.user) {
          authState.user = res.user;
          writeLS(STORAGE_USER_KEY, res.user);
        }
        if (Array.isArray(res.sessions)) authState.sessions = res.sessions;
        if (res.unchanged) {
          authState.syncStatus = 'synced';
          authState.lastSyncError = '';
          authState.lastSyncAt = Date.now();
          localStorage.setItem(STORAGE_LAST_SYNC_KEY, String(authState.lastSyncAt));
          renderSyncStatusBar();
          return;
        }
        if (res.data) {
          const hasLocal = B().getHistory().length > 0 || B().getSavedEssaysList().length > 0 || Boolean(getActiveDraftSafe());
          const serverCount = (Array.isArray(res.data.fullExams) ? res.data.fullExams.length : 0) + (Array.isArray(res.data.savedEssays) ? res.data.savedEssays.length : 0);
          const serverClearedAt = Number(res.data.historyClearedAt) || 0;
          const localClearedAt = typeof B().getHistoryClearedAt === 'function' ? B().getHistoryClearedAt() : 0;
          const serverHasDeletions =
            serverClearedAt > 0 ||
            Object.keys(res.data.deletedExams || {}).length > 0 ||
            Object.keys(res.data.deletedEssays || {}).length > 0;
          const serverVer = Number(res.data.version) || 0;

          if (serverClearedAt > localClearedAt) {
            // Another device cleared history — apply server state instead of re-uploading old local history
            applyCloudSnapshot(res.data);
            handleRemoteDraftUpdate();
            refreshVisibleViews();
            broadcastMessage('cloud_synced');
          } else if (hasLocal && !serverHasDeletions && serverCount === 0) {
            // Fresh empty server account — upload local data safely after releasing lock
            needPushAfter = true;
            return;
          } else if (!silent || serverVer !== localVer || serverHasDeletions) {
            applyCloudSnapshot(res.data);
            handleRemoteDraftUpdate();
            refreshVisibleViews();
            broadcastMessage('cloud_synced');
            if (hasLocal && !silent) {
              needPushAfter = true;
              return;
            }
          }
        } else {
          needPushAfter = true;
          return;
        }
        authState.syncStatus = 'synced';
        authState.lastSyncError = '';
        authState.lastSyncAt = Date.now();
        localStorage.setItem(STORAGE_LAST_SYNC_KEY, String(authState.lastSyncAt));
        renderAuthUI();
        renderSyncStatusBar();
      }
    } catch (err) {
      authState.syncStatus = err.status ? 'error' : 'offline';
      authState.lastSyncError = (err && err.message) || 'Mất kết nối máy chủ';
      renderSyncStatusBar();
    } finally {
      authState.syncInFlight = false;
      if (authState.syncQueued) {
        authState.syncQueued = false;
        needPushAfter = true;
      }
    }
    if (needPushAfter && authState.token) {
      await pushCloudSync(true);
    }
  }

  function scheduleCloudSync(sourceTag) {
    setDirtyFlag(true);
    broadcastMessage('local_updated', { source: sourceTag || 'general' });
    if (!authState.token) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = null;
      pushCloudSync(true);
    }, sourceTag === 'draft' ? 1400 : 1200);
  }

  // ==================== BOOTSTRAP & CUSTOM EXAMS ====================
  function buildCustomExamObject(meta) {
    const bank = window.CA4_MASTER_BANK;
    const essays = window.CA4_ESSAY_BANK || [];
    if (!bank || !meta) return null;
    const essay = essays[meta.essayIdx] || essays[0];

    let seed = Number(meta.seed) || 20261219;
    const rng = () => {
      seed += 0x6d2b79f5;
      let r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
    const pick = (arr, n) => {
      const copy = arr.slice();
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const t = copy[i];
        copy[i] = copy[j];
        copy[j] = t;
      }
      return copy.slice(0, Math.min(n, copy.length));
    };

    const nb = pick(bank.singlePool.filter((q) => q.level === 'Nhận biết'), 10);
    const th = pick(bank.singlePool.filter((q) => q.level === 'Thông hiểu'), 14);
    const vd = pick(bank.singlePool.filter((q) => q.level === 'Vận dụng'), 24);
    const singles = pick([].concat(nb, th, vd), 48).map((q, i) => Object.assign({}, q, { id: i + 1, type: 'single' }));

    const grps = pick((bank.groupPool || []).filter((g) => g.questions && g.questions.length === 3), 2);
    const groups = [];
    let gid = 49;
    grps.forEach((g, gi) => {
      g.questions.forEach((gq) => {
        groups.push(Object.assign({}, gq, {
          id: gid++,
          type: 'group',
          groupId: 'CG' + (gi + 1),
          groupTitle: g.groupTitle || `Nhóm ngữ liệu ${gi + 1}`,
          passage: g.passage
        }));
      });
    });

    const shorts = pick(bank.shortPool || [], 6).map((s, i) => Object.assign({}, s, { id: 55 + i, type: 'short' }));

    return {
      id: meta.id,
      code: meta.code,
      title: meta.title,
      subtitle: meta.note || 'Đề thi do Quản trị viên công bố',
      mcqOnly: Boolean(meta.mcqOnly),
      essayMinutes: Number(meta.essayMinutes) || 60,
      mcqMinutes: Number(meta.mcqMinutes) || 90,
      essayMaxScore: 30,
      mcqMaxScore: 70,
      essay: essay,
      questions: singles.concat(groups, shorts)
    };
  }

  function installCustomExamResolver() {
    const orig = window.getCA4ExamById;
    if (typeof orig !== 'function' || orig._ca4Wrapped) return;
    const wrapped = function (idOrIdx) {
      if (typeof idOrIdx === 'string' && idOrIdx.startsWith('custom-')) {
        const meta = authState.customExams.find((c) => c.id === idOrIdx);
        if (meta) return buildCustomExamObject(meta);
      }
      return orig(idOrIdx);
    };
    wrapped._ca4Wrapped = true;
    window.getCA4ExamById = wrapped;
  }

  async function loadBootstrap() {
    try {
      const res = await apiFetch('/api/bootstrap', { method: 'GET' });
      if (res && res.ok) {
        authState.systemConfig = res.config || null;
        window.CA4_BOOTSTRAP_CONFIG = authState.systemConfig;
        authState.customExams = Array.isArray(res.customExams) ? res.customExams : [];
        authState.leaderboard = Array.isArray(res.leaderboard) ? res.leaderboard : [];
        document.dispatchEvent(new CustomEvent('ca4:bootstrap-loaded', { detail: { config: authState.systemConfig } }));
        if (authState.systemConfig && typeof authState.systemConfig.defaultStrictMode === 'boolean') {
          const tog = $('strict-mode-toggle');
          if (tog && B().state.examPhase === 'idle') {
            tog.checked = authState.systemConfig.defaultStrictMode;
            B().state.strictMode = authState.systemConfig.defaultStrictMode;
          }
        }
        renderAnnouncementBanner();
        renderCustomExamsBanner();
        renderLeaderboardSection();
      }
    } catch {
      // Offline / static fallback
    }
  }

  // ==================== HEADER, BANNERS & SYNC BAR UI ====================
  function renderAuthUI() {
    const esc = B().escapeHtml;
    const btn = $('btn-account-portal');
    const adminNav = $('nav-btn-admin');

    if (adminNav) {
      adminNav.classList.toggle('hidden', !isAdmin());
    }

    if (btn) {
      const gs = window.CA4_GOOGLE_SYNC && window.CA4_GOOGLE_SYNC.getState ? window.CA4_GOOGLE_SYNC.getState() : null;
      btn.classList.remove('is-google');
      if (authState.user) {
        const roleTag = isAdmin()
          ? '<span class="account-role-tag is-admin">ADMIN</span>'
          : '<span class="account-role-tag">THÍ SINH</span>';
        btn.innerHTML = `${isAdmin() ? '🛡' : '👤'} ${esc(authState.user.displayName || authState.user.username)} ${roleTag}`;
      } else if (gs && gs.connected && gs.profile) {
        btn.classList.add('is-google');
        const shortName = String(gs.profile.name || gs.profile.email || 'Google').trim().split(/\s+/).slice(-1)[0];
        btn.innerHTML = `<span class="g-dot-logo" aria-hidden="true">G</span> ${esc(shortName)} <span class="account-role-tag is-google-tag">DRIVE</span>`;
      } else {
        btn.innerHTML = '<span class="g-dot-logo" aria-hidden="true">G</span> Đồng bộ Google';
      }
    }
    renderSyncStatusBar();
    renderAnnouncementBanner();
  }

  function renderAnnouncementBanner() {
    const root = $('system-announcement-root');
    if (!root) return;
    const cfg = authState.systemConfig;
    const esc = B().escapeHtml;
    if (!cfg || (!cfg.announcement && !cfg.maintenanceMode)) {
      root.innerHTML = '';
      return;
    }
    const maintHtml = cfg.maintenanceMode
      ? `<div class="system-announcement-banner">
          <div>
            <strong>⚠ HỆ THỐNG ĐANG BẢO TRÌ / TẠM ĐÓNG PHÒNG THI</strong>
            <div style="font-size:13px;opacity:0.95;">${isAdmin() ? 'Bạn đang truy cập với quyền Admin.' : 'Vui lòng quay lại sau khi Quản trị viên mở lại hệ thống.'}</div>
          </div>
        </div>`
      : '';
    const annHtml = cfg.announcement
      ? `<div class="system-announcement-banner" style="${cfg.announcementType === 'info' ? 'background:linear-gradient(135deg,#0c2340,#1d4e89);' : cfg.announcementType === 'warning' ? 'background:linear-gradient(135deg,#92400e,#b45309);' : ''}">
          <div>
            <strong style="font-size:13.5px;">📢 THÔNG BÁO TỪ QUẢN TRỊ VIÊN:</strong>
            <span style="font-size:13.5px;margin-left:6px;">${esc(cfg.announcement)}</span>
          </div>
          <span class="badge badge-gold">${cfg.updatedAt ? new Date(cfg.updatedAt).toLocaleDateString('vi-VN') : 'Mới'}</span>
        </div>`
      : '';
    root.innerHTML = maintHtml + annHtml;
  }

  function renderCustomExamsBanner() {
    const box = $('custom-exams-banner');
    if (!box) return;
    const list = authState.customExams || [];
    if (!list.length) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    const esc = B().escapeHtml;
    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="panel" style="border-left:4px solid var(--crimson-600);">
        <div class="section-heading" style="margin-bottom:10px;">
          <div>
            <h3 style="margin:0;">📌 Đề Thi Tuyển Chọn Do Quản Trị Viên Công Bố (${list.length})</h3>
            <p style="margin:2px 0 0;font-size:13px;">Các mã đề được Admin thiết lập riêng cho đợt ôn luyện.</p>
          </div>
        </div>
        <div class="cards-grid">
          ${list
            .map(
              (ex) => `
            <article class="exam-card">
              <div>
                <div class="exam-card-top">
                  <span class="badge badge-crimson">${esc(ex.code)}</span>
                  <span class="time-hint">${ex.mcqOnly ? `${ex.mcqMinutes}p • Chỉ TN` : `${ex.essayMinutes}p + ${ex.mcqMinutes}p`}</span>
                </div>
                <h3>${esc(ex.title)}</h3>
                <p>${esc(ex.note || 'Đề thi tổng hợp chuẩn ma trận Bộ Công an CA4')}</p>
              </div>
              <button class="btn btn-primary full-width" data-start-exam="${esc(ex.id)}">Vào thi ${esc(ex.code)} →</button>
            </article>
          `
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function renderLeaderboardSection() {
    const box = $('leaderboard-section');
    if (!box) return;
    const list = authState.leaderboard || [];
    if (!list.length) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    const esc = B().escapeHtml;
    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="panel">
        <div class="section-heading" style="margin-bottom:12px;">
          <div>
            <h2 style="margin:0;">🏆 Bảng Thi Đua Thành Tích Cao Nhất Hệ Thống</h2>
            <p style="margin:2px 0 0;font-size:13px;">Xếp hạng dựa trên điểm Trắc nghiệm cao nhất (thang 70đ) của các thí sinh đã đồng bộ.</p>
          </div>
        </div>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead><tr><th>Hạng</th><th>Thí sinh</th><th>SBD</th><th>Trường CAND</th><th>Điểm cao nhất</th><th>TB / Số đề</th></tr></thead>
            <tbody>
              ${list
                .map(
                  (r, i) => `
                <tr>
                  <td><strong>${i === 0 ? '🥇 #1' : i === 1 ? '🥈 #2' : i === 2 ? '🥉 #3' : '#' + (i + 1)}</strong></td>
                  <td><strong>${esc(r.displayName)}</strong></td>
                  <td><code>${esc(r.sbd || '—')}</code></td>
                  <td>${esc(r.school || '—')}</td>
                  <td><strong class="ui-emerald-ink">${Number(r.bestMcq).toFixed(2)}/70đ</strong></td>
                  <td>${Number(r.avgMcq).toFixed(1)}đ • ${r.examCount} đề</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function exportAdminCsv() {
    const d = authState.adminData;
    if (!d) return;
    const csvCell = (v) => {
      const s = String(v == null ? '' : v);
      const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
      return '"' + safe.replace(/"/g, '""') + '"';
    };
    const headers = ['Ten dang nhap', 'Ho ten', 'SBD', 'Truong CAND', 'Vai tro', 'Trang thai', 'So bai thi', 'Diem cao nhat (/70)', 'Diem TB (/70)', 'So bai tu luan', 'Dong bo gan nhat'];
    const rows = (d.users || []).map((u) => [
      u.username,
      u.displayName,
      u.sbd || '',
      u.school || '',
      u.role,
      u.status,
      u.examCount || 0,
      Number(u.bestMcq || 0).toFixed(2),
      Number(u.avgMcq || 0).toFixed(2),
      u.essayCount || 0,
      u.lastSyncAt ? new Date(u.lastSyncAt).toLocaleString('vi-VN') : ''
    ]);
    const csv = '\uFEFF' + [headers].concat(rows).map((row) => row.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ca4-bao-cao-thi-sinh-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    B().showToast('Đã xuất báo cáo bảng điểm CSV (UTF-8 cho Excel).');
  }

  function renderSyncStatusBar() {
    const bar = $('sync-status-bar');
    if (!bar) return;
    const esc = B().escapeHtml;
    if (!authState.user) {
      const gs = window.CA4_GOOGLE_SYNC && window.CA4_GOOGLE_SYNC.getState ? window.CA4_GOOGLE_SYNC.getState() : null;
      if (gs && gs.connected && gs.profile) {
        const dotCls =
          gs.status === 'syncing'
            ? 'is-syncing'
            : gs.status === 'offline' || gs.status === 'error' || gs.status === 'needs_reconnect'
            ? 'is-offline'
            : '';
        bar.classList.toggle('is-error', gs.status === 'error');
        bar.classList.toggle('is-offline', gs.status === 'offline' || gs.status === 'needs_reconnect');
        const lastStr = gs.lastSyncAt ? new Date(gs.lastSyncAt).toLocaleTimeString('vi-VN') : 'Chưa đồng bộ';
        const statusTxt =
          gs.status === 'syncing'
            ? 'Đang đồng bộ Google Drive...'
            : gs.status === 'needs_reconnect'
            ? 'Cần làm mới quyền Google (1 chạm)'
            : gs.status === 'offline'
            ? 'Ngoại tuyến (lưu tạm cục bộ)'
            : gs.status === 'error'
            ? `Lỗi đồng bộ (${gs.lastError || 'thử lại'})`
            : gs.dirty
            ? 'Sẽ tự đẩy lên Google Drive...'
            : `Đồng bộ Google Drive: ${lastStr}`;
        bar.innerHTML = `
          <div>
            <span class="sync-dot ${dotCls}"></span>
            <strong>${esc(gs.profile.name)}</strong> (${esc(gs.profile.email)}) •
            <span class="badge badge-emerald" style="font-size:11px;">⚡ Nhẹ hệ thống</span> •
            <strong>${esc(statusTxt)}</strong>
          </div>
          <div class="sync-bar-actions">
            <button type="button" class="btn ${gs.status === 'needs_reconnect' || gs.status === 'error' ? 'btn-primary' : 'btn-outline'} btn-sm" id="btn-bar-google-sync-now">${gs.status === 'needs_reconnect' ? '🔗 Kết nối lại & Đồng bộ' : '🔄 Đồng bộ Google'}</button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-bar-google-manage">⚙ Tài khoản Google</button>
          </div>
        `;
        return;
      }
      bar.classList.remove('is-error', 'is-offline');
      bar.innerHTML = `
        <div>
          <span class="sync-dot is-offline"></span>
          <strong>Chế độ Khách (Lưu cục bộ)</strong> — Đồng bộ bằng <strong>Tài khoản Google</strong> (lưu trực tiếp Google Drive riêng, siêu nhẹ hệ thống).
        </div>
        <div class="sync-bar-actions">
          <button type="button" class="btn btn-google-sync btn-sm" id="btn-bar-google-sync"><span class="g-dot-logo" aria-hidden="true">G</span> Đồng bộ bằng Google</button>
          <button type="button" class="btn btn-outline btn-sm" id="btn-bar-login">🔐 Tài khoản cũ</button>
        </div>
      `;
      return;
    }

    const activeSessCount = (authState.sessions || []).filter(
      (s) => !s.revoked && Date.now() - (s.lastSeenAt || 0) < 24 * 60 * 60 * 1000
    ).length;
    const lastStr = authState.lastSyncAt
      ? new Date(authState.lastSyncAt).toLocaleTimeString('vi-VN')
      : 'Chưa đồng bộ';
    const dotCls =
      authState.syncStatus === 'syncing'
        ? 'is-syncing'
        : authState.syncStatus === 'offline' || authState.syncStatus === 'error'
        ? 'is-offline'
        : '';
    bar.classList.toggle('is-error', authState.syncStatus === 'error');
    bar.classList.toggle('is-offline', authState.syncStatus === 'offline');

    const statusLabel =
      authState.syncStatus === 'syncing'
        ? 'Đang tự động đồng bộ...'
        : authState.syncStatus === 'offline'
        ? 'Ngoại tuyến (lưu tạm cục bộ)'
        : authState.syncStatus === 'error'
        ? `Lỗi đồng bộ${authState.lastSyncError ? ` (${authState.lastSyncError})` : ''} — bấm thử lại`
        : authState.syncDirty
        ? 'Đang chờ đồng bộ...'
        : `Tự động đồng bộ: ${lastStr}`;

    const gsLogged = window.CA4_GOOGLE_SYNC && window.CA4_GOOGLE_SYNC.getState ? window.CA4_GOOGLE_SYNC.getState() : null;
    const googleBarBtnHtml =
      gsLogged && gsLogged.connected && gsLogged.profile
        ? `<button type="button" class="btn btn-google-sync btn-sm" id="btn-bar-google-manage" title="${esc(gsLogged.profile.email)}"><span class="g-dot-logo" aria-hidden="true">G</span> Drive (${gsLogged.status === 'needs_reconnect' ? 'Kết nối lại' : 'Đã liên kết'})</button>`
        : `<button type="button" class="btn btn-google-sync btn-sm" id="btn-bar-google-sync"><span class="g-dot-logo" aria-hidden="true">G</span> Đăng nhập Google</button>`;

    bar.innerHTML = `
      <div>
        <span class="sync-dot ${dotCls}"></span>
        <strong>${esc(authState.user.displayName)}</strong> (${esc(authState.user.sbd || authState.user.username)}) •
        Vai trò: <strong>${isAdmin() ? 'Quản trị viên (Admin)' : 'Thí sinh'}</strong> •
        <strong>${esc(statusLabel)}</strong> •
        Phiên thiết bị: <strong>${Math.max(1, activeSessCount)}</strong>
      </div>
      <div class="sync-bar-actions">
        ${googleBarBtnHtml}
        <button type="button" class="btn ${authState.syncStatus === 'error' || authState.syncStatus === 'offline' ? 'btn-danger' : 'btn-outline'} btn-sm" id="btn-sync-now">${authState.syncStatus === 'error' || authState.syncStatus === 'offline' ? '🔁 Thử đồng bộ lại' : '🔄 Đồng bộ ngay'}</button>
        <button type="button" class="btn btn-outline btn-sm" id="btn-manage-sessions">📱 Phiên &amp; Tài khoản</button>
        ${isAdmin() ? '<button type="button" class="btn btn-secondary btn-sm" data-view="admin">🛡 Mở trang Quản trị</button>' : ''}
      </div>
    `;
  }

  // ==================== LOGIN / ACCOUNT MODALS ====================
  function openAuthModal() {
    if (authState.user) {
      openAccountPortalModal();
      return;
    }

    const body = `
      <div style="display:grid;gap:12px;">
        <button type="button" id="btn-modal-google-sync" class="btn btn-google-sync full-width" style="justify-content:center;padding:11px 14px;font-size:14.5px;">
          <span class="g-dot-logo" aria-hidden="true">G</span> Đồng bộ bằng Tài khoản Google (Khuyên dùng • Nhẹ hệ thống)
        </button>
        <div class="gdrive-or-divider"><span>hoặc đăng nhập tài khoản hệ thống / Admin</span></div>
        <div class="form-field">
          <label for="auth-login-user">Tên đăng nhập</label>
          <input type="text" id="auth-login-user" placeholder="Nhập tên đăng nhập..." autocomplete="username" />
        </div>
        <div class="form-field">
          <label for="auth-login-pass">Mật khẩu</label>
          <input type="password" id="auth-login-pass" placeholder="Nhập mật khẩu..." autocomplete="current-password" />
        </div>
        <div id="auth-error-box" class="hidden" style="color:var(--ui-crimson-ink);font-size:13px;font-weight:600;"></div>
        <div class="info-notice-box" style="margin:0;font-size:12.5px;">
          Tài khoản Google lưu trực tiếp vào <strong>Google Drive riêng của bạn</strong> (không nặng máy chủ). Tài khoản quản trị/cũ do Admin cấp phát.
        </div>
      </div>
    `;

    B().showModal('Đăng nhập hệ thống CA4', body, [
      { label: 'Đóng', className: 'btn btn-outline' },
      {
        label: 'Đăng nhập & Đồng bộ',
        className: 'btn btn-primary',
        keepOpen: true,
        onClick: async () => {
          const errBox = $('auth-error-box');
          if (errBox) errBox.classList.add('hidden');
          try {
            const res = await apiFetch('/api/auth', {
              method: 'POST',
              body: JSON.stringify({
                action: 'login',
                username: ($('auth-login-user') && $('auth-login-user').value) || '',
                password: ($('auth-login-pass') && $('auth-login-pass').value) || ''
              })
            });
            setAuthSession(res.token, res.user, res.sessionId, res.sessions);
            B().hideModal();
            renderAuthUI();
            await pullCloudSync(false);
            B().showToast(`Xin chào ${res.user.displayName} (${res.user.role === 'admin' ? 'Admin' : 'Thí sinh'})!`);
          } catch (err) {
            if (errBox) {
              errBox.textContent = err.message || 'Thao tác thất bại.';
              errBox.classList.remove('hidden');
            }
          }
        }
      }
    ]);

    const mb = $('modal-body');
    if (mb) {
      mb.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && ev.target && (ev.target.tagName === 'INPUT' || ev.target.tagName === 'SELECT')) {
          ev.preventDefault();
          const primaryBtn = $('modal-footer') && $('modal-footer').querySelector('.btn-primary');
          if (primaryBtn) primaryBtn.click();
        }
      });
    }
    const userInp = $('auth-login-user');
    if (userInp) userInp.focus();
  }

  async function openAccountPortalModal() {
    if (!authState.user) {
      openAuthModal('login');
      return;
    }
    try {
      const res = await apiFetch('/api/auth?view=sessions&currentView=' + encodeURIComponent(B().state.currentView), { method: 'GET' });
      if (res && res.sessions) authState.sessions = res.sessions;
      if (res && res.user) {
        authState.user = res.user;
        writeLS(STORAGE_USER_KEY, res.user);
      }
    } catch {
      // Show cached sessions if offline
    }

    const u = authState.user;
    const esc = B().escapeHtml;
    const sessionsHtml = (authState.sessions || []).length
      ? authState.sessions
          .map((s) => {
            const isCurrent = s.sessionId === authState.sessionId;
            return `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--slate-200);border-radius:8px;">
                <div style="font-size:12.8px;">
                  <strong>${esc(s.deviceLabel || 'Thiết bị')}</strong> ${isCurrent ? '<span class="badge badge-emerald">Thiết bị này</span>' : ''} ${s.revoked ? '<span class="badge badge-crimson">Đã ngắt</span>' : ''}
                  <div style="color:var(--ui-text-muted);">Hoạt động: ${new Date(s.lastSeenAt || Date.now()).toLocaleString('vi-VN')} • Mục: <code>${esc(s.currentView || 'home')}</code>${s.activeExamCode ? ` • Đề: <strong>${esc(s.activeExamCode)}</strong>` : ''}</div>
                </div>
                ${!s.revoked && !isCurrent ? `<button type="button" class="btn btn-outline-danger btn-sm" data-revoke-my-sess="${esc(s.sessionId)}">Ngắt phiên</button>` : ''}
              </div>
            `;
          })
          .join('')
      : '<p style="margin:0;font-size:13px;color:var(--ui-text-muted);">Chưa có phiên nào khác.</p>';

    const gsPortal = window.CA4_GOOGLE_SYNC && window.CA4_GOOGLE_SYNC.getState ? window.CA4_GOOGLE_SYNC.getState() : null;
    const googlePortalSectionHtml =
      gsPortal && gsPortal.connected && gsPortal.profile
        ? `<div class="essay-solution-section" style="margin:0;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
              <div style="font-size:13px;">
                <h4 style="margin:0 0 4px;">⚡ Đồng bộ Google Drive (Siêu nhẹ)</h4>
                <div>Đã liên kết: <strong>${esc(gsPortal.profile.email)}</strong> ${gsPortal.status === 'needs_reconnect' ? '<span class="badge badge-gold">Cần làm mới quyền</span>' : '<span class="badge badge-emerald">Sẵn sàng</span>'}</div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-primary btn-sm" id="btn-portal-google-now">${gsPortal.status === 'needs_reconnect' ? '🔗 Kết nối lại & Đồng bộ' : '🔄 Đồng bộ Google'}</button>
                <button type="button" class="btn btn-outline btn-sm" id="btn-portal-google-manage">⚙ Quản lý</button>
              </div>
            </div>
          </div>`
        : `<div class="essay-solution-section" style="margin:0;">
            <h4 style="margin:0 0 6px;">⚡ Đồng bộ Google Drive (Siêu nhẹ hệ thống)</h4>
            <p style="margin:0 0 10px;font-size:13px;color:var(--ui-text-secondary);">Đăng nhập Google để lưu và đồng bộ trực tiếp toàn bộ bài làm vào Google Drive cá nhân của bạn.</p>
            <button type="button" class="btn btn-google-sync full-width" id="btn-portal-google-sync" style="justify-content:center;padding:10px 14px;">
              <span class="g-dot-logo" aria-hidden="true">G</span> Đăng nhập &amp; Đồng bộ bằng Google
            </button>
          </div>`;

    const body = `
      <div style="display:grid;gap:14px;">
        <div class="essay-solution-section" style="margin:0;">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <div>
              <h4 style="margin:0;">${esc(u.displayName)} (@${esc(u.username)})</h4>
              <div style="font-size:13px;color:var(--ui-text-secondary);margin-top:4px;">SBD: <strong>${esc(u.sbd || '—')}</strong> • ${esc(u.school || '')}</div>
            </div>
            <span class="badge ${isAdmin() ? 'badge-crimson' : 'badge-navy'}">${isAdmin() ? 'QUẢN TRỊ VIÊN (ADMIN)' : 'THÍ SINH (USER)'}</span>
          </div>
        </div>

        ${googlePortalSectionHtml}

        <div class="essay-solution-section" style="margin:0;">
          <h4 style="margin:0 0 8px;">📱 Phiên làm việc đang đồng bộ</h4>
          <div style="display:grid;gap:6px;">${sessionsHtml}</div>
        </div>

        <div class="essay-solution-section" style="margin:0;">
          <h4 style="margin:0 0 8px;">🪪 Cập nhật hồ sơ thí sinh</h4>
          <div class="form-row-2" style="margin-bottom:8px;">
            <input type="text" id="acc-edit-name" value="${esc(u.displayName || '')}" placeholder="Họ và tên" />
            <input type="text" id="acc-edit-sbd" value="${esc(u.sbd || '')}" placeholder="Số báo danh (SBD)" />
          </div>
          <select id="acc-edit-school" style="width:100%;margin-bottom:8px;">
            ${[
              'Học viện An ninh nhân dân',
              'Học viện Cảnh sát nhân dân',
              'Trường ĐH An ninh nhân dân',
              'Trường ĐH Cảnh sát nhân dân',
              'Học viện Chính trị CAND'
            ]
              .map((sc) => `<option value="${esc(sc)}" ${u.school === sc ? 'selected' : ''}>${esc(sc)}</option>`)
              .join('')}
          </select>
          <button type="button" id="btn-acc-save-profile" class="btn btn-outline btn-sm">Lưu thông tin hồ sơ</button>
        </div>

        <div class="essay-solution-section" style="margin:0;">
          <h4 style="margin:0 0 8px;">🔑 Đổi mật khẩu</h4>
          <div class="form-row-2">
            <input type="password" id="acc-old-pass" placeholder="Mật khẩu hiện tại" />
            <input type="password" id="acc-new-pass" placeholder="Mật khẩu mới (≥6 ký tự)" />
          </div>
          <button type="button" id="btn-acc-change-pass" class="btn btn-outline btn-sm" style="margin-top:8px;">Cập nhật mật khẩu</button>
        </div>
      </div>
    `;

    B().showModal(
      'Tài khoản & Đồng bộ đa thiết bị',
      body,
      [
        {
          label: '🚪 Đăng xuất',
          className: 'btn btn-outline-danger',
          onClick: async () => {
            try {
              await apiFetch('/api/auth', { method: 'POST', body: JSON.stringify({ action: 'logout' }) });
            } catch {
              // Ignore
            }
            clearAuthSession(true, true);
            renderAuthUI();
            B().showToast('Đã đăng xuất tài khoản.');
          }
        },
        {
          label: '🔄 Đồng bộ ngay',
          className: 'btn btn-secondary',
          onClick: () => pushCloudSync(false)
        },
        { label: 'Đóng', className: 'btn btn-primary' }
      ],
      true
    );

    const mb = $('modal-body');
    if (mb) {
      mb.querySelectorAll('[data-revoke-my-sess]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const res = await apiFetch('/api/auth', {
              method: 'POST',
              body: JSON.stringify({ action: 'revoke_session', sessionId: btn.dataset.revokeMySess })
            });
            authState.sessions = res.sessions || [];
            openAccountPortalModal();
            B().showToast('Đã ngắt phiên thiết bị.');
          } catch (err) {
            B().showToast(err.message);
          }
        });
      });
      const saveProfBtn = $('btn-acc-save-profile');
      if (saveProfBtn) {
        saveProfBtn.addEventListener('click', async () => {
          const displayName = ($('acc-edit-name') && $('acc-edit-name').value.trim()) || '';
          const sbd = ($('acc-edit-sbd') && $('acc-edit-sbd').value.trim()) || '';
          const school = ($('acc-edit-school') && $('acc-edit-school').value) || '';
          if (!displayName) {
            B().showToast('Vui lòng nhập họ và tên.');
            return;
          }
          try {
            const res = await apiFetch('/api/auth', {
              method: 'POST',
              body: JSON.stringify({ action: 'update_profile', displayName, sbd, school })
            });
            if (res.user) {
              authState.user = res.user;
              writeLS(STORAGE_USER_KEY, res.user);
              if (B().state && B().state.candidate) {
                B().state.candidate.name = res.user.displayName || B().state.candidate.name;
                B().state.candidate.sbd = res.user.sbd || B().state.candidate.sbd;
                B().state.candidate.school = res.user.school || B().state.candidate.school;
                saveCandidateSafe();
                if (typeof B().syncTopbarCandidate === 'function') B().syncTopbarCandidate();
              }
              renderAuthUI();
            }
            B().showToast('Đã cập nhật hồ sơ thí sinh!');
          } catch (err) {
            B().showToast(err.message);
          }
        });
      }
      const chgBtn = $('btn-acc-change-pass');
      if (chgBtn) {
        chgBtn.addEventListener('click', async () => {
          const oldPassword = ($('acc-old-pass') && $('acc-old-pass').value) || '';
          const newPassword = ($('acc-new-pass') && $('acc-new-pass').value) || '';
          try {
            const res = await apiFetch('/api/auth', {
              method: 'POST',
              body: JSON.stringify({ action: 'change_password', oldPassword, newPassword })
            });
            if (res.token) setAuthSession(res.token, res.user, authState.sessionId);
            B().showToast('Đổi mật khẩu thành công!');
            if ($('acc-old-pass')) $('acc-old-pass').value = '';
            if ($('acc-new-pass')) $('acc-new-pass').value = '';
          } catch (err) {
            B().showToast(err.message);
          }
        });
      }
    }
  }

  // ==================== ADMIN CONSOLE VIEW ====================
  function getFilteredAdminUsers(d) {
    const qNorm = B().stripVietnameseAccents((authState.adminUserQuery || '').trim().toLowerCase());
    return ((d && d.users) || []).filter((u) => {
      if (!qNorm) return true;
      const hay = B().stripVietnameseAccents(`${u.username} ${u.displayName} ${u.sbd} ${u.school}`.toLowerCase());
      return hay.includes(qNorm);
    });
  }

  function renderAdminUsersRowsHtml(users) {
    const esc = B().escapeHtml;
    const me = authState.user ? authState.user.username : '';
    if (!users.length) {
      return '<tr><td colspan="6" style="text-align:center;color:var(--ui-text-muted);padding:18px;">Không tìm thấy tài khoản nào khớp từ khóa.</td></tr>';
    }
    return users
      .map(
        (u) => `
      <tr>
        <td><strong>${esc(u.displayName)}</strong><br/><small>@${esc(u.username)} • SBD: ${esc(u.sbd || '—')}</small></td>
        <td><span class="badge ${u.role === 'admin' ? 'badge-crimson' : 'badge-navy'}">${u.role === 'admin' ? 'ADMIN' : 'THÍ SINH'}</span></td>
        <td><span class="badge ${u.status === 'locked' ? 'badge-gold' : 'badge-emerald'}">${u.status === 'locked' ? 'Đã khóa' : 'Hoạt động'}</span></td>
        <td>${u.examCount} bài • TB: ${u.avgMcq.toFixed(1)}đ<br/><small>${u.hasActiveDraft ? `Đang thi: ${esc(u.activeDraftCode)}` : `${u.essayCount} bài tự luận`}</small></td>
        <td>${u.activeSessionsCount} phiên<br/><small>${u.lastSyncAt ? new Date(u.lastSyncAt).toLocaleString('vi-VN') : 'Chưa đồng bộ'}</small></td>
        <td>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" data-adm-detail="${esc(u.username)}">Xem</button>
            ${
              u.username !== me
                ? `<button class="btn btn-outline btn-sm" data-adm-role="${esc(u.username)}" data-next-role="${u.role === 'admin' ? 'user' : 'admin'}">${u.role === 'admin' ? 'Hạ User' : 'Lên Admin'}</button>
                   <button class="btn btn-outline btn-sm" data-adm-lock="${esc(u.username)}" data-next-status="${u.status === 'locked' ? 'active' : 'locked'}">${u.status === 'locked' ? 'Mở khóa' : 'Khóa'}</button>`
                : ''
            }
            <button class="btn btn-outline btn-sm" data-adm-resetpw="${esc(u.username)}">Đổi MK</button>
            <button class="btn btn-outline btn-sm" data-adm-revoke="${esc(u.username)}">Ngắt phiên</button>
            ${u.username !== 'admin' && u.username !== me ? `<button class="btn btn-outline-danger btn-sm" data-adm-del="${esc(u.username)}">Xóa</button>` : ''}
          </div>
        </td>
      </tr>`
      )
      .join('');
  }

  async function loadAndRenderAdmin(forceFetch) {
    if (!isAdmin()) {
      B().showToast('Bạn không có quyền truy cập trang Quản trị (Admin).');
      B().switchView('home');
      return;
    }
    const stage = $('admin-stage');
    if (!stage) return;

    document.querySelectorAll('#admin-tabs [data-admin-tab]').forEach((t) => {
      t.classList.toggle('active', t.dataset.adminTab === authState.adminTab);
    });

    if (forceFetch || !authState.adminData) {
      stage.innerHTML = '<div class="panel" style="text-align:center;">Đang tải dữ liệu quản trị từ máy chủ...</div>';
      try {
        const res = await apiFetch('/api/admin', { method: 'GET' });
        authState.adminData = res;
      } catch (err) {
        stage.innerHTML = `<div class="panel" style="color:var(--ui-crimson-ink);">Lỗi tải dữ liệu Admin: ${B().escapeHtml(err.message)}</div>`;
        return;
      }
    }

    const d = authState.adminData;
    const esc = B().escapeHtml;

    if (authState.adminTab === 'overview') {
      const subsHtml = (d.recentSubmissions || []).length
        ? `<div class="admin-table-wrap"><table class="admin-table">
            <thead><tr><th>Thí sinh</th><th>SBD</th><th>Mã đề</th><th>Trắc nghiệm</th><th>Tự luận</th><th>Thời gian</th></tr></thead>
            <tbody>
              ${d.recentSubmissions
                .map(
                  (s) => `
                <tr>
                  <td><strong>${esc(s.displayName)}</strong><br/><small>@${esc(s.username)}</small></td>
                  <td><code>${esc(s.sbd || '—')}</code></td>
                  <td><span class="badge badge-navy">${esc(s.examCode)}</span></td>
                  <td><strong>${Number(s.mcqScore).toFixed(2)}/70đ</strong> (${s.mcqCorrect}/${s.mcqTotal})</td>
                  <td>${s.essayWordCount} từ</td>
                  <td>${new Date(s.completedAt).toLocaleString('vi-VN')}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table></div>`
        : '<p style="color:var(--ui-text-muted);">Chưa có bài thi nào được nộp từ các tài khoản.</p>';

      const logsHtml = (d.auditLogs || []).length
        ? `<ul style="margin:0;padding-left:18px;font-size:13px;display:grid;gap:6px;">
            ${d.auditLogs
              .slice(0, 20)
              .map(
                (l) => `<li><code>${new Date(l.ts).toLocaleString('vi-VN')}</code> • <strong>${esc(l.actor)}</strong> → <strong>${esc(l.action)}</strong> (${esc(l.target)}): ${esc(l.detail)}</li>`
              )
              .join('')}
          </ul>`
        : '<p style="color:var(--ui-text-muted);">Chưa có nhật ký quản trị.</p>';

      stage.innerHTML = `
        <div class="study-stats-strip">
          <div class="study-stat-card"><span>Tổng tài khoản</span><strong>${d.stats.totalUsers}</strong><small>${d.stats.adminCount} Admin • ${d.stats.totalUsers - d.stats.adminCount} Thí sinh</small></div>
          <div class="study-stat-card is-emerald"><span>Phiên thiết bị 24h</span><strong>${d.stats.activeSessionsTotal}</strong><small>Đang kết nối đồng bộ</small></div>
          <div class="study-stat-card is-crimson"><span>Tổng bài thi đã nộp</span><strong>${d.stats.totalExamsSubmitted}</strong><small>Tất cả tài khoản</small></div>
          <div class="study-stat-card is-gold"><span>Điểm TB Trắc nghiệm</span><strong>${d.stats.systemAvgMcq.toFixed(1)}đ</strong><small>Thang 70 điểm</small></div>
        </div>
        <div class="panel" style="margin-bottom:18px;">
          <div class="section-heading" style="margin-bottom:10px;">
            <h3 style="margin:0;">📋 Bài thi mới nộp toàn hệ thống</h3>
            <button type="button" id="btn-adm-export-csv" class="btn btn-outline btn-sm">⬇ Xuất bảng điểm CSV</button>
          </div>
          ${subsHtml}
        </div>
        <div class="panel">
          <h3 style="margin-top:0;">📜 Nhật ký hoạt động &amp; Phân quyền</h3>
          ${logsHtml}
        </div>
      `;
      return;
    }

    if (authState.adminTab === 'users') {
      const users = getFilteredAdminUsers(d);

      stage.innerHTML = `
        <div class="panel" style="margin-bottom:18px;">
          <h3 style="margin-top:0;">➕ Tạo tài khoản mới &amp; Phân quyền</h3>
          <div class="calculator-grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));">
            <div class="calc-field"><label>Tên đăng nhập</label><input type="text" id="adm-new-user" placeholder="thisinh02" /></div>
            <div class="calc-field"><label>Mật khẩu</label><input type="text" id="adm-new-pass" placeholder="≥6 ký tự" /></div>
            <div class="calc-field"><label>Họ tên</label><input type="text" id="adm-new-name" placeholder="TRẦN VĂN B" /></div>
            <div class="calc-field"><label>Số báo danh</label><input type="text" id="adm-new-sbd" placeholder="BCA260501" /></div>
            <div class="calc-field"><label>Phân quyền</label>
              <select id="adm-new-role"><option value="user">Thí sinh (user)</option><option value="admin">Quản trị (admin)</option></select>
            </div>
          </div>
          <button type="button" id="btn-adm-create-user" class="btn btn-primary btn-sm" style="margin-top:12px;">Tạo tài khoản</button>
        </div>

        <div class="panel">
          <div class="section-heading" style="margin-bottom:12px;">
            <h3 style="margin:0;">👥 Danh sách tài khoản (<span id="adm-users-count">${users.length}</span>)</h3>
            <input type="text" id="adm-user-search" class="exam-search-input" style="max-width:300px;" value="${esc(authState.adminUserQuery)}" placeholder="Tìm username, họ tên, SBD..." />
          </div>
          <div class="admin-table-wrap">
            <table class="admin-table">
              <thead><tr><th>Tài khoản</th><th>Vai trò</th><th>Trạng thái</th><th>Tiến độ</th><th>Phiên ĐB</th><th>Thao tác</th></tr></thead>
              <tbody id="adm-users-tbody">
                ${renderAdminUsersRowsHtml(users)}
              </tbody>
            </table>
          </div>
        </div>
      `;
      return;
    }

    if (authState.adminTab === 'exams') {
      const essays = window.CA4_ESSAY_BANK || [];
      const essayOptions = essays
        .slice(0, 80)
        .map((es, idx) => `<option value="${idx}">#${idx + 1}: ${esc(es.title.slice(0, 75))}</option>`)
        .join('');

      stage.innerHTML = `
        <div class="panel" style="margin-bottom:18px;">
          <h3 style="margin-top:0;">📝 Tạo &amp; Công bố Đề thi tùy chỉnh cho Thí sinh</h3>
          <div class="calculator-grid" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr));">
            <div class="calc-field"><label>Mã đề</label><input type="text" id="adm-ex-code" placeholder="CA4-VIP-01" /></div>
            <div class="calc-field"><label>Tên đề thi</label><input type="text" id="adm-ex-title" placeholder="Đề kiểm tra tuần 1" /></div>
            <div class="calc-field"><label>Chủ đề Tự luận</label><select id="adm-ex-essay">${essayOptions}</select></div>
            <div class="calc-field"><label>Thời gian TL / TN (phút)</label>
              <div style="display:flex;gap:6px;">
                <input type="number" id="adm-ex-emin" value="60" min="15" max="120" />
                <input type="number" id="adm-ex-mmin" value="90" min="15" max="120" />
              </div>
            </div>
          </div>
          <div style="margin-top:10px;display:flex;gap:14px;align-items:center;flex-wrap:wrap;">
            <input type="text" id="adm-ex-note" class="exam-search-input" placeholder="Ghi chú hướng dẫn cho thí sinh..." />
            <label style="display:flex;align-items:center;gap:6px;font-size:13.5px;font-weight:600;">
              <input type="checkbox" id="adm-ex-mcqonly" /> Chỉ thi Trắc nghiệm
            </label>
            <button type="button" id="btn-adm-save-exam" class="btn btn-primary">Công bố đề thi</button>
          </div>
        </div>

        <div class="panel">
          <h3 style="margin-top:0;">Danh sách đề thi đã công bố (${(d.customExams || []).length})</h3>
          ${
            (d.customExams || []).length
              ? `<div class="cards-grid">${d.customExams
                  .map(
                    (ex) => `
                  <article class="exam-card">
                    <div>
                      <div class="exam-card-top">
                        <span class="badge badge-crimson">${esc(ex.code)}</span>
                        <span class="time-hint">${ex.mcqOnly ? 'Chỉ TN' : `${ex.essayMinutes}p + ${ex.mcqMinutes}p`}</span>
                      </div>
                      <h3>${esc(ex.title)}</h3>
                      <p>${esc(ex.note || '')}</p>
                    </div>
                    <button class="btn btn-outline-danger btn-sm" data-adm-delexam="${esc(ex.id)}">Xóa đề này</button>
                  </article>`
                  )
                  .join('')}</div>`
              : '<p style="color:var(--ui-text-muted);">Chưa có đề thi tùy chỉnh nào.</p>'
          }
        </div>
      `;
      return;
    }

    if (authState.adminTab === 'config') {
      const cfg = d.config || {};
      stage.innerHTML = `
        <div class="panel">
          <h3 style="margin-top:0;">⚙ Cấu hình hệ thống &amp; Thông báo toàn trang</h3>
          <div style="display:grid;gap:14px;">
            <div class="form-field">
              <label for="adm-cfg-ann">Nội dung thông báo hiển thị trên Trang chủ</label>
              <textarea id="adm-cfg-ann" rows="3" style="width:100%;padding:10px;border-radius:8px;border:1.5px solid var(--slate-300);">${esc(cfg.announcement || '')}</textarea>
            </div>
            <div class="form-row-2">
              <div class="form-field">
                <label for="adm-cfg-type">Kiểu thông báo</label>
                <select id="adm-cfg-type">
                  <option value="info" ${cfg.announcementType === 'info' ? 'selected' : ''}>Xanh dương (Thông tin)</option>
                  <option value="warning" ${cfg.announcementType === 'warning' ? 'selected' : ''}>Vàng (Nhắc nhở)</option>
                  <option value="danger" ${cfg.announcementType === 'danger' ? 'selected' : ''}>Đỏ (Khẩn cấp)</option>
                </select>
              </div>
            </div>
            <div class="form-field">
              <label for="adm-cfg-google-cid">Google OAuth Client ID (bật Đồng bộ Google Drive cho toàn bộ thí sinh)</label>
              <input type="text" id="adm-cfg-google-cid" value="${esc(cfg.googleClientId || '')}" placeholder="1234567890-abcdef.apps.googleusercontent.com" />
              <small style="color:var(--ui-text-muted);font-size:12px;">Để trống nếu chưa cấu hình. Thí sinh vẫn có thể tự nhập Client ID cá nhân trong mục Đồng bộ Google.</small>
            </div>
            <div class="info-notice-box" style="margin:0;font-size:13px;">
              <strong>Chính sách cấp tài khoản:</strong> Hệ thống đã khóa tự đăng ký. Tài khoản thí sinh mới chỉ được tạo trực tiếp từ tài khoản Quản trị viên (tab <em>Tài khoản &amp; Phân quyền</em>).
            </div>
            <label style="display:flex;align-items:center;gap:8px;font-weight:600;cursor:pointer;">
              <input type="checkbox" id="adm-cfg-strict" ${cfg.defaultStrictMode !== false ? 'checked' : ''} />
              Mặc định bật Chế độ thi chuẩn BCA (khóa Phần I khi sang Phần II)
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-weight:600;cursor:pointer;color:var(--ui-crimson-ink);">
              <input type="checkbox" id="adm-cfg-maint" ${cfg.maintenanceMode ? 'checked' : ''} />
              Bật chế độ Bảo trì (hiển thị cảnh báo bảo trì cho người dùng)
            </label>
            <div>
              <button type="button" id="btn-adm-save-config" class="btn btn-primary">Lưu cấu hình hệ thống</button>
            </div>
          </div>
        </div>
      `;
    }
  }

  // ==================== EVENT BINDINGS ====================
  function bindAuthSyncEvents() {
    document.addEventListener('click', async (e) => {
      if (
        e.target.closest('#btn-bar-google-sync') ||
        e.target.closest('#btn-modal-google-sync') ||
        e.target.closest('#btn-portal-google-sync') ||
        e.target.closest('#btn-bar-google-manage') ||
        e.target.closest('#btn-portal-google-manage')
      ) {
        if (window.CA4_GOOGLE_SYNC) {
          if (e.target.closest('#btn-modal-google-sync') || e.target.closest('#btn-portal-google-sync') || e.target.closest('#btn-portal-google-manage')) {
            B().hideModal();
          }
          window.CA4_GOOGLE_SYNC.openModal();
        }
        return;
      }
      if (e.target.closest('#btn-bar-google-sync-now') || e.target.closest('#btn-portal-google-now')) {
        if (window.CA4_GOOGLE_SYNC) {
          if (e.target.closest('#btn-portal-google-now')) B().hideModal();
          window.CA4_GOOGLE_SYNC.syncNow({ silent: false, interactive: true });
        }
        return;
      }
      if (e.target.closest('#btn-account-portal')) {
        if (!authState.user && window.CA4_GOOGLE_SYNC && window.CA4_GOOGLE_SYNC.isConnected()) {
          window.CA4_GOOGLE_SYNC.openModal();
          return;
        }
        openAccountPortalModal();
        return;
      }
      if (e.target.closest('#btn-bar-login') || e.target.closest('#btn-manage-sessions')) {
        openAccountPortalModal();
        return;
      }

      if (e.target.closest('#btn-sync-now')) {
        await pushCloudSync(false);
        return;
      }

      if (e.target.closest('#btn-adm-export-csv')) {
        exportAdminCsv();
        return;
      }

      if (e.target.closest('#btn-admin-refresh')) {
        await loadAndRenderAdmin(true);
        B().showToast('Đã làm mới dữ liệu quản trị.');
        return;
      }

      const adminTabBtn = e.target.closest('#admin-tabs [data-admin-tab]');
      if (adminTabBtn) {
        authState.adminTab = adminTabBtn.dataset.adminTab;
        loadAndRenderAdmin(false);
        return;
      }

      if (e.target.closest('#btn-adm-create-user')) {
        try {
          await apiFetch('/api/admin', {
            method: 'POST',
            body: JSON.stringify({
              action: 'create_user',
              username: $('adm-new-user').value,
              password: $('adm-new-pass').value,
              displayName: $('adm-new-name').value,
              sbd: $('adm-new-sbd').value,
              role: $('adm-new-role').value
            })
          });
          B().showToast('Đã tạo tài khoản thành công.');
          await loadAndRenderAdmin(true);
        } catch (err) {
          B().showToast(err.message);
        }
        return;
      }

      const roleBtn = e.target.closest('[data-adm-role]');
      if (roleBtn) {
        try {
          await apiFetch('/api/admin', {
            method: 'POST',
            body: JSON.stringify({ action: 'update_user', username: roleBtn.dataset.admRole, role: roleBtn.dataset.nextRole })
          });
          B().showToast('Đã cập nhật quyền tài khoản.');
          await loadAndRenderAdmin(true);
        } catch (err) {
          B().showToast(err.message);
        }
        return;
      }

      const lockBtn = e.target.closest('[data-adm-lock]');
      if (lockBtn) {
        try {
          await apiFetch('/api/admin', {
            method: 'POST',
            body: JSON.stringify({ action: 'update_user', username: lockBtn.dataset.admLock, status: lockBtn.dataset.nextStatus })
          });
          B().showToast('Đã cập nhật trạng thái tài khoản.');
          await loadAndRenderAdmin(true);
        } catch (err) {
          B().showToast(err.message);
        }
        return;
      }

      const resetBtn = e.target.closest('[data-adm-resetpw]');
      if (resetBtn) {
        const uname = resetBtn.dataset.admResetpw;
        B().showModal(
          `Đặt lại mật khẩu cho @${uname}`,
          `<div class="form-field"><label>Mật khẩu mới (≥6 ký tự)</label><input type="text" id="adm-reset-pw-val" placeholder="Nhập mật khẩu mới..." /></div>`,
          [
            { label: 'Hủy', className: 'btn btn-outline' },
            {
              label: 'Xác nhận đổi',
              className: 'btn btn-primary',
              onClick: async () => {
                try {
                  await apiFetch('/api/admin', {
                    method: 'POST',
                    body: JSON.stringify({ action: 'update_user', username: uname, newPassword: $('adm-reset-pw-val').value })
                  });
                  B().showToast(`Đã đặt lại mật khẩu cho @${uname}.`);
                  await loadAndRenderAdmin(true);
                } catch (err) {
                  B().showToast(err.message);
                }
              }
            }
          ]
        );
        return;
      }

      const revokeBtn = e.target.closest('[data-adm-revoke]');
      if (revokeBtn) {
        try {
          await apiFetch('/api/admin', {
            method: 'POST',
            body: JSON.stringify({ action: 'revoke_user_session', username: revokeBtn.dataset.admRevoke })
          });
          B().showToast('Đã thu hồi toàn bộ phiên làm việc của tài khoản.');
          await loadAndRenderAdmin(true);
        } catch (err) {
          B().showToast(err.message);
        }
        return;
      }

      const delBtn = e.target.closest('[data-adm-del]');
      if (delBtn) {
        const uname = delBtn.dataset.admDel;
        B().showModal('Xác nhận xóa tài khoản?', `<p>Xóa vĩnh viễn tài khoản <strong>@${B().escapeHtml(uname)}</strong> và toàn bộ dữ liệu thi?</p>`, [
          { label: 'Hủy', className: 'btn btn-outline' },
          {
            label: 'Xóa vĩnh viễn',
            className: 'btn btn-danger',
            onClick: async () => {
              try {
                await apiFetch('/api/admin', { method: 'POST', body: JSON.stringify({ action: 'delete_user', username: uname }) });
                B().showToast(`Đã xóa tài khoản @${uname}.`);
                await loadAndRenderAdmin(true);
              } catch (err) {
                B().showToast(err.message);
              }
            }
          }
        ]);
        return;
      }

      const detailBtn = e.target.closest('[data-adm-detail]');
      if (detailBtn) {
        const uname = detailBtn.dataset.admDetail;
        try {
          const res = await apiFetch('/api/admin?view=user_detail&username=' + encodeURIComponent(uname), { method: 'GET' });
          const esc = B().escapeHtml;
          const exams = (res.data && res.data.fullExams) || [];
          const essays = (res.data && res.data.savedEssays) || [];
          const html = `
            <div style="display:grid;gap:12px;">
              <div class="essay-solution-section" style="margin:0;">
                <strong>${esc(res.user.displayName)} (@${esc(res.user.username)})</strong> • SBD: <code>${esc(res.user.sbd)}</code> • ${esc(res.user.school)}
                <div style="font-size:13px;color:var(--ui-text-secondary);margin-top:4px;">Đã nộp: <strong>${exams.length}</strong> đề thi • Đã lưu: <strong>${essays.length}</strong> bài tự luận</div>
              </div>
              <div class="essay-solution-section" style="margin:0;">
                <h4>Lịch sử nộp bài gần nhất</h4>
                ${
                  exams.length
                    ? exams
                        .slice(0, 12)
                        .map(
                          (ex) => `<div style="padding:8px 0;border-bottom:1px dashed var(--slate-200);font-size:13px;">
                            <div><strong>${esc(ex.examCode)}</strong> — ${Number(ex.mcqScore).toFixed(2)}/70đ (${ex.mcqCorrect}/${ex.mcqTotal}) • Tự luận: ${ex.essayWordCount} từ • <span class="time-hint">${new Date(ex.completedAt).toLocaleString('vi-VN')}</span></div>
                            ${ex.essayText ? `<details style="margin-top:4px;"><summary style="cursor:pointer;color:var(--ui-link-ink);font-weight:600;">Xem bài tự luận trong đề (${ex.essayWordCount} từ)</summary><div class="essay-submitted-text" style="margin-top:6px;max-height:180px;">${esc(ex.essayText)}</div></details>` : ''}
                          </div>`
                        )
                        .join('')
                    : '<p style="margin:0;color:var(--ui-text-muted);">Chưa có bài thi đã nộp.</p>'
                }
              </div>
              <div class="essay-solution-section" style="margin:0;">
                <h4>Bài tự luận độc lập đã lưu (${essays.length})</h4>
                ${
                  essays.length
                    ? essays
                        .slice(0, 12)
                        .map(
                          (es) => `<div style="padding:8px 0;border-bottom:1px dashed var(--slate-200);font-size:13px;">
                            <div><strong>${esc(es.title || `Đề tự luận #${(es.essayIdx || 0) + 1}`)}</strong> — ${es.wordCount || 0} từ • <span class="time-hint">${es.updatedAt ? new Date(es.updatedAt).toLocaleString('vi-VN') : ''}</span></div>
                            ${es.text ? `<details style="margin-top:4px;"><summary style="cursor:pointer;color:var(--ui-link-ink);font-weight:600;">Đọc nội dung bài viết</summary><div class="essay-submitted-text" style="margin-top:6px;max-height:180px;">${esc(es.text)}</div></details>` : ''}
                          </div>`
                        )
                        .join('')
                    : '<p style="margin:0;color:var(--ui-text-muted);">Chưa có bài tự luận độc lập.</p>'
                }
              </div>
            </div>
          `;
          B().showModal(`Hồ sơ & Lịch sử học tập: @${uname}`, html, [{ label: 'Đóng', className: 'btn btn-primary' }], true);
        } catch (err) {
          B().showToast(err.message);
        }
        return;
      }

      if (e.target.closest('#btn-adm-save-exam')) {
        try {
          const res = await apiFetch('/api/admin', {
            method: 'POST',
            body: JSON.stringify({
              action: 'save_custom_exam',
              exam: {
                code: $('adm-ex-code').value,
                title: $('adm-ex-title').value,
                essayIdx: Number($('adm-ex-essay').value) || 0,
                essayMinutes: Number($('adm-ex-emin').value) || 60,
                mcqMinutes: Number($('adm-ex-mmin').value) || 90,
                mcqOnly: Boolean($('adm-ex-mcqonly').checked),
                note: $('adm-ex-note').value
              }
            })
          });
          authState.customExams = res.customExams || [];
          renderCustomExamsBanner();
          B().showToast('Đã công bố đề thi mới lên Trang chủ!');
          await loadAndRenderAdmin(true);
        } catch (err) {
          B().showToast(err.message);
        }
        return;
      }

      const delExBtn = e.target.closest('[data-adm-delexam]');
      if (delExBtn) {
        try {
          const res = await apiFetch('/api/admin', {
            method: 'POST',
            body: JSON.stringify({ action: 'delete_custom_exam', id: delExBtn.dataset.admDelexam })
          });
          authState.customExams = res.customExams || [];
          renderCustomExamsBanner();
          await loadAndRenderAdmin(true);
        } catch (err) {
          B().showToast(err.message);
        }
        return;
      }

      if (e.target.closest('#btn-adm-save-config')) {
        try {
          const res = await apiFetch('/api/admin', {
            method: 'POST',
            body: JSON.stringify({
              action: 'update_config',
              announcement: $('adm-cfg-ann').value,
              announcementType: $('adm-cfg-type').value,
              allowRegistration: false,
              defaultStrictMode: $('adm-cfg-strict').checked,
              maintenanceMode: $('adm-cfg-maint').checked,
              googleClientId: $('adm-cfg-google-cid') ? $('adm-cfg-google-cid').value.trim() : undefined
            })
          });
          authState.systemConfig = res.config;
          window.CA4_BOOTSTRAP_CONFIG = authState.systemConfig;
          renderAnnouncementBanner();
          B().showToast('Đã lưu & phát hành cấu hình hệ thống!');
          await loadAndRenderAdmin(true);
        } catch (err) {
          B().showToast(err.message);
        }
      }
    });

    document.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'adm-user-search') {
        authState.adminUserQuery = e.target.value;
        const tbody = $('adm-users-tbody');
        const cntEl = $('adm-users-count');
        if (tbody && authState.adminData) {
          const filtered = getFilteredAdminUsers(authState.adminData);
          tbody.innerHTML = renderAdminUsersRowsHtml(filtered);
          if (cntEl) cntEl.textContent = String(filtered.length);
        } else {
          loadAndRenderAdmin(false);
        }
      }
    });

    // Guard maintenance mode for non-admins when starting exams
    document.addEventListener(
      'click',
      (e) => {
        if (authState.systemConfig && authState.systemConfig.maintenanceMode && !isAdmin()) {
          const startBtn = e.target.closest('[data-start-exam], #btn-random-exam, #btn-hero-quick-exam, #btn-quick-exam-toolbar');
          if (startBtn) {
            e.preventDefault();
            e.stopPropagation();
            B().showToast('Hệ thống đang bảo trì theo cài đặt của Quản trị viên. Vui lòng quay lại sau.');
          }
        }
      },
      true
    );

    // Listen to local state changes for instant cross-tab + cloud sync
    document.addEventListener('ca4:view-changed', (e) => {
      const vn = e.detail && e.detail.viewName;
      if (vn === 'admin') {
        loadAndRenderAdmin(true);
      } else if (vn === 'home') {
        renderSyncStatusBar();
        renderCustomExamsBanner();
      }
    });

    document.addEventListener('ca4:draft-saved', () => scheduleCloudSync('draft'));
    document.addEventListener('ca4:draft-cleared', () => {
      localStorage.setItem(STORAGE_DRAFT_CLEARED_KEY, String(Date.now()));
      scheduleCloudSync('draft');
    });
    document.addEventListener('ca4:exam-submitted', () => {
      setDirtyFlag(true);
      broadcastMessage('local_updated', { source: 'exam' });
      if (authState.token) {
        pushCloudSync(true).then(() => loadBootstrap());
      }
    });
    document.addEventListener('ca4:essay-saved', () => scheduleCloudSync('essay'));
    document.addEventListener('ca4:topic-answered', () => scheduleCloudSync('topic'));
    document.addEventListener('ca4:study-updated', (e) => {
      const detail = (e && e.detail) || {};
      const src = detail.source;
      if (src === 'prefs' || src === 'theme') {
        localStorage.setItem(STORAGE_PREFS_TS_KEY, String(Date.now()));
      }
      if (detail.immediate) {
        setDirtyFlag(true);
        broadcastMessage('local_updated', { source: src || 'study' });
        if (authState.token) {
          pushCloudSync(true);
        }
        return;
      }
      scheduleCloudSync(src || 'study');
    });

    window.addEventListener('storage', (e) => {
      if (!e.key) return;
      if (e.key === STORAGE_TOKEN_KEY || e.key === STORAGE_USER_KEY) {
        loadStoredAuth();
        renderAuthUI();
        if (authState.token) pullCloudSync(true);
        else refreshVisibleViews();
      } else if (USER_SCOPED_STORAGE_KEYS.includes(e.key) || e.key === 'ca4_theme_v1') {
        invalidateCachesSafe();
        loadCandidateSafe();
        updateBadgeSafe();
        if (e.key === 'ca4_theme_v1') applyLivePrefsFromStorage();
        if (e.key === 'ca4_active_draft_v1') handleRemoteDraftUpdate();
        refreshVisibleViews();
      }
    });

    let lastLegacyPullAt = 0;
    const throttledLegacyPull = () => {
      if (!authState.token) return;
      if (Date.now() - lastLegacyPullAt < 20000) return;
      lastLegacyPullAt = Date.now();
      pullCloudSync(true);
    };

    document.addEventListener('ca4:google-sync-changed', () => {
      renderAuthUI();
    });

    document.addEventListener('ca4:data-synced', (e) => {
      if (e.detail && e.detail.source === 'google-drive') {
        refreshVisibleViews();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && authState.token) {
        throttledLegacyPull();
      }
    });

    window.addEventListener('focus', () => {
      if (authState.token) throttledLegacyPull();
    });

    const updateNetworkBanner = () => {
      const banner = $('network-status-banner');
      const isOnline = navigator.onLine !== false;
      if (banner) banner.classList.toggle('hidden', isOnline);
      if (!isOnline) {
        authState.syncStatus = 'offline';
        renderAuthUI();
      }
    };
    updateNetworkBanner();

    window.addEventListener('offline', () => {
      updateNetworkBanner();
    });

    window.addEventListener('online', () => {
      updateNetworkBanner();
      if (!authState.token) return;
      if (authState.syncDirty) pushCloudSync(true);
      else pullCloudSync(true);
    });

    window.addEventListener('pagehide', () => {
      if (authState.token && authState.syncDirty) {
        pushCloudSync(true, true);
      }
    });
  }

  async function bootAuthSync() {
    if (!B()) return;
    installCustomExamResolver();
    loadStoredAuth();
    initBroadcastChannel();
    renderAuthUI();
    bindAuthSyncEvents();

    if (navigator.onLine === false) {
      authState.syncStatus = 'offline';
      renderAuthUI();
      return;
    }

    await detectLocalApiBase();
    await loadBootstrap();

    if (authState.token) {
      await pullCloudSync(true);
    }

    if (periodicTimer) clearInterval(periodicTimer);
    periodicTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false && authState.token) {
        pullCloudSync(true);
      }
    }, 60000);
  }

  if (window.CA4_BRIDGE) {
    bootAuthSync();
  } else {
    document.addEventListener('ca4:ready', bootAuthSync, { once: true });
  }
})();
