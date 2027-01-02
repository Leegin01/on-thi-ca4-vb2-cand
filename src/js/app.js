(function () {
  'use strict';

  const STORAGE_HISTORY_KEY = 'ca4_exam_history_v1';
  const STORAGE_DRAFT_KEY = 'ca4_active_draft_v1';
  const STORAGE_CANDIDATE_KEY = 'ca4_candidate_profile_v1';
  const STORAGE_SAVED_ESSAYS_KEY = 'ca4_saved_essays_v1';
  const STORAGE_TOPIC_PROGRESS_KEY = 'ca4_topic_progress_v1';
  const STORAGE_DELETED_EXAMS_KEY = 'ca4_deleted_exams_v1';
  const STORAGE_DELETED_ESSAYS_KEY = 'ca4_deleted_essays_v1';
  const STORAGE_HISTORY_CLEARED_KEY = 'ca4_history_cleared_at_v1';
  const STORAGE_SEEN_BANK_KEY = 'ca4_seen_bank_v1';
  const STORAGE_TOPIC_RESET_KEY = 'ca4_topic_reset_at_v1';
  const EXAMS_PER_PAGE = 12;

  function emitCA4Event(name, detail) {
    try {
      document.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
    } catch (e) {
      // Ignore
    }
  }

  const state = {
    currentView: 'home',
    strictMode: true,
    searchQuery: '',
    examStatusFilter: 'disjoint',
    currentPage: 1,
    essayBankQuery: '',
    essayStatusFilter: 'all',
    essayBankPage: 1,
    essayTopicFilter: 'all',
    historyQuery: '',
    historyFilter: 'all',
    pendingExamId: null,
    pendingGeneratedExam: null,
    pendingUseRandom: true,
    candidate: {
      name: 'NGUYỄN VĂN AN',
      sbd: 'BCA260418',
      room: 'P.04 - Máy 18',
      school: 'Học viện An ninh nhân dân'
    },
    fontSizePx: 15,
    // Active full exam state
    activeExam: null,
    examPhase: 'idle', // 'essay' | 'mcq' | 'result' | 'essay-practice'
    essayText: '',
    essayWordCount: 0,
    essaySubmitted: false,
    essayLocked: false,
    essayElapsedSeconds: 0,
    mcqElapsedSeconds: 0,
    answers: {}, // { [questionId]: number | string }
    flagged: {}, // { [questionId]: boolean }
    eliminated: {}, // { [questionId]: number[] }
    autoAdvance: false,
    currentQuestionIndex: 0, // 0..59
    mcqFilter: 'all', // 'all' | 'single' | 'group' | 'short' | 'unanswered' | 'flagged'
    remainingSeconds: 60 * 60,
    timerInterval: null,
    startedAt: null,
    // Topic quiz state
    topicQuiz: null
  };

  // ==================== HELPERS ====================
  function $(id) {
    return document.getElementById(id);
  }

  function copyTextSafe(text, successMsg) {
    const val = String(text || '');
    const doneMsg = successMsg || 'Đã sao chép vào bộ nhớ tạm.';
    const fallbackCopy = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = val;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        ta.style.left = '-9999px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ta.setSelectionRange(0, val.length);
        const ok = document.execCommand && document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) {
          showToast(doneMsg);
        } else {
          showToast('Không thể sao chép tự động trên trình duyệt này.');
        }
      } catch {
        showToast('Không thể truy cập Clipboard trên trình duyệt này.');
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(val).then(() => showToast(doneMsg)).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  }

  function showToast(msg) {
    const container = $('toast-container');
    if (!container) return;
    while (container.children.length >= 3) {
      container.removeChild(container.firstElementChild);
    }
    const item = document.createElement('div');
    item.className = 'toast-item';
    item.textContent = msg;
    container.appendChild(item);
    setTimeout(() => {
      item.classList.add('is-leaving');
      setTimeout(() => {
        if (item.parentNode) item.parentNode.removeChild(item);
      }, 200);
    }, 2600);
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const _nonAsciiStripRe = /[^\x00-\x7f]/;
  function stripVietnameseAccents(str) {
    const s = String(str || '');
    if (!s || !_nonAsciiStripRe.test(s)) return s;
    return s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D');
  }

  function normalizeShortAnswer(str) {
    return String(str || '')
      .normalize('NFC')
      .trim()
      .toLowerCase()
      .replace(/^[“”"'`«»]+|[“”"'`«»]+$/g, '')
      .replace(/\s*\/\s*/g, '/')
      .replace(/(\d)\s*-\s*(\d)/g, '$1-$2')
      .replace(/[.,;:!?]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeDateVariant(str) {
    const m = String(str || '').match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (!m) return '';
    return `${parseInt(m[1], 10)}/${parseInt(m[2], 10)}/${m[3]}`;
  }

  function isShortAnswerCorrect(question, userVal) {
    if (userVal == null) return false;
    const normUser = normalizeShortAnswer(userVal);
    if (!normUser) return false;
    const normUserNoAccent = stripVietnameseAccents(normUser);
    const normUserDate = normalizeDateVariant(normUser);
    const normUserDecDot = /^(\d+)[.,](\d+)(\s*(?:m|met|%))?$/.test(normUserNoAccent)
      ? normUserNoAccent.replace(/^(\d+)[.,](\d+)\s*/, '$1.$2')
      : '';
    return (question.acceptedAnswers || []).some((acc) => {
      const normAcc = normalizeShortAnswer(acc);
      if (!normAcc) return false;
      const normAccNoAccent = stripVietnameseAccents(normAcc);
      if (normUser === normAcc || normUserNoAccent === normAccNoAccent) return true;
      if (normUserDate && normUserDate === normalizeDateVariant(normAcc)) return true;
      if (normUserDecDot && /^(\d+)[.,](\d+)(\s*(?:m|met|%))?$/.test(normAccNoAccent)) {
        const normAccDecDot = normAccNoAccent.replace(/^(\d+)[.,](\d+)\s*/, '$1.$2');
        if (normUserDecDot === normAccDecDot) return true;
      }
      return false;
    });
  }

  /**
   * Đếm số từ tiếng Việt chính xác: tách theo khoảng trắng/xuống dòng,
   * loại bỏ token chỉ chứa dấu câu đứng riêng.
   */
  function countVietnameseWords(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return 0;
    const tokens = trimmed.split(/\s+/);
    let count = 0;
    for (let i = 0; i < tokens.length; i++) {
      if (/[\p{L}\p{N}]/u.test(tokens[i])) {
        count++;
      }
    }
    return count;
  }

  function countParagraphs(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return 0;
    return trimmed
      .split(/\n+/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0).length;
  }

  function formatTimer(totalSec) {
    const s = Math.max(0, Math.floor(totalSec));
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
  }

  function loadCandidateProfile() {
    try {
      const raw = localStorage.getItem(STORAGE_CANDIDATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.name) state.candidate = Object.assign({}, state.candidate, parsed);
      }
    } catch (e) {
      // Ignore
    }
  }

  function saveCandidateProfile() {
    try {
      state.candidate.updatedAt = Date.now();
      localStorage.setItem(STORAGE_CANDIDATE_KEY, JSON.stringify(state.candidate));
      emitCA4Event('ca4:study-updated', { source: 'candidate' });
    } catch (e) {
      // Ignore
    }
  }

  let historyCache = null;
  let savedEssaysCache = null;
  let deletedExamsCache = null;
  let deletedEssaysCache = null;
  let topicProgressCache = null;
  let activeDraftCache = undefined;
  let unseenSetsCache = null;
  let unseenSetsCacheKey = '';
  let examSearchCache = null;
  let disjointSearchCache = null;

  function triggerHaptic(ms) {
    try {
      if (navigator && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms || 8);
      }
    } catch {
      // Ignore on unsupported browsers (iOS Safari)
    }
  }
  let essaySearchCache = null;
  let draftSaveTimer = null;
  let wordCounterRafId = null;
  let lastWordCounterText = null;

  function toMsSafe(v) {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim()) {
      const n = Number(v);
      if (Number.isFinite(n)) return n;
      const p = new Date(v).getTime();
      if (Number.isFinite(p)) return p;
    }
    return 0;
  }

  function getExamRecordKey(h) {
    if (!h || !h.completedAt || !h.examCode) return '';
    return `${h.completedAt}|${h.examCode}`;
  }

  function getHistoryClearedAt() {
    try {
      return Number(localStorage.getItem(STORAGE_HISTORY_CLEARED_KEY)) || 0;
    } catch (e) {
      return 0;
    }
  }

  function setHistoryClearedAt(ts) {
    const val = Math.max(0, Number(ts) || 0);
    try {
      if (val > 0) localStorage.setItem(STORAGE_HISTORY_CLEARED_KEY, String(val));
      else localStorage.removeItem(STORAGE_HISTORY_CLEARED_KEY);
    } catch (e) {
      // Ignore
    }
    return val;
  }

  function getDeletedExamsMap() {
    if (deletedExamsCache) return deletedExamsCache;
    try {
      const raw = localStorage.getItem(STORAGE_DELETED_EXAMS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      deletedExamsCache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (e) {
      deletedExamsCache = {};
    }
    return deletedExamsCache;
  }

  function persistDeletedExamsMap(map) {
    const now = Date.now();
    const ttl = 60 * 24 * 60 * 60 * 1000;
    const pruned = Object.entries(map || {})
      .filter(([k, v]) => k && Number(v) > 0 && now - Number(v) <= ttl)
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .slice(0, 300);
    deletedExamsCache = Object.fromEntries(pruned);
    try {
      if (pruned.length) localStorage.setItem(STORAGE_DELETED_EXAMS_KEY, JSON.stringify(deletedExamsCache));
      else localStorage.removeItem(STORAGE_DELETED_EXAMS_KEY);
    } catch (e) {
      // Ignore
    }
  }

  function getDeletedEssaysMap() {
    if (deletedEssaysCache) return deletedEssaysCache;
    try {
      const raw = localStorage.getItem(STORAGE_DELETED_ESSAYS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      deletedEssaysCache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (e) {
      deletedEssaysCache = {};
    }
    return deletedEssaysCache;
  }

  function persistDeletedEssaysMap(map) {
    const now = Date.now();
    const ttl = 60 * 24 * 60 * 60 * 1000;
    const pruned = Object.entries(map || {})
      .filter(([k, v]) => k && Number(v) > 0 && now - Number(v) <= ttl)
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .slice(0, 300);
    deletedEssaysCache = Object.fromEntries(pruned);
    try {
      if (pruned.length) localStorage.setItem(STORAGE_DELETED_ESSAYS_KEY, JSON.stringify(deletedEssaysCache));
      else localStorage.removeItem(STORAGE_DELETED_ESSAYS_KEY);
    } catch (e) {
      // Ignore
    }
  }

  function filterLiveExams(list) {
    const clearedAt = getHistoryClearedAt();
    const delMap = getDeletedExamsMap();
    return (Array.isArray(list) ? list : []).filter((h) => {
      if (!h || !h.examCode || !h.completedAt) return false;
      const effectiveTs = Math.max(toMsSafe(h.completedAt), Number(h.restoredAt) || 0);
      if (clearedAt > 0 && effectiveTs <= clearedAt) return false;
      const key = getExamRecordKey(h);
      const delTs = Number(delMap[key]) || 0;
      if (delTs > 0 && delTs >= effectiveTs) return false;
      return true;
    });
  }

  function filterLiveEssaysMap(map) {
    const clearedAt = getHistoryClearedAt();
    const delMap = getDeletedEssaysMap();
    const out = {};
    Object.keys(map || {}).forEach((k) => {
      const e = map[k];
      if (!e || typeof e.essayIdx !== 'number') return;
      const effectiveTs = Math.max(toMsSafe(e.updatedAt), Number(e.restoredAt) || 0);
      if (clearedAt > 0 && effectiveTs <= clearedAt) return;
      const delTs = Number(delMap[String(e.essayIdx)]) || 0;
      if (delTs > 0 && delTs >= effectiveTs) return;
      out[String(e.essayIdx)] = e;
    });
    return out;
  }

  function debounce(fn, waitMs) {
    let t = null;
    return function (...args) {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        t = null;
        fn.apply(this, args);
      }, waitMs);
    };
  }

  function getHistory() {
    if (historyCache) return historyCache;
    try {
      const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      historyCache = filterLiveExams(Array.isArray(parsed) ? parsed : []);
    } catch (e) {
      historyCache = [];
    }
    return historyCache;
  }

  function persistHistory(list) {
    const cleaned = filterLiveExams(Array.isArray(list) ? list.slice() : []);
    historyCache = cleaned;
    while (cleaned.length > 0) {
      try {
        localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(cleaned));
        break;
      } catch (e) {
        if (cleaned.length === 1) break;
        cleaned.pop();
      }
    }
    if (cleaned.length === 0) {
      try {
        localStorage.removeItem(STORAGE_HISTORY_KEY);
      } catch (e) {
        // Ignore
      }
    }
    updateHistoryCountBadge();
  }

  function saveHistoryItem(item) {
    const clearedAt = getHistoryClearedAt();
    const itemMs = toMsSafe(item.completedAt);
    if (itemMs <= clearedAt) {
      item.completedAt = new Date(Math.max(Date.now(), clearedAt + 1)).toISOString();
    }
    const key = getExamRecordKey(item);
    if (key) {
      const delMap = Object.assign({}, getDeletedExamsMap());
      if (delMap[key]) {
        delete delMap[key];
        persistDeletedExamsMap(delMap);
      }
    }
    const list = getHistory().slice();
    list.unshift(item);
    if (list.length > 150) list.length = 150;
    persistHistory(list);
  }

  function deleteHistoryRecord(keyOrIdx) {
    const cur = getHistory().slice();
    let idx = -1;
    if (typeof keyOrIdx === 'string' && keyOrIdx.includes('|')) {
      idx = cur.findIndex((h) => getExamRecordKey(h) === keyOrIdx);
    }
    if (idx < 0 && typeof keyOrIdx === 'number' && keyOrIdx >= 0 && keyOrIdx < cur.length) {
      idx = keyOrIdx;
    }
    if (idx < 0) return null;
    const target = cur[idx];
    const key = getExamRecordKey(target);
    const effectiveTs = Math.max(toMsSafe(target.completedAt), Number(target.restoredAt) || 0);
    if (key) {
      const delMap = Object.assign({}, getDeletedExamsMap());
      delMap[key] = Math.max(Date.now(), effectiveTs + 1);
      persistDeletedExamsMap(delMap);
    }
    cur.splice(idx, 1);
    persistHistory(cur);
    return target;
  }

  function deleteSavedEssayRecord(essayIdx) {
    const key = String(essayIdx);
    const map = Object.assign({}, getSavedEssaysMap());
    const target = map[key];
    if (!target) return null;
    const effectiveTs = Math.max(toMsSafe(target.updatedAt), Number(target.restoredAt) || 0);
    const delMap = Object.assign({}, getDeletedEssaysMap());
    delMap[key] = Math.max(Date.now(), effectiveTs + 1);
    persistDeletedEssaysMap(delMap);
    delete map[key];
    savedEssaysCache = map;
    try {
      if (Object.keys(map).length) localStorage.setItem(STORAGE_SAVED_ESSAYS_KEY, JSON.stringify(map));
      else localStorage.removeItem(STORAGE_SAVED_ESSAYS_KEY);
    } catch (e) {
      // Ignore
    }
    updateHistoryCountBadge();
    return target;
  }

  function clearAllHistoryAndEssays() {
    const nextClearedAt = Math.max(Date.now(), getHistoryClearedAt() + 1);
    setHistoryClearedAt(nextClearedAt);
    historyCache = [];
    savedEssaysCache = {};
    try {
      localStorage.removeItem(STORAGE_HISTORY_KEY);
      localStorage.removeItem(STORAGE_SAVED_ESSAYS_KEY);
    } catch (e) {
      // Ignore
    }
    updateHistoryCountBadge();
  }

  function updateHistoryCountBadge() {
    const el = $('history-count');
    if (el) el.textContent = String(getHistory().length + getSavedEssaysList().length);
  }

  function getSavedEssaysMap() {
    if (savedEssaysCache) return savedEssaysCache;
    try {
      const raw = localStorage.getItem(STORAGE_SAVED_ESSAYS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      savedEssaysCache = parsed && typeof parsed === 'object' ? filterLiveEssaysMap(parsed) : {};
    } catch (e) {
      savedEssaysCache = {};
    }
    return savedEssaysCache;
  }

  function getSavedEssaysList() {
    const map = getSavedEssaysMap();
    return Object.keys(map)
      .map((k) => map[k])
      .filter((item) => item && typeof item.essayIdx === 'number')
      .sort((a, b) => toMsSafe(b.updatedAt) - toMsSafe(a.updatedAt));
  }

  function saveStandaloneEssayRecord(essayIdx, text, words) {
    const essay = (window.CA4_ESSAY_BANK || [])[essayIdx];
    if (!essay) return null;
    const clearedAt = getHistoryClearedAt();
    const delMap = Object.assign({}, getDeletedEssaysMap());
    const key = String(essayIdx);
    const prevDel = Number(delMap[key]) || 0;
    if (prevDel) {
      delete delMap[key];
      persistDeletedEssaysMap(delMap);
    }
    const updatedMs = Math.max(Date.now(), clearedAt + 1, prevDel + 1);
    const map = Object.assign({}, getSavedEssaysMap());
    const record = {
      essayIdx: essayIdx,
      title: essay.title,
      text: String(text || ''),
      wordCount: typeof words === 'number' ? words : countVietnameseWords(text || ''),
      updatedAt: new Date(updatedMs).toISOString()
    };
    map[key] = record;
    savedEssaysCache = map;
    try {
      localStorage.setItem(STORAGE_SAVED_ESSAYS_KEY, JSON.stringify(map));
    } catch (e) {
      // Ignore storage quota errors
    }
    updateHistoryCountBadge();
    return record;
  }

  function updateAutosaveTimestamp(prefix) {
    const saveText = $('autosave-text');
    if (!saveText) return;
    const d = new Date();
    saveText.textContent =
      (prefix || 'Đã lưu nháp lúc ') +
      String(d.getHours()).padStart(2, '0') +
      ':' +
      String(d.getMinutes()).padStart(2, '0') +
      ':' +
      String(d.getSeconds()).padStart(2, '0');
  }

  function saveDraft() {
    if (!state.activeExam || state.examPhase === 'result') return;
    if (state.examPhase === 'essay-practice') {
      const idx = parseInt(String(state.activeExam.id || '').replace('essay-practice-', ''), 10);
      if (!isNaN(idx)) {
        saveStandaloneEssayRecord(idx, state.essayText, state.essayWordCount);
        updateAutosaveTimestamp(`Đã tự động lưu bài (${state.essayWordCount} từ) lúc `);
      }
      return;
    }
    try {
      const isDyn = Boolean(state.activeExam.isDynamicSlot && state.activeExam.attemptSeed);
      const draftObj = {
        examId: state.activeExam.id,
        isDynamicSlot: isDyn || undefined,
        attemptSeed: isDyn ? state.activeExam.attemptSeed : undefined,
        attemptCode: isDyn ? state.activeExam.attemptCode : undefined,
        essayIdx: isDyn ? state.activeExam.essayIdx : undefined,
        mcqOnly: state.activeExam.mcqOnly || undefined,
        customExam: !isDyn && state.activeExam.isQuickExam ? state.activeExam : undefined,
        examPhase: state.examPhase,
        strictMode: state.strictMode,
        essayText: state.essayText,
        essaySubmitted: state.essaySubmitted,
        essayLocked: state.essayLocked,
        answers: state.answers,
        flagged: state.flagged,
        eliminated: state.eliminated,
        currentQuestionIndex: state.currentQuestionIndex,
        remainingSeconds: state.remainingSeconds,
        startedAt: state.startedAt,
        savedAt: Date.now()
      };
      activeDraftCache = draftObj;
      localStorage.setItem(STORAGE_DRAFT_KEY, JSON.stringify(draftObj));
      updateAutosaveTimestamp('Đã lưu nháp lúc ');
      emitCA4Event('ca4:draft-saved', { examId: state.activeExam.id, examPhase: state.examPhase });
    } catch (e) {
      // Ignore
    }
  }

  function scheduleSaveDraft() {
    if (draftSaveTimer) clearTimeout(draftSaveTimer);
    draftSaveTimer = setTimeout(() => {
      draftSaveTimer = null;
      saveDraft();
    }, 300);
  }

  function flushDraftSave() {
    if (draftSaveTimer) {
      clearTimeout(draftSaveTimer);
      draftSaveTimer = null;
    }
    saveDraft();
  }

  function clearDraft() {
    if (draftSaveTimer) {
      clearTimeout(draftSaveTimer);
      draftSaveTimer = null;
    }
    activeDraftCache = null;
    try {
      localStorage.removeItem(STORAGE_DRAFT_KEY);
      emitCA4Event('ca4:draft-cleared', {});
    } catch (e) {
      // Ignore
    }
  }

  function getActiveDraft() {
    if (activeDraftCache !== undefined) return activeDraftCache;
    try {
      const raw = localStorage.getItem(STORAGE_DRAFT_KEY);
      if (!raw) {
        activeDraftCache = null;
        return null;
      }
      const d = JSON.parse(raw);
      if (!d || !d.examId || (d.examPhase !== 'essay' && d.examPhase !== 'mcq')) {
        activeDraftCache = null;
        return null;
      }
      activeDraftCache = d;
      return d;
    } catch (e) {
      activeDraftCache = null;
      return null;
    }
  }

  function resolveDraftExam(d) {
    if (!d) return null;
    if (d.customExam) return d.customExam;
    if (d.isDynamicSlot && d.attemptSeed && typeof window.generateRandomCA4Exam === 'function') {
      const rebuilt = window.generateRandomCA4Exam(d.examId, {
        seed: d.attemptSeed,
        essayIdx: d.essayIdx,
        ignoreUnseen: true
      });
      if (rebuilt && d.mcqOnly) {
        return Object.assign({}, rebuilt, {
          code: `${rebuilt.code} #${rebuilt.attemptCode} (Chỉ TN)`,
          mcqOnly: true
        });
      }
      return rebuilt;
    }
    return window.getCA4ExamById ? window.getCA4ExamById(d.examId) : null;
  }

  function isDynamicSlotId(examId) {
    if (!examId) return false;
    return examId === 'exam-ref-2026' || /^disjoint-\d+$/i.test(String(examId));
  }

  function hashPromptShort(str) {
    const s = typeof window.CA4_NORM_PROMPT_KEY === 'function' ? window.CA4_NORM_PROMPT_KEY(str) : String(str || '').toLowerCase().trim();
    let h = 5381;
    for (let i = 0; i < s.length; i++) {
      h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    }
    return h.toString(36);
  }

  function getSeenBankStats() {
    let raw = null;
    try {
      const txt = localStorage.getItem(STORAGE_SEEN_BANK_KEY);
      raw = txt ? JSON.parse(txt) : null;
    } catch (e) {
      raw = null;
    }
    if (raw && typeof raw === 'object' && Array.isArray(raw.mcqHashes) && Array.isArray(raw.essayIds)) {
      return { mcqHashes: raw.mcqHashes, essayIds: raw.essayIds };
    }
    // One-time lightweight bootstrap from existing submitted history
    const mcqSet = new Set();
    const essaySet = new Set();
    const hist = getHistory();
    hist.slice(0, 60).forEach((h) => {
      if (!h) return;
      if (typeof h.essayIdx === 'number') essaySet.add(h.essayIdx);
      if (h.isDynamicSlot && h.attemptSeed && typeof window.generateRandomCA4Exam === 'function') {
        const ex = window.generateRandomCA4Exam(h.examId, { seed: h.attemptSeed, essayIdx: h.essayIdx, ignoreUnseen: true });
        if (ex && Array.isArray(ex.questions)) {
          ex.questions.forEach((q) => {
            if (q && q.prompt) mcqSet.add(hashPromptShort(q.prompt));
          });
        }
      }
    });
    const out = { mcqHashes: Array.from(mcqSet).slice(-5500), essayIds: Array.from(essaySet).slice(-850) };
    try {
      localStorage.setItem(STORAGE_SEEN_BANK_KEY, JSON.stringify(out));
    } catch (e) {
      // Ignore
    }
    return out;
  }

  function recordSeenExam(exam) {
    if (!exam || !Array.isArray(exam.questions)) return;
    try {
      const cur = getSeenBankStats();
      const mcqSet = new Set(cur.mcqHashes);
      const essaySet = new Set(cur.essayIds);
      exam.questions.forEach((q) => {
        if (q && q.prompt) mcqSet.add(hashPromptShort(q.prompt));
      });
      if (typeof exam.essayIdx === 'number' && exam.essayIdx >= 0) {
        essaySet.add(exam.essayIdx);
      }
      const next = {
        mcqHashes: Array.from(mcqSet).slice(-5500),
        essayIds: Array.from(essaySet).slice(-850)
      };
      localStorage.setItem(STORAGE_SEEN_BANK_KEY, JSON.stringify(next));
    } catch (e) {
      // Ignore quota errors
    }
  }

  function getRecentUnseenSets() {
    const hist = getHistory();
    const first = hist[0];
    const cacheKey = `${hist.length}:${(first && first.id) || ''}:${(first && first.completedAt) || ''}`;
    if (unseenSetsCache && unseenSetsCacheKey === cacheKey) {
      return unseenSetsCache;
    }
    const promptSet = new Set();
    const essaySet = new Set();
    const normFn = typeof window.CA4_NORM_PROMPT_KEY === 'function' ? window.CA4_NORM_PROMPT_KEY : (x) => String(x || '').toLowerCase().trim();
    // Collect essay indices from all submitted history so essays rarely repeat
    hist.forEach((h) => {
      if (h && typeof h.essayIdx === 'number' && h.essayIdx >= 0) essaySet.add(h.essayIdx);
    });
    // Collect prompts from the most recent 25 dynamic attempts (~1,500 questions) for fast rolling
    if (typeof window.generateRandomCA4Exam === 'function') {
      let counted = 0;
      for (let i = 0; i < hist.length && counted < 25; i++) {
        const h = hist[i];
        if (!h || !h.isDynamicSlot || !h.attemptSeed) continue;
        const ex = window.generateRandomCA4Exam(h.examId, { seed: h.attemptSeed, essayIdx: h.essayIdx, ignoreUnseen: true });
        if (ex && Array.isArray(ex.questions)) {
          ex.questions.forEach((q) => {
            if (q && q.prompt) promptSet.add(normFn(q.prompt));
          });
        }
        counted++;
      }
    }
    unseenSetsCacheKey = cacheKey;
    unseenSetsCache = { preferUnseenPrompts: promptSet, preferUnseenEssays: essaySet };
    return unseenSetsCache;
  }

  function resumeDraftExam() {
    const d = getActiveDraft();
    if (!d) return;
    const exam = resolveDraftExam(d);
    if (!exam) return;

    stopTimer();
    loadCandidateProfile();
    state.activeExam = exam;
    state.examPhase = d.examPhase;
    state.strictMode = d.strictMode !== undefined ? Boolean(d.strictMode) : true;
    state.essayText = String(d.essayText || '');
    state.essayWordCount = countVietnameseWords(state.essayText);
    state.essaySubmitted = Boolean(d.essaySubmitted);
    state.essayLocked = Boolean(d.essayLocked);
    state.answers = d.answers && typeof d.answers === 'object' ? d.answers : {};
    state.flagged = d.flagged && typeof d.flagged === 'object' ? d.flagged : {};
    state.eliminated = d.eliminated && typeof d.eliminated === 'object' ? d.eliminated : {};
    state.currentQuestionIndex = Number(d.currentQuestionIndex) || 0;
    state.mcqFilter = 'all';
    state.remainingSeconds = Math.max(60, Number(d.remainingSeconds) || (d.examPhase === 'mcq' ? (exam.mcqMinutes || 90) * 60 : 60 * 60));
    state.startedAt = Number(d.startedAt) || Date.now();

    syncTopbarCandidate();
    $('btn-save-essay-only').classList.add('hidden');
    $('btn-submit-essay').classList.remove('hidden');
    updatePhaseStepper();

    if (state.examPhase === 'mcq') {
      $('timer-label').textContent = exam.isQuickExam ? 'Thời gian Thi nhanh — Trắc nghiệm' : 'Thời gian Phần II — Trắc nghiệm';
      renderMcqPhase();
      applyExamFontSize();
      startTimer();
      switchView('exam-mcq');
    } else {
      $('timer-label').textContent = 'Thời gian Phần I — Tự luận';
      renderEssayPhase();
      applyExamFontSize();
      startTimer();
      switchView('exam-essay');
    }
    showToast(`Đã khôi phục bài thi ${exam.code}`);
  }

  function getTopicProgressMap() {
    if (topicProgressCache) return topicProgressCache;
    try {
      const raw = localStorage.getItem(STORAGE_TOPIC_PROGRESS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      topicProgressCache = parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      topicProgressCache = {};
    }
    return topicProgressCache;
  }

  function saveTopicProgress(topicId, tq) {
    if (!topicId || !tq) return;
    try {
      const map = getTopicProgressMap();
      map[topicId] = {
        idx: tq.idx || 0,
        levelFilter: tq.levelFilter || 'all',
        firstTryCorrect: tq.firstTryCorrect || 0,
        correctedCount: tq.correctedCount || 0,
        mistakePrompts: (tq.mistakeItems || []).map((q) => q.prompt).slice(0, 200),
        updatedAt: Date.now()
      };
      topicProgressCache = map;
      localStorage.setItem(STORAGE_TOPIC_PROGRESS_KEY, JSON.stringify(map));
    } catch (e) {
      // Ignore quota errors
    }
  }

  function resetTopicProgress(topicId) {
    try {
      const map = getTopicProgressMap();
      delete map[topicId];
      topicProgressCache = map;
      localStorage.setItem(STORAGE_TOPIC_PROGRESS_KEY, JSON.stringify(map));
      const rRaw = localStorage.getItem(STORAGE_TOPIC_RESET_KEY);
      const rMap = rRaw ? JSON.parse(rRaw) : {};
      rMap[topicId] = Date.now();
      localStorage.setItem(STORAGE_TOPIC_RESET_KEY, JSON.stringify(rMap));
      emitCA4Event('ca4:study-updated', { source: 'topic-reset' });
    } catch (e) {
      // Ignore
    }
  }

  // ==================== MODAL ====================
  let modalCloseTimer = null;
  let lastRenderedMcqKey = null;

  function showModal(title, bodyHtml, buttons, isWide) {
    const backdrop = $('modal-backdrop');
    if (modalCloseTimer) {
      clearTimeout(modalCloseTimer);
      modalCloseTimer = null;
    }
    $('modal-title').textContent = title;
    $('modal-body').innerHTML = bodyHtml;
    const card = backdrop.querySelector('.modal-card');
    if (card) {
      card.classList.toggle('modal-wide', Boolean(isWide));
    }
    const footer = $('modal-footer');
    footer.innerHTML = '';
    buttons.forEach((btnCfg) => {
      const btn = document.createElement('button');
      btn.className = btnCfg.className || 'btn btn-outline';
      btn.textContent = btnCfg.label;
      btn.addEventListener('click', () => {
        if (!btnCfg.keepOpen) hideModal();
        if (btnCfg.onClick) btnCfg.onClick(btn);
      });
      footer.appendChild(btn);
    });
    backdrop.classList.remove('is-closing');
    backdrop.classList.remove('hidden');
    document.body.classList.add('modal-open');
    const mb = $('modal-body');
    if (mb) mb.scrollTop = 0;
  }

  function hideModal() {
    const backdrop = $('modal-backdrop');
    if (!backdrop || backdrop.classList.contains('hidden')) return;
    if (modalCloseTimer) clearTimeout(modalCloseTimer);
    backdrop.classList.add('is-closing');
    document.body.classList.remove('modal-open');
    modalCloseTimer = setTimeout(() => {
      modalCloseTimer = null;
      backdrop.classList.add('hidden');
      backdrop.classList.remove('is-closing');
    }, 150);
  }

  // ==================== VIEW ROUTER ====================
  function switchView(viewName) {
    cancelPendingAutoAdvance();
    const allViews = document.querySelectorAll('.view');
    allViews.forEach((v) => {
      v.classList.add('hidden');
      v.classList.remove('active');
    });

    const target = $('view-' + viewName);
    if (target) {
      target.classList.remove('hidden');
      target.classList.add('active');
    }

    const isExamMode = viewName === 'exam-essay' || viewName === 'exam-mcq';

    if (isExamMode) {
      $('main-header').classList.add('hidden');
      $('exam-header').classList.remove('hidden');
    } else {
      $('main-header').classList.remove('hidden');
      $('exam-header').classList.add('hidden');
    }

    document.querySelectorAll('.nav-btn').forEach((btn) => {
      const isAct = btn.dataset.view === viewName;
      btn.classList.toggle('active', isAct);
      if (isAct) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
      if (isAct && typeof window !== 'undefined' && window.innerWidth <= 960 && typeof btn.scrollIntoView === 'function') {
        try {
          btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        } catch {
          // Ignore older browsers
        }
      }
    });
    document.querySelectorAll('#mobile-bottom-nav .mbn-item').forEach((btn) => {
      const isAct = btn.dataset.view === viewName;
      btn.classList.toggle('active', isAct);
      if (isAct) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    const prevView = state.currentView;
    state.currentView = viewName;
    if (prevView !== viewName) {
      lastRenderedMcqKey = null;
      if (window.scrollY > 260) {
        try {
          window.scrollTo({ top: 0, behavior: 'instant' });
        } catch {
          window.scrollTo(0, 0);
        }
      } else if (window.scrollY > 12) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }

    if (viewName === 'home') renderExamDirectory();
    if (viewName === 'history') renderHistoryView();
    if (viewName === 'essay-bank') renderEssayBankView();
    if (viewName === 'topic-practice') {
      if (state.topicQuiz) {
        $('topic-cards-grid').classList.add('hidden');
        $('topic-quiz-container').classList.remove('hidden');
      } else {
        $('topic-quiz-container').classList.add('hidden');
        $('topic-cards-grid').classList.remove('hidden');
        renderTopicCards();
      }
    }
    emitCA4Event('ca4:view-changed', { viewName, prevView });
  }

  // ==================== 800 EXAM DIRECTORY ====================
  function getExamSearchIndex() {
    if (examSearchCache) return examSearchCache;
    const indexList = window.CA4_EXAM_INDEX || [];
    examSearchCache = indexList.map((item) => ({
      item,
      codeLower: item.code.toLowerCase(),
      indexStr: String(item.index),
      titleNoAccent: stripVietnameseAccents(item.essayTitle.toLowerCase())
    }));
    return examSearchCache;
  }

  const ESSAY_TOPIC_CATEGORIES = [
    { id: 'Sáu điều Bác Hồ dạy & Đạo đức CAND', label: 'Sáu điều Bác Hồ dạy & Đạo đức CAND' },
    { id: 'Tinh gọn bộ máy & Cải cách 2025–2026', label: 'Tinh gọn bộ máy & Cải cách 2025–2026' },
    { id: 'Thượng tôn Hiến pháp & Pháp luật', label: 'Thượng tôn Hiến pháp & Pháp luật' },
    { id: 'An ninh mạng, Dữ liệu & Chuyển đổi số', label: 'An ninh mạng, Dữ liệu & Chuyển đổi số' },
    { id: 'Thế trận ANND, PCCC & Bình yên cơ sở', label: 'Thế trận ANND, PCCC & Bình yên cơ sở' },
    { id: 'Khát vọng & Bản lĩnh Trí thức VB2 CAND', label: 'Khát vọng & Bản lĩnh Trí thức VB2 CAND' }
  ];

  const ESSAY_CATEGORY_RULES = [
    {
      id: 'An ninh mạng, Dữ liệu & Chuyển đổi số',
      re: /an ninh mang|khong gian mang|du lieu|dinh danh|vneid|chuyen doi so|tri tue nhan tao|\bai\b|lua dao cong nghe|toi pham mang|bao mat|de an 06|dich vu cong|so hoa/
    },
    {
      id: 'Tinh gọn bộ máy & Cải cách 2025–2026',
      re: /tinh gon|sap nhap|bo may|cong an xa|hai cap|2025|2026|nghi quyet 18|nghi quyet 202|nghi quyet 203|cai cach hanh chinh|phuc vu nhan dan|giam cap trung gian/
    },
    {
      id: 'Thế trận ANND, PCCC & Bình yên cơ sở',
      re: /an ninh co so|an ninh nhan dan|the tran|pccc|phong chay|giao thong|cuu nan|cuu ho|cong dong|phong trao toan dan|binh yen|don vi co so|bao ve an ninh/
    },
    {
      id: 'Sáu điều Bác Hồ dạy & Đạo đức CAND',
      re: /sau dieu bac ho|bac ho|dao duc|liem chinh|trong dan|le phep|can kiem|trung thuc|tu giac|tu duong|ban linh chinh tri|ren luyen|phong cach|vi nuoc quen than|vi nhan dan|danh du|liem si/
    },
    {
      id: 'Thượng tôn Hiến pháp & Pháp luật',
      re: /phap luat|hien phap|thuong ton|ky luat|ky cuong|quyen con nguoi|quyen cong dan|cong bang|toa an|dieu tra|phong chong tham nhung|tieu cuc|trach nhiem phap ly|nha nuoc phap quyen/
    }
  ];

  function getEssayCategory(essay) {
    if (essay && essay.category) return essay.category;
    const textNoAccent = stripVietnameseAccents(
      ((essay && essay.title) || '') + ' ' + ((essay && essay.question) || '') + ' ' + ((essay && essay.stimulusSource) || '')
    ).toLowerCase();
    for (let i = 0; i < ESSAY_CATEGORY_RULES.length; i++) {
      if (ESSAY_CATEGORY_RULES[i].re.test(textNoAccent)) return ESSAY_CATEGORY_RULES[i].id;
    }
    return 'Khát vọng & Bản lĩnh Trí thức VB2 CAND';
  }

  function getEssaySearchIndex() {
    if (essaySearchCache) return essaySearchCache;
    const bank = window.CA4_ESSAY_BANK || [];
    essaySearchCache = bank.map((essay, idx) => {
      const category = getEssayCategory(essay);
      return {
        essay,
        idx,
        category,
        categoryNoAccent: stripVietnameseAccents(category.toLowerCase()),
        numStr: String(idx + 1),
        titleNoAccent: stripVietnameseAccents(essay.title.toLowerCase()),
        questionNoAccent: stripVietnameseAccents(essay.question.toLowerCase())
      };
    });
    return essaySearchCache;
  }

  function renderPaginationBar(barEl, currentPage, totalPages, dataAttr) {
    if (!barEl) return;
    if (totalPages <= 1) {
      barEl.innerHTML = '';
      return;
    }
    const pages = [1];
    if (currentPage > 3) pages.push('...');
    for (let p = Math.max(2, currentPage - 1); p <= Math.min(totalPages - 1, currentPage + 1); p++) {
      pages.push(p);
    }
    if (currentPage < totalPages - 2) pages.push('...');
    if (totalPages > 1) pages.push(totalPages);

    let html = `<button class="page-btn" ${dataAttr}="${currentPage - 1}" ${currentPage === 1 ? 'disabled' : ''} aria-label="Trang trước">←</button>`;
    pages.forEach((p) => {
      if (p === '...') {
        html += `<span class="page-ellipsis" aria-hidden="true">…</span>`;
      } else {
        html += `<button class="page-btn ${p === currentPage ? 'active' : ''}" ${dataAttr}="${p}">${p}</button>`;
      }
    });
    html += `<button class="page-btn" ${dataAttr}="${currentPage + 1}" ${currentPage === totalPages ? 'disabled' : ''}>→</button>`;
    barEl.innerHTML = html;
  }

  function getDisjointSearchIndex() {
    if (disjointSearchCache) return disjointSearchCache;
    disjointSearchCache = (window.CA4_DISJOINT_EXAMS || []).map((item) => ({
      item,
      codeLower: item.code.toLowerCase(),
      indexStr: String(item.index),
      titleNoAccent: stripVietnameseAccents((item.essayTitle || item.title || '').toLowerCase())
    }));
    return disjointSearchCache;
  }

  function renderExamDirectory() {
    const indexed = getExamSearchIndex();
    const disjointIndexed = getDisjointSearchIndex();
    const query = normalizeShortAnswer(state.searchQuery);
    const queryNoAccent = stripVietnameseAccents(query);

    const history = getHistory();
    const bestByExam = {};
    const attemptsByExam = {};
    history.forEach((h) => {
      if (!h || !h.examId) return;
      attemptsByExam[h.examId] = (attemptsByExam[h.examId] || 0) + 1;
      if (!bestByExam[h.examId] || h.mcqScore > bestByExam[h.examId].mcqScore) {
        bestByExam[h.examId] = h;
      }
    });

    const archiveMode = state.examStatusFilter === 'archive';
    const refExam = window.CA4_OFFICIAL_REF_2026 || null;
    const refMatchesQuery = (() => {
      if (!refExam || !query) return true;
      const refHay = stripVietnameseAccents(
        `${refExam.title || ''} ${(refExam.essay && refExam.essay.title) || ''} de tham khao bca 6/2026 2026 ref`
          .toLowerCase()
      );
      return refHay.includes(queryNoAccent) || 'exam-ref-2026'.includes(query);
    })();
    const refDone = refExam ? Boolean(bestByExam[refExam.id]) : false;
    const showRefInDisjoint =
      Boolean(refExam) &&
      !archiveMode &&
      refMatchesQuery &&
      (state.examStatusFilter === 'disjoint' ||
        state.examStatusFilter === 'all' ||
        (state.examStatusFilter === 'done' && refDone) ||
        (state.examStatusFilter === 'todo' && !refDone));

    const activePool = archiveMode ? indexed : disjointIndexed;
    const filtered = activePool.filter((entry) => {
      const done = Boolean(bestByExam[entry.item.id]);
      if (state.examStatusFilter === 'done' && !done) return false;
      if (state.examStatusFilter === 'todo' && done) return false;
      if (!query) return true;
      return (
        entry.codeLower.includes(query) ||
        entry.indexStr.includes(query) ||
        entry.titleNoAccent.includes(queryNoAccent)
      );
    });

    // Update Resume Draft Banner
    const draftBanner = $('resume-draft-banner');
    if (draftBanner) {
      const draft = getActiveDraft();
      const draftExam = resolveDraftExam(draft);
      if (draft && draftExam) {
        draftBanner.classList.remove('hidden');
        const ansCount = Object.keys(draft.answers || {}).length;
        const totalQs = (draftExam.questions && draftExam.questions.length) || 60;
        const wordCount = countVietnameseWords(draft.essayText || '');
        const phaseStr = draft.examPhase === 'mcq' ? `Phần II Trắc nghiệm (Đã trả lời ${ansCount}/${totalQs} câu)` : `Phần I Tự luận (Đã gõ ${wordCount} từ)`;
        draftBanner.innerHTML = `
          <div class="resume-draft-info">
            <span class="badge badge-gold">PHIÊN THI ĐANG DỞ DANG</span>
            <h3>${escapeHtml(draftExam.code)} — ${escapeHtml((draftExam.essay && draftExam.essay.title) || draftExam.title)}</h3>
            <p>${escapeHtml(phaseStr)} • Thời gian còn lại: <strong>${formatTimer(draft.remainingSeconds || 0)}</strong></p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary" data-resume-draft="1">▶ Tiếp tục làm bài ngay</button>
            <button type="button" class="btn btn-outline btn-sm" data-discard-draft="1">Bỏ nháp</button>
          </div>
        `;
      } else {
        draftBanner.classList.add('hidden');
        draftBanner.innerHTML = '';
      }
    }

    // Update Personal Study Dashboard Strip
    const statsStrip = $('study-stats-strip');
    if (statsStrip) {
      const savedEssays = getSavedEssaysList();
      const qualifiedEssays = savedEssays.filter((s) => s.wordCount >= 500).length;
      const bestMcq = history.reduce((mx, h) => Math.max(mx, Number(h.mcqScore) || 0), 0);
      const avgMcq = history.length
        ? history.reduce((s, h) => s + (Number(h.mcqScore) || 0), 0) / history.length
        : 0;
      const topicMap = getTopicProgressMap();
      const topicLearned = Object.values(topicMap).reduce(
        (s, p) => s + (Number(p.firstTryCorrect) || 0) + (Number(p.correctedCount) || 0),
        0
      );
      const topicMistakes = Object.values(topicMap).reduce(
        (s, p) => s + ((p.mistakePrompts && p.mistakePrompts.length) || 0),
        0
      );
      const seenStats = getSeenBankStats();
      const poolStats = window.CA4_RANDOM_POOL_STATS || { totalMcq: 5038, essayTotal: 800 };
      const seenMcqPct = poolStats.totalMcq ? Math.min(100, Math.round((seenStats.mcqHashes.length / poolStats.totalMcq) * 100)) : 0;
      const smartBar = $('smart-next-action-bar');
      if (smartBar) {
        let nextTitle = '';
        let nextSub = '';
        let nextBtn = '';
        let nextAttr = '';
        const unseenSlot = disjointIndexed.find((e) => !bestByExam[e.item.id]);
        if (topicMistakes >= 3) {
          nextTitle = `Bạn có ${topicMistakes} câu chuyên đề cần ôn lại`;
          nextSub = 'Ôn sớm trong ngày giúp tăng khả năng ghi nhớ dài hạn & tránh lặp lỗi trong phòng thi.';
          nextBtn = 'Mở Kho ôn lỗi →';
          nextAttr = 'data-view="smart-hub"';
        } else if (history.length === 0) {
          nextTitle = '✨ Gợi ý bắt đầu: Thử sức Đề Tham Khảo BCA 6/2026';
          nextSub = 'Hoàn chỉnh 150 phút (Tự luận + 60 câu TN) để hệ thống đo mức nền và lập lộ trình.';
          nextBtn = 'Bắt đầu ngay →';
          nextAttr = 'data-start-original="exam-ref-2026"';
        } else if (avgMcq > 0 && avgMcq < 45) {
          nextTitle = `📈 Điểm TB hiện tại ${avgMcq.toFixed(1)}/70đ — Củng cố 3 dạng thức BCA`;
          nextSub = 'Luyện nhanh theo từng dạng thức (48 / 2×3 / 6 câu) để tăng tốc độ & chắc mốc điểm.';
          nextBtn = 'Luyện 3 dạng thức →';
          nextAttr = 'data-view="topic-practice"';
        } else if (unseenSlot) {
          nextTitle = `🚀 Đề xuất tiếp theo: ${unseenSlot.item.code} (Tạo ngẫu nhiên mới)`;
          nextSub = `Độ phủ kho đề đạt ${seenMcqPct}% (${seenStats.mcqHashes.length.toLocaleString('vi-VN')}/${poolStats.totalMcq.toLocaleString('vi-VN')} câu TN). Tiếp tục mở rộng câu chưa gặp!`;
          nextBtn = `Vào thi ${unseenSlot.item.code} →`;
          nextAttr = `data-start-exam="${escapeHtml(unseenSlot.item.id)}"`;
        } else {
          nextTitle = `🏆 Bạn đã chinh phục đủ 60 đề cố định (Độ phủ ${seenMcqPct}%)`;
          nextSub = 'Mỗi lần bấm vào thi lại sẽ tạo tổ hợp ngẫu nhiên hoàn toàn mới để duy trì phong độ.';
          nextBtn = 'Tạo đề ngẫu nhiên mới →';
          nextAttr = 'data-start-exam="exam-ref-2026"';
        }
        smartBar.classList.remove('hidden');
        smartBar.innerHTML = `
          <div class="smart-next-copy">
            <strong>${nextTitle}</strong>
            <span>${nextSub}</span>
          </div>
          <button type="button" class="btn btn-primary btn-sm" ${nextAttr}>${nextBtn}</button>
        `;
      }
      statsStrip.innerHTML = `
        <div class="study-stat-card">
          <span>Lượt thi tổ hợp đã nộp</span>
          <strong>${history.length} lượt</strong>
          <small>${Object.keys(bestByExam).length}/60 đề cố định đã thử sức</small>
        </div>
        <div class="study-stat-card is-gold">
          <span>Điểm Trắc nghiệm (thang 70đ)</span>
          <strong>${history.length ? bestMcq.toFixed(1) + 'đ' : '—'}</strong>
          <small>${history.length ? 'Trung bình: ' + avgMcq.toFixed(1) + '/70đ' : 'Chưa có bài thi đã chấm'}</small>
        </div>
        <div class="study-stat-card is-crimson">
          <span>Bài Tự luận đã lưu</span>
          <strong>${savedEssays.length} bài</strong>
          <small>${qualifiedEssays} bài đạt chuẩn ≥500 chữ • ${seenStats.essayIds.length}/${poolStats.essayTotal} đề TL đã gặp</small>
        </div>
        <div class="study-stat-card is-emerald">
          <span>Phủ kho đề TN &amp; Chuyên đề</span>
          <strong>${seenStats.mcqHashes.length.toLocaleString('vi-VN')}/${poolStats.totalMcq.toLocaleString('vi-VN')}</strong>
          <small>${seenMcqPct}% kho TN đã gặp • ${topicLearned} câu chuyên đề${topicMistakes > 0 ? ' (' + topicMistakes + ' chờ ôn)' : ''}</small>
        </div>
      `;
    }

    const totalDisjointWithRef = (refExam ? 1 : 0) + disjointIndexed.length;
    const statusTabsEl = $('exam-status-tabs');
    if (statusTabsEl) {
      const djDoneCount =
        (refExam && refDone ? 1 : 0) + disjointIndexed.filter((e) => Boolean(bestByExam[e.item.id])).length;
      const djTodoCount = totalDisjointWithRef - djDoneCount;
      statusTabsEl.innerHTML = `
        <button class="filter-tab ${!archiveMode && (state.examStatusFilter === 'disjoint' || state.examStatusFilter === 'all') ? 'active' : ''}" data-exam-status="disjoint">Tất cả ${totalDisjointWithRef} đề cố định</button>
        <button class="filter-tab ${state.examStatusFilter === 'todo' ? 'active' : ''}" data-exam-status="todo">Chưa thi (${djTodoCount})</button>
        <button class="filter-tab ${state.examStatusFilter === 'done' ? 'active' : ''}" data-exam-status="done">Đã hoàn thành (${djDoneCount})</button>
        <button class="filter-tab ${archiveMode ? 'active' : ''}" data-exam-status="archive">Lưu trữ ${indexed.length} mã tổng hợp</button>
      `;
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / EXAMS_PER_PAGE));
    if (state.currentPage > totalPages) state.currentPage = totalPages;
    if (state.currentPage < 1) state.currentPage = 1;

    const startIdx = (state.currentPage - 1) * EXAMS_PER_PAGE;
    const pageItems = filtered.slice(startIdx, startIdx + EXAMS_PER_PAGE).map((e) => e.item);

    const rep = window.CA4_UNIQUENESS_REPORT || { totalCodes: 800, uniqueSignatures: 800 };
    const totalUniqueMcq =
      (window.CA4_FORMAT_TOPICS || []).reduce((s, t) => s + (t.count || 0), 0) ||
      rep.uniqueGlobalQuestions ||
      5038;
    const statsSub = $('bank-stats-subtitle');
    if (statsSub && rep.singleByLevel) {
      const updateBadge = rep.updated2025Count ? ` • <strong>+${rep.updated2025Count} câu cập nhật pháp luật 2025–2026</strong>` : '';
      statsSub.innerHTML = `Giữ cố định <strong>${totalDisjointWithRef} đề thi (Đề 6/2026 + ${disjointIndexed.length} đề CA4-NT)</strong> • <strong>Mỗi lần bấm vào thi tạo ngẫu nhiên mới</strong> 60 câu TN &amp; 1 đề Tự luận từ kho <strong>${totalUniqueMcq.toLocaleString('vi-VN')} câu TN duy nhất</strong> &amp; <strong>${rep.essayCount} đề Tự luận</strong>${updateBadge}.`;
    }
    const summaryEl = $('exam-count-summary');
    if (summaryEl) {
      if (archiveMode) {
        summaryEl.textContent = filtered.length
          ? `Lưu trữ tổng hợp ${filtered.length}/${rep.totalCodes} mã đề (ghép cố định từ ${totalUniqueMcq.toLocaleString('vi-VN')} câu) • Trang ${state.currentPage}/${totalPages}`
          : 'Không tìm thấy mã đề lưu trữ phù hợp';
      } else {
        const shownTotal = filtered.length + (showRefInDisjoint ? 1 : 0);
        summaryEl.textContent = shownTotal
          ? `Hiển thị ${shownTotal}/${totalDisjointWithRef} đề cố định (mỗi lần vào thi tạo ngẫu nhiên mới • ưu tiên câu chưa gặp) • Trang ${state.currentPage}/${totalPages}`
          : 'Không tìm thấy đề cố định phù hợp';
      }
    }

    const spotlight = $('official-ref-spotlight');
    if (spotlight && refExam) {
      const showSpotlight = archiveMode || showRefInDisjoint;
      spotlight.classList.toggle('hidden', !showSpotlight);
      if (showSpotlight) {
        const doneRef = bestByExam[refExam.id];
        const refCount = attemptsByExam[refExam.id] || 0;
        const refBadge = doneRef
          ? `<span class="badge badge-emerald">Đã thi ${refCount} lần • Cao nhất ${doneRef.mcqScore.toFixed(1)}/70đ</span>`
          : '<span class="badge badge-crimson">ĐỀ SỐ 01 / ' + totalDisjointWithRef + ' • ĐỀ CHÍNH THỨC BCA 6/2026</span>';
        spotlight.innerHTML = `
          <article class="exam-card official-spotlight-card">
            <div class="spotlight-exam-copy">
              <div class="exam-card-top" style="margin-bottom:8px;">
                ${refBadge}
                <span class="badge badge-gold">TẠO NGẪU NHIÊN MỖI LƯỢT THI</span>
                <span class="time-hint">150 phút (60p + 90p) • 100 điểm</span>
              </div>
              <h3 class="spotlight-exam-title">${escapeHtml(refExam.title)}</h3>
              <p class="spotlight-exam-desc">
                Bấm <strong>Vào thi (Tạo ngẫu nhiên)</strong> để hệ thống bốc mới hoàn toàn 60 câu TN (48 đơn + 2 nhóm + 6 ngắn) &amp; 1 đề Tự luận từ toàn kho <strong>${totalUniqueMcq.toLocaleString('vi-VN')} câu &amp; ${rep.essayCount} Tự luận</strong> — hoặc bấm <strong>Đề gốc 6/2026</strong> nếu muốn luyện đúng nguyên văn đề tham khảo BCA.
              </p>
            </div>
            <div class="spotlight-exam-cta">
              <button type="button" class="btn btn-primary btn-lg full-width" data-start-exam="exam-ref-2026">
                Vào thi (Tạo ngẫu nhiên) →
              </button>
              <button type="button" class="btn btn-outline full-width" data-start-original="exam-ref-2026">
                Thi nguyên văn Đề gốc 6/2026
              </button>
            </div>
          </article>
        `;
      } else {
        spotlight.innerHTML = '';
      }
    }

    const grid = $('exam-cards-grid');
    if (!pageItems.length) {
      grid.innerHTML = showRefInDisjoint
        ? ''
        : `<div class="panel" style="grid-column:1/-1;text-align:center;">
          <p style="margin:0;">${
            archiveMode
              ? 'Không có mã đề lưu trữ nào khớp từ khóa. Hãy thử nhập số từ 001 đến 800 (ví dụ: <code>CA4-650</code>).'
              : 'Không có đề cố định nào khớp bộ lọc. Hãy thử chuyển sang tab <strong>Tất cả ' + totalDisjointWithRef + ' đề cố định</strong> hoặc gõ <code>NT-12</code>.'
          }</p>
          <div class="empty-state-actions">
            <button type="button" class="btn btn-primary btn-sm" data-reset-home-filter="1">↺ Hiện tất cả ${totalDisjointWithRef} đề cố định</button>
          </div>
        </div>`;
    } else {
      grid.innerHTML = pageItems
        .map((item) => {
          const done = bestByExam[item.id];
          const count = attemptsByExam[item.id] || 0;
          const statusBadge = done
            ? `<span class="badge badge-emerald">Đã thi ${count} lần • Cao nhất ${done.mcqScore.toFixed(1)}/70đ</span>`
            : item.isDisjoint
            ? `<span class="badge badge-gold">${escapeHtml(item.code)} • MỚI MỖI LƯỢT</span>`
            : `<span class="badge badge-navy">${escapeHtml(item.code)}</span>`;
          const cardTitle = item.isDisjoint
            ? `Đề cố định ${escapeHtml(item.code)} (Số ${String(item.index + 1).padStart(2, '0')}/${totalDisjointWithRef})`
            : escapeHtml(item.title);
          const cardBody = item.isDisjoint
            ? ''
            : `<p><strong>Tự luận (30đ):</strong> ${escapeHtml(item.essayTitle)}</p>`;
          const scorePct = done ? Math.min(100, Math.round(((Number(done.mcqScore) || 0) / 70) * 100)) : 0;
          const cardProgressHtml = done
            ? `<div class="exam-card-scorebar" title="Điểm cao nhất: ${Number(done.mcqScore).toFixed(1)}/70đ (${scorePct}%)"><div class="exam-card-scorefill ${scorePct >= 80 ? 'is-high' : scorePct >= 60 ? 'is-mid' : 'is-low'}" style="width:${scorePct}%;"></div></div>`
            : '';
          return `
            <article class="exam-card ${done ? 'is-attempted' : ''}">
              <div>
                <div class="exam-card-top">
                  ${statusBadge}
                  <span class="time-hint">60p + 90p • 100đ</span>
                </div>
                <h3>${cardTitle}</h3>
                ${cardBody}
                ${cardProgressHtml}
                <div class="exam-meta-pills">
                  <span class="meta-pill">${item.isDisjoint ? 'Đảo câu &amp; đáp án mỗi lượt' : 'P1: Tự luận 60p (≥500 từ)'}</span>
                  <span class="meta-pill">P2: Trắc nghiệm 90p (60 câu)</span>
                </div>
              </div>
              <button type="button" class="btn btn-primary full-width" data-start-exam="${escapeHtml(item.id)}">
                ${item.isDisjoint ? `Vào thi ${escapeHtml(item.code)} →` : `Vào phòng thi ${escapeHtml(item.code)} →`}
              </button>
            </article>
          `;
        })
        .join('');
    }

    renderPaginationBar($('exam-pagination'), state.currentPage, totalPages, 'data-page');
  }

  // ==================== PRE-EXAM CHECKIN (BCA SOFTWARE FLOW) ====================
  function updateCheckinExamPreview(exam) {
    if (!exam) return;
    $('chk-exam-code').textContent = exam.code;
    $('chk-exam-essay-title').textContent = 'Phần I Tự luận: ' + ((exam.essay && exam.essay.title) || '');
    const badge = $('chk-attempt-badge');
    const matrix = $('chk-matrix-preview');
    const dynCtrl = $('chk-dynamic-controls');
    const randWrap = $('chk-random-mode-wrap');
    const randToggle = $('chk-random-toggle');
    const rerollBtn = $('btn-reroll-checkin');
    const isDynSlot = isDynamicSlotId(exam.id);
    if (dynCtrl) dynCtrl.classList.toggle('hidden', !isDynSlot);
    if (randWrap) randWrap.classList.toggle('hidden', exam.id !== 'exam-ref-2026');
    if (randToggle) randToggle.checked = Boolean(state.pendingUseRandom);
    if (rerollBtn) rerollBtn.classList.toggle('hidden', !state.pendingUseRandom || !isDynSlot);
    if (badge) {
      if (exam.isDynamicSlot && exam.attemptCode) {
        badge.textContent = `Phiên #${exam.attemptCode}`;
        badge.classList.remove('hidden');
      } else if (exam.id === 'exam-ref-2026') {
        badge.textContent = 'Nguyên văn BCA 6/2026';
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    }
    if (matrix) {
      const qs = exam.questions || [];
      const nb = qs.filter((q) => q.type === 'single' && q.level === 'Nhận biết').length;
      const th = qs.filter((q) => q.type === 'single' && q.level === 'Thông hiểu').length;
      const vd = qs.filter((q) => q.type === 'single' && q.level === 'Vận dụng').length;
      const grp = qs.filter((q) => q.type === 'group').length;
      const sh = qs.filter((q) => q.type === 'short').length;
      matrix.textContent = `Cấu trúc: ${nb} NB • ${th} TH • ${vd} VD (48 đơn) + ${grp} câu nhóm ngữ liệu + ${sh} trả lời ngắn`;
      matrix.classList.remove('hidden');
    }
  }

  function rollPendingExam(examId, useRandom) {
    if (isDynamicSlotId(examId) && typeof window.generateRandomCA4Exam === 'function') {
      if (useRandom) {
        const unseen = getRecentUnseenSets();
        return window.generateRandomCA4Exam(examId, {
          preferUnseenPrompts: unseen.preferUnseenPrompts,
          preferUnseenEssays: unseen.preferUnseenEssays
        });
      }
      if (examId === 'exam-ref-2026') {
        return window.generateRandomCA4Exam(examId, { forceOriginal: true });
      }
    }
    return window.getCA4ExamById(examId);
  }

  function openExamCheckin(examId, opts) {
    const options = opts && typeof opts === 'object' ? opts : {};
    const isDyn = isDynamicSlotId(examId);
    const useRandom = isDyn ? !options.forceOriginal : false;
    state.pendingExamId = examId;
    state.pendingUseRandom = useRandom;

    const exam = rollPendingExam(examId, useRandom);
    if (!exam) return;
    state.pendingGeneratedExam = exam;
    loadCandidateProfile();

    $('chk-name').value = state.candidate.name;
    $('chk-sbd').value = state.candidate.sbd;
    $('chk-room').value = state.candidate.room;
    $('chk-school').value = state.candidate.school;
    updateCheckinExamPreview(exam);
    $('chk-agree-box').checked = true;

    switchView('exam-checkin');
  }

  function rerollPendingCheckinExam() {
    if (!state.pendingExamId) return;
    const exam = rollPendingExam(state.pendingExamId, state.pendingUseRandom);
    if (!exam) return;
    state.pendingGeneratedExam = exam;
    updateCheckinExamPreview(exam);
    if (exam.isDynamicSlot && exam.attemptCode) {
      showToast(`Đã tạo tổ hợp mới #${exam.attemptCode} — Tự luận: "${(exam.essay && exam.essay.title) || ''}"`);
    }
  }

  function launchExamFromCheckin() {
    if (!$('chk-agree-box').checked) {
      showModal('Chưa xác nhận thông tin', '<p>Vui lòng tích chọn xác nhận thông tin thí sinh và quy chế thi trước khi bắt đầu làm bài.</p>', [
        { label: 'Đã hiểu', className: 'btn btn-primary' }
      ]);
      return;
    }

    state.candidate = {
      name: ($('chk-name').value || 'THÍ SINH TỰ DO').trim().toUpperCase(),
      sbd: ($('chk-sbd').value || 'BCA260001').trim().toUpperCase(),
      room: ($('chk-room').value || 'P.01 - Máy 01').trim(),
      school: $('chk-school').value || 'Học viện An ninh nhân dân'
    };
    saveCandidateProfile();

    startExam(state.pendingGeneratedExam || state.pendingExamId || 'disjoint-1');
  }

  // ==================== EXAM LIFECYCLE ====================
  function syncTopbarCandidate() {
    const attemptSuffix = state.activeExam && state.activeExam.isDynamicSlot && state.activeExam.attemptCode ? ` • #${state.activeExam.attemptCode}` : '';
    $('exam-code-bar').textContent = 'MÃ ĐỀ: ' + state.activeExam.code + attemptSuffix;
    $('topbar-candidate-name').textContent = state.candidate.name;
    $('topbar-candidate-sbd').textContent = state.candidate.sbd;
    $('topbar-candidate-school').textContent = state.candidate.school;
  }

  function startExam(examIdOrObj) {
    const exam = typeof examIdOrObj === 'object' && examIdOrObj ? examIdOrObj : window.getCA4ExamById(examIdOrObj);
    if (!exam) return;

    stopTimer();
    state.activeExam = exam;
    state.essayText = '';
    state.essayWordCount = 0;
    state.essaySubmitted = Boolean(exam.mcqOnly);
    state.essayLocked = Boolean(exam.mcqOnly);
    state.essayElapsedSeconds = 0;
    state.mcqElapsedSeconds = 0;
    state.answers = {};
    state.flagged = {};
    state.eliminated = {};
    state.currentQuestionIndex = 0;
    state.mcqFilter = 'all';
    state.startedAt = Date.now();

    syncTopbarCandidate();
    $('btn-save-essay-only').classList.add('hidden');
    $('btn-submit-essay').classList.remove('hidden');

    if (exam.mcqOnly) {
      state.examPhase = 'mcq';
      state.remainingSeconds = (exam.mcqMinutes || 90) * 60;
      $('timer-label').textContent = exam.isQuickExam ? 'Thời gian Thi nhanh — Trắc nghiệm' : 'Thời gian Phần II — Trắc nghiệm';
      updatePhaseStepper();
      renderMcqPhase();
      applyExamFontSize();
      startTimer();
      switchView('exam-mcq');
      saveDraft();
      return;
    }

    state.examPhase = 'essay'; // Bắt buộc thi tự luận trước!
    state.remainingSeconds = (exam.essayMinutes || 60) * 60; // 60:00 Phần I
    $('timer-label').textContent = 'Thời gian Phần I — Tự luận';

    updatePhaseStepper();
    renderEssayPhase();
    applyExamFontSize();
    startTimer();
    switchView('exam-essay');
    saveDraft();
  }

  function startStandaloneEssayPractice(essayIdx) {
    const essay = (window.CA4_ESSAY_BANK || [])[essayIdx];
    if (!essay) return;

    const saved = getSavedEssaysMap()[String(essayIdx)];
    stopTimer();
    state.activeExam = {
      id: 'essay-practice-' + essayIdx,
      code: 'LUYỆN TỰ LUẬN #' + String(essayIdx + 1).padStart(3, '0'),
      title: 'Luyện viết Tự luận: ' + essay.title,
      essayMinutes: 60,
      mcqMinutes: 0,
      essay: essay,
      questions: []
    };
    state.examPhase = 'essay-practice';
    state.essayText = saved ? saved.text : '';
    state.essayWordCount = saved ? countVietnameseWords(saved.text) : 0;
    state.essaySubmitted = false;
    state.essayLocked = false;
    state.remainingSeconds = 60 * 60;
    state.startedAt = Date.now();

    syncTopbarCandidate();
    $('timer-label').textContent = 'Thời gian luyện Tự luận (60p)';
    $('btn-save-essay-only').classList.remove('hidden');
    $('btn-submit-essay').classList.add('hidden');

    updatePhaseStepper();
    renderEssayPhase();
    if (saved) {
      updateAutosaveTimestamp(`Đã khôi phục bài đã lưu (${state.essayWordCount} từ) — `);
    }
    applyExamFontSize();
    startTimer();
    switchView('exam-essay');
  }

  let phaseEndTimeMs = 0;
  let lastTimerSyncSec = null;
  let autoAdvanceTimer = null;

  function cancelPendingAutoAdvance() {
    if (autoAdvanceTimer) {
      clearTimeout(autoAdvanceTimer);
      autoAdvanceTimer = null;
    }
  }

  function syncTimerNow() {
    if (!phaseEndTimeMs || !state.timerInterval) return;
    const nextRem = Math.max(0, Math.round((phaseEndTimeMs - Date.now()) / 1000));
    const delta = Math.max(0, (lastTimerSyncSec == null ? nextRem : lastTimerSyncSec) - nextRem);
    state.remainingSeconds = nextRem;
    lastTimerSyncSec = nextRem;
    if (state.examPhase === 'essay') state.essayElapsedSeconds += delta;
    if (state.examPhase === 'mcq') state.mcqElapsedSeconds += delta;
    updateTimerDisplay();
    emitCA4Event('ca4:timer-tick', { remainingSeconds: state.remainingSeconds, examPhase: state.examPhase });
    if (
      (state.examPhase === 'essay' || state.examPhase === 'essay-practice') &&
      state.remainingSeconds > 0 &&
      state.remainingSeconds % 60 === 0
    ) {
      updateEssayWordStatusBadge(state.essayWordCount, (state.activeExam && state.activeExam.essay && state.activeExam.essay.minWords) || 500);
    }
    if (state.remainingSeconds > 0 && state.remainingSeconds % 10 === 0 && delta > 0) saveDraft();
    if (state.remainingSeconds <= 0) {
      stopTimer();
      handleTimeUp();
    }
  }

  function startTimer() {
    stopTimer();
    phaseEndTimeMs = Date.now() + Math.max(0, state.remainingSeconds) * 1000;
    lastTimerSyncSec = state.remainingSeconds;
    updateTimerDisplay();
    state.timerInterval = setInterval(syncTimerNow, 500);
  }

  function stopTimer() {
    cancelPendingAutoAdvance();
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
    phaseEndTimeMs = 0;
    lastTimerSyncSec = null;
  }

  function updateTimerDisplay() {
    const el = $('exam-timer');
    if (!el) return;
    el.textContent = formatTimer(state.remainingSeconds);
    el.classList.toggle('danger', state.remainingSeconds <= 300);
  }

  function handleTimeUp() {
    if (state.examPhase === 'essay-practice') {
      showModal(
        'Hết giờ luyện viết Tự luận',
        `<p>Đã hết 60 phút làm bài. Bạn đã viết được <strong>${state.essayWordCount} từ</strong>.</p>`,
        [{ label: 'Xem nhận xét & bài mẫu', className: 'btn btn-primary', onClick: finishEssayPracticeOnly }]
      );
      return;
    }

    if (state.examPhase === 'essay') {
      showModal(
        'Hết thời gian Phần I Tự luận (60 phút)',
        `<p>Theo quy chế thi máy tính Bộ Công an, đã hết 60 phút làm Phần I. Hệ thống tự động khóa bài Tự luận (${state.essayWordCount} từ) và chuyển sang <strong>Phần II: Trắc nghiệm (90 phút)</strong>.</p>`,
        [{ label: 'Vào làm Phần II Trắc nghiệm →', className: 'btn btn-primary', onClick: transitionToMcqPhase }]
      );
      return;
    }

    if (state.examPhase === 'mcq') {
      const isMcqPractice = Boolean(state.activeExam && (state.activeExam.mcqOnly || state.activeExam.isQuickExam));
      showModal(
        isMcqPractice ? 'Hết thời gian luyện Trắc nghiệm' : 'Hết thời gian Phần II Trắc nghiệm (90 phút)',
        isMcqPractice
          ? '<p>Hệ thống tự động chấm điểm bài làm của bạn và hiển thị đáp án, giải thích chi tiết.</p>'
          : '<p>Hệ thống tự động thu bài thi tổ hợp CA4 và lập biên bản xác nhận kết quả.</p>',
        [{ label: 'Xem kết quả ngay', className: 'btn btn-primary', onClick: finalizeFullExam }]
      );
    }
  }

  function updatePhaseStepper() {
    const sEssay = $('step-essay');
    const sMcq = $('step-mcq');
    const sResult = $('step-result');
    [sEssay, sMcq, sResult].forEach((el) => el.classList.remove('active', 'done', 'hidden'));

    const isMcqOnly = Boolean(state.activeExam && state.activeExam.mcqOnly);
    const isEssayOnly = state.examPhase === 'essay-practice';
    if (isMcqOnly) sEssay.classList.add('hidden');
    if (isEssayOnly) sMcq.classList.add('hidden');

    if (state.examPhase === 'essay' || state.examPhase === 'essay-practice') {
      sEssay.classList.add('active');
    } else if (state.examPhase === 'mcq') {
      if (!isMcqOnly) sEssay.classList.add('done');
      sMcq.classList.add('active');
    } else if (state.examPhase === 'result') {
      if (!isMcqOnly) sEssay.classList.add('done');
      if (!isEssayOnly) sMcq.classList.add('done');
      sResult.classList.add('active');
    }
  }

  function applyExamFontSize() {
    const px = state.fontSizePx;
    const essayArea = $('essay-textarea');
    if (essayArea) essayArea.style.fontSize = px + 'px';
    const mcqStage = $('mcq-question-stage');
    if (mcqStage) mcqStage.style.fontSize = px + 'px';
  }

  // ==================== PHASE 1: ESSAY & REALTIME WORD COUNTER ====================
  function renderEssayPhase() {
    const essay = state.activeExam.essay;
    $('essay-topic-title').textContent = essay.title;
    $('essay-stimulus-text').textContent = essay.stimulus;
    $('essay-stimulus-source').textContent = essay.stimulusSource || '';
    $('essay-question-text').textContent = essay.question;
    $('essay-min-words-label').textContent = String(essay.minWords || 500);
    $('word-count-target').textContent = String(essay.minWords || 500);

    const outlineBox = $('essay-outline-box');
    outlineBox.classList.add('hidden');
    outlineBox.innerHTML =
      '<ol style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px;">' +
      (essay.outline || []).map((line) => `<li>${escapeHtml(line)}</li>`).join('') +
      '</ol>';

    const textarea = $('essay-textarea');
    textarea.value = state.essayText;
    textarea.disabled = state.essayLocked;
    const tplBtn = $('btn-insert-essay-template');
    if (tplBtn) tplBtn.classList.toggle('hidden', Boolean(state.essayLocked));
    updateWordCounterUI();
  }

  function getShortInputMode(q) {
    if (!q) return 'text';
    const disp = String(q.displayAnswer || '').trim();
    if (/^\d+$/.test(disp)) return 'numeric';
    if (/^\d+[.,]\d+/.test(disp)) return 'decimal';
    if (/\(nhập\s+số|\(nhập\s+\d+\s+chữ\s+số|bao\s+nhiêu\s+nhận\s+định\s+đúng/i.test(String(q.prompt || ''))) {
      return 'numeric';
    }
    return 'text';
  }

  function updateEssayWordStatusBadge(words, minWords) {
    const badge = $('word-status-badge');
    if (!badge) return;
    const remMins = Math.max(1, Math.ceil((state.remainingSeconds || 0) / 60));
    const showPace = state.examPhase === 'essay' || state.examPhase === 'essay-practice';
    if (words >= minWords) {
      badge.className = 'word-status-badge status-ok';
      badge.textContent = showPace && state.remainingSeconds > 0
        ? `Đạt chuẩn (${words}/${minWords} từ) • còn ${remMins}p rà soát`
        : `Đạt chuẩn tối thiểu (${words}/${minWords} từ)`;
    } else {
      const deficit = minWords - words;
      const pace = showPace && state.remainingSeconds > 60 ? Math.max(1, Math.ceil(deficit / remMins)) : 0;
      badge.className = 'word-status-badge status-warn';
      badge.textContent = pace
        ? `Thiếu ${deficit} từ • cần ~${pace} từ/phút (${remMins}p còn lại)`
        : `Còn thiếu ${deficit} từ để đạt mốc ${minWords} từ`;
    }
  }

  function updateWordCounterUI() {
    const area = $('essay-textarea');
    if (!area) return;
    const text = area.value;
    state.essayText = text;
    if (wordCounterRafId) return;
    const runCalc = () => {
      wordCounterRafId = null;
      const curText = ($('essay-textarea') && $('essay-textarea').value) || '';
      state.essayText = curText;
      if (curText === lastWordCounterText && state.examPhase !== 'essay' && state.examPhase !== 'essay-practice') return;
      lastWordCounterText = curText;
      const minWords = (state.activeExam && state.activeExam.essay.minWords) || 500;
      const words = countVietnameseWords(curText);
      const chars = curText.length;
      const paras = countParagraphs(curText);
      state.essayWordCount = words;

      const wcEl = $('word-count-value');
      const ccEl = $('char-count-value');
      const pcEl = $('para-count-value');
      if (wcEl) wcEl.textContent = String(words);
      if (ccEl) ccEl.textContent = String(chars);
      if (pcEl) pcEl.textContent = String(paras);

      const pct = Math.min(100, Math.round((words / minWords) * 100));
      const fillEl = $('word-progress-fill');
      if (fillEl) fillEl.style.width = pct + '%';

      updateEssayWordStatusBadge(words, minWords);
      emitCA4Event('ca4:essay-input', {
        text: curText,
        words: words,
        chars: chars,
        paras: paras,
        essay: state.activeExam && state.activeExam.essay,
        examId: state.activeExam && state.activeExam.id
      });
    };
    if (typeof window.requestAnimationFrame === 'function') {
      wordCounterRafId = window.requestAnimationFrame(runCalc);
    } else {
      runCalc();
    }
  }

  function handleRequestSubmitEssay() {
    const area = $('essay-textarea');
    if (area) {
      state.essayText = area.value;
      state.essayWordCount = countVietnameseWords(state.essayText);
    }
    const minWords = (state.activeExam && state.activeExam.essay.minWords) || 500;
    const words = state.essayWordCount;
    const warningHtml =
      words < minWords
        ? `<p class="ui-crimson-ink" style="font-weight:600;">Cảnh báo: Bài viết hiện mới đạt <strong>${words}</strong> từ (chưa đạt mốc tối thiểu ${minWords} từ theo quy định bài thi BCA).</p>`
        : `<p class="ui-emerald-ink" style="font-weight:600;">Bài viết của bạn đã đạt <strong>${words}</strong> từ (đạt chuẩn tối thiểu ${minWords} từ).</p>`;

    const lockNotice = state.strictMode
      ? '<p>Theo quy trình thi máy tính Bộ Công an, sau khi nộp Phần I sẽ <strong>KHÓA bài Tự luận</strong> và bắt đầu đếm giờ <strong>Phần II: Trắc nghiệm (90:00 — 60 câu)</strong>.</p>'
      : '<p>Bạn đang ở chế độ ôn luyện linh hoạt. Hệ thống sẽ chuyển sang Phần II Trắc nghiệm (90:00).</p>';

    showModal(
      'Xác nhận nộp Phần I (Tự luận) & Chuyển sang Trắc nghiệm',
      warningHtml + lockNotice,
      [
        { label: 'Ở lại viết tiếp', className: 'btn btn-outline' },
        {
          label: 'Xác nhận chuyển sang Phần II Trắc nghiệm →',
          className: 'btn btn-primary',
          onClick: transitionToMcqPhase
        }
      ]
    );
  }

  function transitionToMcqPhase() {
    state.essaySubmitted = true;
    if (state.strictMode) {
      state.essayLocked = true;
    }
    state.examPhase = 'mcq';
    state.currentQuestionIndex = 0;
    state.mcqFilter = 'all';
    // Start dedicated 90-minute timer for Phần II Trắc nghiệm
    state.remainingSeconds = (state.activeExam.mcqMinutes || 90) * 60;
    $('timer-label').textContent = 'Thời gian Phần II — Trắc nghiệm';

    updatePhaseStepper();
    renderMcqPhase();
    applyExamFontSize();
    startTimer();
    switchView('exam-mcq');
    saveDraft();
  }

  function buildOfficialBca2026Samples() {
    const sample1 = [
      {
        label: 'Mở bài • 2–3đ',
        text: 'Trong suốt sự nghiệp cách mạng, Chủ tịch Hồ Chí Minh luôn xem thanh niên là rường cột của nước nhà, là lực lượng xung kích tiếp nối con đường độc lập dân tộc gắn liền với chủ nghĩa xã hội. Trích trong Hồ Chí Minh toàn tập, Tập 12, trang 519 (được chọn làm ngữ liệu Đề tham khảo BCA 6/2026), Người căn dặn: “Tương lai thuộc về thanh niên. Tương lai là cách mạng luôn tiến lên. Là chủ của tương lai, thanh niên không thể không có lý tưởng cao cả. Vì vậy thanh niên phải có cuộc sống chính trị tích cực và cách mạng.” Lời dạy ấy khẳng định rõ sứ mệnh lịch sử và yêu cầu tu dưỡng chính trị của thế hệ trẻ trong mọi giai đoạn phát triển của đất nước.'
      },
      {
        label: 'Giải thích đoạn trích • 5–6đ',
        text: 'Đoạn trích chứa đựng ba tầng ý gắn kết chặt chẽ. Trước hết, “tương lai thuộc về thanh niên” và “cách mạng luôn tiến lên” nhấn mạnh thanh niên không chỉ là người thụ hưởng thành quả quá khứ mà còn là chủ thể trực tiếp kiến tạo vận mệnh dân tộc trước những biến đổi không ngừng. Tiếp đó, “lý tưởng cao cả” là mục tiêu sống vượt lên trên toan tính cá nhân nhỏ hẹp, hướng tới độc lập dân tộc, hạnh phúc Nhân dân và sự phồn vinh của đất nước. Từ nền tảng ấy, “cuộc sống chính trị tích cực và cách mạng” đòi hỏi người trẻ phải có lập trường kiên định, bản lĩnh vững vàng, quan tâm sâu sắc đến vận nước và sẵn sàng hành động vì lợi ích chung chứ không thờ ơ, đứng ngoài dòng chảy thời đại.'
      },
      {
        label: 'Bàn luận & Liên hệ thanh niên hiện nay • 12–14đ',
        text: 'Bước vào giai đoạn đất nước đẩy mạnh chuyển đổi số, phát triển kinh tế tri thức và tinh gọn bộ máy hành chính theo hướng hiệu lực, hiệu quả, lời căn dặn của Bác càng mang tính thời sự sâu sắc. Thực tế chứng minh hàng triệu thanh niên Việt Nam đang phát huy tốt vai trò “người làm chủ tương lai” qua phong trào khởi nghiệp sáng tạo, nghiên cứu khoa học, xung kích giữ gìn an ninh trật tự tại cơ sở và hỗ trợ người dân tiếp cận dịch vụ công trực tuyến. Đối với thế hệ trẻ định hướng dự tuyển hệ Văn bằng 2 Công an nhân dân, yêu cầu về “lý tưởng cao cả” và “cuộc sống chính trị tích cực” càng đặc biệt thiết thực: người chiến sĩ tương lai phải kết hợp hài hòa tri thức chuyên môn dân sự với bản lĩnh chính trị kiên định, tuyệt đối trung thành với Đảng, Tổ quốc và Nhân dân, sẵn sàng nhận và hoàn thành mọi nhiệm vụ khó khăn.'
      },
      {
        label: 'Phản đề & Giải pháp • 5–6đ',
        text: 'Tuy vậy, vẫn cần thẳng thắn phê phán một bộ phận người trẻ sống thiếu mục tiêu, chạy theo hưởng thụ thực dụng hoặc rơi vào tình trạng “nhạt Đảng, khô Đoàn, xa rời chính trị”, dễ bị tác động bởi thông tin xấu độc trên không gian mạng. Để hiện thực hóa lời dạy của Bác, mỗi thanh niên cần chủ động học tập nâng cao lý luận chính trị và hiểu biết Hiến pháp, pháp luật; rèn luyện tư duy tỉnh táo khi tiếp nhận thông tin số; đồng thời kiên trì tu dưỡng đạo đức, tác phong kỷ luật theo Sáu điều Bác Hồ dạy Công an nhân dân và tích cực tham gia các hoạt động cộng đồng ngay từ cơ sở.'
      },
      {
        label: 'Kết bài • 2–3đ',
        text: 'Lời căn dặn của Chủ tịch Hồ Chí Minh trong Tập 12 vẫn nguyên giá trị soi đường cho thanh niên Việt Nam hôm nay. Giữ vững lý tưởng cao cả, sống có trách nhiệm chính trị và cống hiến bằng hành động cụ thể chính là cách thiết thực nhất để mỗi người trẻ — nhất là thí sinh dự thi Tổ hợp CA4 — xứng đáng với niềm tin yêu của Đảng, Nhà nước và Nhân dân.'
      }
    ];

    const sample2 = [
      {
        label: 'Mở bài • 2–3đ',
        text: 'Một dân tộc chỉ thực sự vững mạnh khi thế hệ trẻ biết nhìn xa hơn lợi ích trước mắt để gắn tương lai cá nhân với vận mệnh đất nước. Đó cũng là tinh thần xuyên suốt trong lời dạy của Chủ tịch Hồ Chí Minh được trích từ Hồ Chí Minh toàn tập, Tập 12, trang 519: “Tương lai thuộc về thanh niên. Tương lai là cách mạng luôn tiến lên. Là chủ của tương lai, thanh niên không thể không có lý tưởng cao cả. Vì vậy thanh niên phải có cuộc sống chính trị tích cực và cách mạng.” Đặt giữa bối cảnh xã hội nhiều cơ hội lẫn thách thức hiện nay, thông điệp này là lời nhắc nhở thẳng thắn về trách nhiệm công dân và bản lĩnh chính trị của người trẻ.'
      },
      {
        label: 'Giải thích đoạn trích • 5–6đ',
        text: 'Vì sao Bác lại gắn chặt “tương lai” với “lý tưởng cao cả” và “cuộc sống chính trị tích cực, cách mạng”? Bởi nếu ví đất nước như con tàu đang vượt sóng, thanh niên chính là những người cầm lái kế cận; cách mạng luôn vận động đi lên nên người trẻ không thể đứng yên hay an phận. Có lý tưởng cao cả giúp thanh niên phân biệt rõ điều đáng theo đuổi với những giá trị hào nhoáng nhất thời. Còn cuộc sống chính trị tích cực không phải là nói lời khẩu hiệu suông, mà là năng lực nhận thức đúng chủ trương của Đảng, chính sách, pháp luật của Nhà nước, dám bảo vệ lẽ phải và hành động thiết thực vì cộng đồng.'
      },
      {
        label: 'Bàn luận & Phản biện thực tiễn • 12–14đ',
        text: 'Nhìn thẳng vào đời sống đương đại, bên cạnh rất nhiều tấm gương trí thức trẻ, chiến sĩ trẻ ngày đêm cống hiến nơi biên giới, hải đảo, trên mặt trận chuyển đổi số và phòng chống tội phạm mạng, không ít bạn trẻ lại ngộ nhận rằng “chính trị là việc của người khác, mình chỉ cần lo kiếm sống cá nhân”. Quan niệm ấy tạo ra khoảng trống nguy hiểm: khi thờ ơ trước các vấn đề chung của đất nước, người trẻ dễ trở nên thụ động, thậm chí bị lôi kéo bởi các luận điệu xuyên tạc, kích động trên mạng xã hội. Ngược lại, một thế hệ thanh niên tỉnh táo, có lý tưởng phụng sự và hiểu biết pháp luật sẽ chính là “lá chắn mềm” vững chắc bảo vệ nền tảng tư tưởng và giữ vững kỷ cương xã hội. Với thí sinh có hoài bão bước vào lực lượng Công an nhân dân, thái độ bàng quan chính trị là điều hoàn toàn không thể chấp nhận.'
      },
      {
        label: 'Giải pháp & Liên hệ bản thân • 5–6đ',
        text: 'Điều quan trọng nhất là biến nhận thức đúng thành kỷ luật sống hằng ngày. Mỗi người trẻ cần bắt đầu từ những việc làm cụ thể: học tập nghiêm túc để làm chủ tri thức chuyên môn và công nghệ; kiểm chứng nguồn tin trước khi chia sẻ trên mạng xã hội; gương mẫu tuân thủ Hiến pháp, pháp luật từ giao thông đến công vụ; và không ngừng tự soi, tự sửa để giữ gìn sự liêm chính, tận tụy. Nếu vinh dự được rèn luyện trong môi trường Công an nhân dân, tinh thần “vì nước quên thân, vì dân phục vụ” phải trở thành thước đo cho mọi quyết định và hành động của bản thân.'
      },
      {
        label: 'Kết bài • 2–3đ',
        text: 'Tương lai không tự nhiên trở nên tươi sáng nếu thiếu đi bản lĩnh và khát vọng của người làm chủ nó. Khắc ghi lời dạy của Chủ tịch Hồ Chí Minh, mỗi thanh niên hôm nay cần nuôi dưỡng lý tưởng cách mạng trong sáng, sống tích cực, trách nhiệm và hành động kiên định để đóng góp xứng đáng vào hành trình phát triển đất nước phồn vinh, an toàn và văn minh.'
      }
    ];

    return { sample1, sample2 };
  }

  function extractCoreEssayIssue(essay) {
    const rawQ = String(essay.question || '').trim();
    const cleaned = rawQ
      .replace(/^Từ ngữ liệu trên,\s*/i, '')
      .replace(/^Anh\/chị hãy viết\s+(?:một\s+)?bài(?:\s+văn)?\s+nghị luận(?:\s+xã hội)?\s*(?:\([^)]*\))?\s*/i, '')
      .replace(/^(?:trình bày(?:\s+cách hiểu|\s+suy nghĩ)?(?:\s+của mình)?\s+về|bàn về vấn đề:?|bàn về|phân tích)\s*/i, '')
      .replace(/\.$/, '')
      .trim();
    return cleaned || String(essay.title || '').trim();
  }

  function isOfficialBca2026Essay(essay) {
    if (!essay) return false;
    const src = String(essay.stimulusSource || '');
    const ttl = String(essay.title || '');
    return /Đề\s+(?:thi\s+)?tham\s+khảo\s+BCA\s+6\/2026/i.test(src) || /Đề\s+tham\s+khảo\s+BCA\s+6\/2026/i.test(ttl);
  }

  function buildFullSampleEssayParagraphs(essay) {
    if (isOfficialBca2026Essay(essay)) return buildOfficialBca2026Samples().sample1;

    const title = String(essay.title || '').trim();
    const stimulus = String(essay.stimulus || '').trim();
    const source = String(essay.stimulusSource || '').trim();
    const outline = Array.isArray(essay.outline) ? essay.outline : [];
    const excerpt = String(essay.sampleExcerpt || '').trim();
    const coreIssue = extractCoreEssayIssue(essay);

    const cleanPoint = (raw) =>
      String(raw || '')
        .replace(/^\d+\.\s*/, '')
        .replace(/^[^:]+:\s*/, '')
        .replace(/\.$/, '')
        .trim();

    const pExplain = cleanPoint(outline[1] || outline[0] || '');
    const pDiscuss = cleanPoint(outline[2] || '');
    const pSolution = cleanPoint(outline[3] || '');
    const pEnd = cleanPoint(outline[4] || '');

    const p1 = excerpt && !excerpt.endsWith('...')
      ? excerpt
      : `Trong tiến trình xây dựng Nhà nước pháp quyền xã hội chủ nghĩa Việt Nam hiện nay, những yêu cầu về đạo đức công dân, bản lĩnh chính trị và kỷ cương pháp luật luôn giữ vị trí then chốt. ${stimulus ? `Đề bài đặt ra vấn đề từ ngữ liệu${source ? ' (' + source + ')' : ''}: “${stimulus.replace(/\.$/, '')}.” ` : ''}Từ gợi mở đó, bài viết tập trung bàn luận về ${coreIssue}.`;

    const p2 = `Trước hết, cần nhận thức rõ nội hàm cốt lõi của vấn đề “${title}”. ${pExplain ? pExplain.charAt(0).toUpperCase() + pExplain.slice(1) + '.' : 'Đây là chuẩn mực gắn liền giữa nhận thức lý luận đúng đắn và hành động tự giác trong thực tế.'} Nhìn vào thực tiễn đời sống, đại đa số công dân và thế hệ trẻ đều tích cực tu dưỡng, tôn trọng Hiến pháp và pháp luật; song vẫn còn một bộ phận thiếu bản lĩnh, dễ chạy theo lợi ích trước mắt hoặc thờ ơ trước trách nhiệm chung. Nhận diện thẳng thắn cả hai mặt là cơ sở để hành động đúng hướng.`;

    const p3 = `Bàn sâu hơn về ý nghĩa và tác động của vấn đề đối với xã hội và công tác bảo đảm an ninh, trật tự, có thể khẳng định: ${pDiscuss ? pDiscuss.charAt(0).toLowerCase() + pDiscuss.slice(1) + '.' : 'khi giá trị đúng đắn được đề cao, niềm tin của Nhân dân vào pháp luật và bộ máy công quyền sẽ được củng cố vững chắc.'} Ngược lại, mọi biểu hiện lệch chuẩn, vô cảm hoặc làm việc hình thức đều dễ tạo kẽ hở cho vi phạm và tiêu cực nảy sinh. Đối với thí sinh dự tuyển Văn bằng 2 Công an nhân dân, hiểu sâu “${title}” có ý nghĩa trực tiếp: người giữ gìn pháp luật trước hết phải là tấm gương sáng về đạo đức, kỷ luật và tinh thần phụng sự Nhân dân.`;

    const p4 = `Tuy nhiên, cần phê phán tư tưởng cực đoan, nói suông thiếu hành động hoặc đổ lỗi cho hoàn cảnh khách quan. Để chuyển hóa nhận thức thành kết quả thực chất, cần thực hiện đồng bộ các giải pháp trọng tâm: ${pSolution ? pSolution.charAt(0).toLowerCase() + pSolution.slice(1) + '.' : 'tự giác học tập pháp luật, rèn luyện bản lĩnh trước thông tin đa chiều, giữ vững kỷ luật tại cơ quan, gia đình và khu dân cư.'} Đồng thời, cộng đồng và các cơ quan chức năng cần đẩy mạnh tuyên truyền, nêu gương người tốt việc tốt và xử lý nghiêm hành vi vi phạm.`;

    const p5 = `Tóm lại, “${title}” là bài học nhận thức giàu ý nghĩa đối với mỗi công dân trong kỷ nguyên phát triển mới. ${pEnd ? pEnd.charAt(0).toUpperCase() + pEnd.slice(1) + '.' : 'Bản thân mỗi thí sinh Văn bằng 2 CAND cần bắt đầu tu dưỡng từ những việc nhỏ nhất hằng ngày để xứng đáng với niềm tin của Đảng, Nhà nước và Nhân dân.'}`;

    return [
      { label: 'Mở bài • 2–3đ', text: p1 },
      { label: 'Giải thích ngữ liệu & Thực trạng • 5–6đ', text: p2 },
      { label: 'Bàn luận & Liên hệ CAND • 12–14đ', text: p3 },
      { label: 'Phản đề & Giải pháp • 5–6đ', text: p4 },
      { label: 'Kết bài • 2–3đ', text: p5 }
    ];
  }

  function buildSecondSampleEssayParagraphs(essay) {
    if (isOfficialBca2026Essay(essay)) return buildOfficialBca2026Samples().sample2;

    const title = String(essay.title || '').trim();
    const stimulus = String(essay.stimulus || '').trim();
    const outline = Array.isArray(essay.outline) ? essay.outline : [];
    const category = getEssayCategory(essay);
    const coreIssue = extractCoreEssayIssue(essay);

    const cleanPoint = (raw) =>
      String(raw || '')
        .replace(/^\d+\.\s*/, '')
        .replace(/^[^:]+:\s*/, '')
        .replace(/\.$/, '')
        .trim();

    const p1 = cleanPoint(outline[0] || '');
    const p2 = cleanPoint(outline[1] || '');
    const p3 = cleanPoint(outline[2] || '');
    const p4 = cleanPoint(outline[3] || '');
    const p5 = cleanPoint(outline[4] || '');

    const opening = `Có những chuẩn mực nhìn trên lý thuyết rất giản dị nhưng chỉ bộc lộ hết giá trị khi mỗi cá nhân đối diện với lựa chọn thực tế. ${stimulus ? `Đoạn trích trong đề gợi lên một trăn trở đáng suy ngẫm: “${stimulus.replace(/\.$/, '')}.” ` : ''}Trước đòi hỏi ngày càng cao của đời sống xã hội và sự nghiệp bảo vệ an ninh, trật tự, suy nghĩ về ${coreIssue} mang ý nghĩa thiết thực hơn bao giờ hết${p1 ? ' — trước hết từ góc độ ' + p1.charAt(0).toLowerCase() + p1.slice(1) : ''}.`;

    const analysis = `Xét tận gốc rễ vấn đề thuộc chuyên đề ${category}, cốt lõi cần làm rõ nằm ở mối quan hệ giữa hiểu đúng và làm đúng. ${p2 ? 'Cụ thể, ' + p2.charAt(0).toLowerCase() + p2.slice(1) + '.' : ''} Trong môi trường thông tin mở và nhịp sống nhanh hiện nay, người thiếu nền tảng tri thức pháp lý và kỷ luật tự thân rất dễ rơi vào sự lệch pha: biết điều đúng nhưng ngại làm, hoặc hùa theo cảm xúc đám đông mà quên mất ranh giới trách nhiệm công dân. Chỉ khi bóc tách rõ nguyên nhân ấy mới tìm được lời giải bền vững.`;

    const counter = `Bàn luận theo hướng phản biện tỉnh táo, chúng ta cần tránh cả hai thái cực sai lầm. Một mặt, không biến “${title}” thành khẩu hiệu hình thức xa rời thực tế; mặt khác, không viện cớ khó khăn để thỏa hiệp với cái sai, buông lỏng kỷ cương hay thờ ơ trước lợi ích cộng đồng. ${p3 ? 'Trọng tâm cần khẳng định là: ' + p3.charAt(0).toLowerCase() + p3.slice(1) + '.' : ''} Đặc biệt với những người nuôi khát vọng đứng trong hàng ngũ Công an nhân dân, sự kết hợp giữa bản lĩnh nguyên tắc theo Hiến pháp, pháp luật với tấm lòng nhân văn, gần dân chính là thước đo thuyết phục nhất của phẩm chất nghề nghiệp.`;

    const action = `Từ nhận thức đó, lộ trình hành động phải cụ thể và kiên trì. ${p4 ? p4.charAt(0).toUpperCase() + p4.slice(1) + '.' : 'Mỗi cá nhân cần rèn thói quen kiểm chứng thông tin, cập nhật quy định pháp luật mới và tự giác chấp hành kỷ luật.'} Bên cạnh nỗ lực tự thân, cần đề cao trách nhiệm nêu gương của người đứng đầu, minh bạch trong giải quyết công việc và lan tỏa những hành động tử tế để tạo sức thuyết phục tự nhiên trong cộng đồng.`;

    const closing = `Sau tất cả, giá trị lâu bền của “${title}” được khẳng định không phải bằng lời nói hoa mỹ mà bằng từng lựa chọn ngay thẳng mỗi ngày. ${p5 ? p5.charAt(0).toUpperCase() + p5.slice(1) + '.' : ''} Khi tri thức pháp luật, đạo đức liêm chính và tinh thần phụng sự cùng song hành, mỗi công dân trẻ sẽ góp phần xây dựng xã hội kỷ cương, an toàn và phát triển bền vững.`;

    return [
      { label: 'Mở bài • 2–3đ', text: opening },
      { label: 'Giải thích & Nguyên nhân gốc rễ • 5–6đ', text: analysis },
      { label: 'Bàn luận & Phản biện CAND • 12–14đ', text: counter },
      { label: 'Giải pháp hành động cụ thể • 5–6đ', text: action },
      { label: 'Kết bài • 2–3đ', text: closing }
    ];
  }

  function buildEssaySolutionDetailHtml(essay, userText, userWords, showUserSection) {
    const minW = essay.minWords || 500;
    const paragraphs1 = buildFullSampleEssayParagraphs(essay);
    const paragraphs2 = buildSecondSampleEssayParagraphs(essay);
    const sampleWords1 = countVietnameseWords(paragraphs1.map((p) => p.text).join('\n\n'));
    const sampleWords2 = countVietnameseWords(paragraphs2.map((p) => p.text).join('\n\n'));
    const cleanText = String(userText || '').trim();
    const wCount = typeof userWords === 'number' ? userWords : countVietnameseWords(cleanText);
    const sampleUid = 'sample-' + Math.random().toString(36).slice(2, 8);

    const renderSampleProse = (list) =>
      list
        .map(
          (p) =>
            `<p><strong class="essay-sample-label">[${escapeHtml(p.label)}]</strong> ${escapeHtml(p.text)}</p>`
        )
        .join('');

    const userSectionHtml = showUserSection
      ? `
        <div class="essay-solution-section is-user">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <h4 style="margin:0;">Bài viết của bạn đã lưu</h4>
            <span class="badge ${wCount >= minW ? 'badge-emerald' : 'badge-crimson'}">${wCount} / ${minW} từ tối thiểu</span>
          </div>
          <div class="essay-submitted-text" style="max-height:220px;">${escapeHtml(cleanText || '(Bạn chưa nhập nội dung bài viết cho đề này)')}</div>
        </div>
      `
      : '';

    return `
      <div class="essay-solution-section" style="margin-top:0;">
        <div style="margin-bottom:6px;"><span class="badge badge-gold" style="font-size:11.5px;">Chuyên đề: ${escapeHtml(getEssayCategory(essay))}</span></div>
        <h4>Đề bài: ${escapeHtml(essay.title)}</h4>
        ${essay.stimulus ? `<p class="essay-stimulus-quote">“${escapeHtml(essay.stimulus)}”</p>` : ''}
        ${essay.stimulusSource ? `<div class="essay-stimulus-source">Nguồn ngữ liệu: ${escapeHtml(essay.stimulusSource)}</div>` : ''}
        <p style="margin:0;"><strong>Yêu cầu:</strong> ${escapeHtml(essay.question)}</p>
      </div>

      ${userSectionHtml}

      <div class="essay-solution-section">
        <h4>Đáp án chi tiết &amp; Biểu điểm chuẩn Bộ Công an (30 điểm)</h4>
        <div class="essay-rubric-grid">
          <div class="essay-rubric-card">
            <strong>1. Hình thức &amp; Dung lượng (5,0đ):</strong> Đủ ≥ ${minW} chữ, bố cục 3 phần rõ ràng, diễn đạt mạch lạc, chuẩn chính tả.
          </div>
          <div class="essay-rubric-card">
            <strong>2. Nội dung lập luận (15,0đ):</strong> Giải thích đúng khái niệm, phân tích thực trạng đa chiều, lập luận thuyết phục.
          </div>
          <div class="essay-rubric-card">
            <strong>3. Thực tiễn &amp; Liên hệ CAND (10,0đ):</strong> Dẫn chứng thực tế chuẩn xác, liên hệ trách nhiệm công dân &amp; chiến sĩ CAND.
          </div>
        </div>
        <strong style="font-size:13.5px;">Các luận điểm cốt lõi cần đạt trong bài viết:</strong>
        <ol style="margin:6px 0 0;padding-left:20px;display:flex;flex-direction:column;gap:6px;font-size:13.5px;">
          ${(essay.outline || []).map((line) => `<li>${escapeHtml(line)}</li>`).join('')}
        </ol>
      </div>

      <div class="essay-solution-section is-sample" data-sample-group="${sampleUid}">
        <div class="sample-essay-head">
          <h4 style="margin:0;">Bài văn mẫu tham khảo (2 bài)</h4>
          <button type="button" class="btn btn-outline btn-sm" data-copy-sample-essay="${sampleUid}">Sao chép bài đang xem</button>
        </div>
        <div class="sample-essay-tabs" role="tablist" aria-label="Chọn bài văn mẫu tham khảo">
          <button type="button" class="sample-essay-tab active" role="tab" aria-selected="true" data-sample-tab="1">
            Bài mẫu 1: Chuẩn mực (${sampleWords1} từ)
          </button>
          <button type="button" class="sample-essay-tab" role="tab" aria-selected="false" data-sample-tab="2">
            Bài mẫu 2: Phản biện &amp; Thực tiễn (${sampleWords2} từ)
          </button>
        </div>
        <div class="sample-essay-panel" data-sample-panel="1">
          <div class="sample-essay-prose">${renderSampleProse(paragraphs1)}</div>
        </div>
        <div class="sample-essay-panel hidden" data-sample-panel="2">
          <div class="sample-essay-prose">${renderSampleProse(paragraphs2)}</div>
        </div>
      </div>
    `;
  }

  function openEssaySolutionModal(essayIdx, overrideUserText, overrideWords, allowEditButton) {
    const essay = (window.CA4_ESSAY_BANK || [])[essayIdx];
    if (!essay) return;
    const saved = getSavedEssaysMap()[String(essayIdx)];
    const userText = overrideUserText !== undefined ? overrideUserText : saved ? saved.text : '';
    const userWords = overrideWords !== undefined ? overrideWords : saved ? saved.wordCount : 0;
    const showUser = overrideUserText !== undefined || Boolean(saved && saved.text && saved.text.trim().length > 0);
    const bodyHtml = buildEssaySolutionDetailHtml(essay, userText, userWords, showUser);

    const buttons = [
      {
        label: '🔊 Đọc đề & bài mẫu',
        className: 'btn btn-outline',
        keepOpen: true,
        onClick: () => emitCA4Event('ca4:speak-essay-sample', { essay: essay })
      }
    ];
    if (allowEditButton !== false) {
      buttons.push({
        label: saved && saved.text ? 'Mở phòng viết tiếp bài này' : 'Mở phòng viết thử đề này',
        className: 'btn btn-outline',
        onClick: () => startStandaloneEssayPractice(essayIdx)
      });
    }
    buttons.push({ label: 'Đóng', className: 'btn btn-primary' });

    showModal(
      `Chi tiết Đáp án & Bài mẫu Tự luận (#${String(essayIdx + 1).padStart(3, '0')})`,
      bodyHtml,
      buttons,
      true
    );
  }

  function finishEssayPracticeOnly() {
    stopTimer();
    const area = $('essay-textarea');
    if (area) {
      state.essayText = area.value;
      state.essayWordCount = countVietnameseWords(state.essayText);
    }
    const essay = state.activeExam.essay;
    const words = state.essayWordCount;
    const minW = essay.minWords || 500;
    const idx = parseInt(String(state.activeExam.id || '').replace('essay-practice-', ''), 10);
    if (!isNaN(idx)) {
      saveStandaloneEssayRecord(idx, state.essayText, words);
      updateAutosaveTimestamp(`Đã lưu bài viết (${words} từ) lúc `);
      emitCA4Event('ca4:essay-saved', { essayIdx: idx, words: words });
    }

    showModal(
      `Đã lưu bài (${words}/${minW} từ) & Chi tiết đáp án Tự luận`,
      buildEssaySolutionDetailHtml(essay, state.essayText, words, true),
      [
        { label: 'Tiếp tục viết thêm', className: 'btn btn-outline' },
        {
          label: 'Về kho đề Tự luận',
          className: 'btn btn-primary',
          onClick: () => switchView('essay-bank')
        }
      ],
      true
    );
  }

  // ==================== PHASE 2: MCQ (60 QUESTIONS) ====================
  function isQuestionAnswered(q) {
    const val = state.answers[q.id];
    if (q.type === 'short') {
      return typeof val === 'string' && val.trim().length > 0;
    }
    return typeof val === 'number';
  }

  function getFilteredQuestionIndices() {
    const qs = state.activeExam.questions;
    const indices = [];
    for (let i = 0; i < qs.length; i++) {
      const q = qs[i];
      if (state.mcqFilter === 'all') indices.push(i);
      else if (state.mcqFilter === 'unanswered') {
        if (!isQuestionAnswered(q)) indices.push(i);
      } else if (state.mcqFilter === 'flagged') {
        if (state.flagged[q.id]) indices.push(i);
      } else if (q.type === state.mcqFilter) {
        indices.push(i);
      }
    }
    return indices;
  }

  function renderMcqPhase() {
    const qs = state.activeExam.questions;
    const answeredCount = qs.filter(isQuestionAnswered).length;
    const unansweredCount = qs.length - answeredCount;
    const flaggedCount = qs.filter((item) => Boolean(state.flagged[item.id])).length;
    $('mcq-answered-count').textContent = String(answeredCount);
    $('mcq-total-count').textContent = String(qs.length);

    const unansEl = $('mcq-unanswered-badge');
    if (unansEl) unansEl.textContent = String(unansweredCount);
    const flagEl = $('mcq-flagged-badge');
    if (flagEl) flagEl.textContent = String(flaggedCount);
    const allTabEl = document.querySelector('.mcq-filter-tabs [data-part="all"]');
    if (allTabEl) allTabEl.textContent = `Tất cả (${qs.length})`;
    const sidebarTitle = document.querySelector('.sidebar-header h3');
    if (sidebarTitle) sidebarTitle.textContent = `Bảng câu hỏi (${qs.length} câu)`;

    $('essay-locked-badge').textContent = state.activeExam.mcqOnly
      ? 'Chế độ Chỉ thi Trắc nghiệm'
      : state.essayLocked
      ? `Phần I Tự luận (${state.essayWordCount} từ): Đã nộp & Khóa`
      : `Phần I Tự luận (${state.essayWordCount} từ): Đã lưu`;

    document.querySelectorAll('#view-exam-mcq .filter-tab').forEach((tab) => {
      if (tab.dataset.part) {
        tab.classList.toggle('active', tab.dataset.part === state.mcqFilter);
      }
    });

    const q = qs[state.currentQuestionIndex];
    if (!q) return;

    if (q.type === 'single') {
      const singleQs = qs.filter((item) => item.type === 'single');
      const sMin = singleQs.length ? singleQs[0].id : 1;
      const sMax = singleQs.length ? singleQs[singleQs.length - 1].id : 48;
      $('mcq-part-title').textContent = `Dạng 1 — Trắc nghiệm khách quan 4 lựa chọn (Câu ${sMin}${sMax !== sMin ? ' – ' + sMax : ''})`;
    } else if (q.type === 'group') {
      const groupQs = qs.filter((item) => item.type === 'group');
      const gMin = groupQs.length ? groupQs[0].id : 49;
      const gMax = groupQs.length ? groupQs[groupQs.length - 1].id : 54;
      $('mcq-part-title').textContent = `Dạng 2 — Câu hỏi trắc nghiệm dạng nhóm ngữ liệu (Câu ${gMin}${gMax !== gMin ? ' – ' + gMax : ''})`;
    } else {
      const shortQs = qs.filter((item) => item.type === 'short');
      const shMin = shortQs.length ? shortQs[0].id : 55;
      const shMax = shortQs.length ? shortQs[shortQs.length - 1].id : 60;
      $('mcq-part-title').textContent = `Dạng 3 — Câu hỏi trắc nghiệm trả lời ngắn (Câu ${shMin}${shMax !== shMin ? ' – ' + shMax : ''})`;
    }

    // Update dynamic part tab counts for non-standard/quick exams
    const setPartTab = (part, label, count) => {
      const el = document.querySelector(`.mcq-filter-tabs [data-part="${part}"]`);
      if (!el) return;
      el.classList.toggle('hidden', count === 0);
      if (count > 0) el.textContent = `${label} (${count})`;
    };
    const cSingle = qs.filter((item) => item.type === 'single').length;
    const cGroup = qs.filter((item) => item.type === 'group').length;
    const cShort = qs.filter((item) => item.type === 'short').length;
    setPartTab('single', 'Dạng 1', cSingle);
    setPartTab('group', 'Dạng 2', cGroup);
    setPartTab('short', 'Dạng 3', cShort);

    renderCurrentQuestionCard(q);
    renderMcqNavigator();
    updateMcqFooterButtons();
  }

  function renderCurrentQuestionCard(q) {
    const stage = $('mcq-question-stage');
    const letters = ['A', 'B', 'C', 'D'];
    let html = '';

    if (q.type === 'group') {
      html += `
        <div class="group-passage-card">
          <h4>${escapeHtml(q.groupTitle || 'Ngữ liệu tình huống pháp lý')}</h4>
          <p>${escapeHtml(q.passage)}</p>
        </div>
      `;
    }

    const curMcqKey = `${state.activeExam ? state.activeExam.id : ''}:${q.id}`;
    const shouldAnimateQ = curMcqKey !== lastRenderedMcqKey;
    lastRenderedMcqKey = curMcqKey;
    html += `<div class="question-card${shouldAnimateQ ? ' is-q-enter' : ''}">`;
    html += `
      <div class="question-meta-row">
        <span class="q-number">Câu ${q.id} / ${state.activeExam.questions.length}</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button type="button" class="btn btn-outline btn-sm" id="btn-exam-speak-q" title="Đọc câu hỏi và các phương án (phím R)">🔊 Đọc câu hỏi</button>
          <button type="button" class="btn btn-outline btn-sm" id="btn-exam-star" title="Lưu câu hỏi vào Flashcard cá nhân (phím S)">☆ Lưu thẻ</button>
          <span class="q-level">${escapeHtml(q.topic)}</span>
          <span class="q-level">${escapeHtml(q.level)}</span>
        </div>
      </div>
      <p class="q-prompt">${escapeHtml(q.prompt)}</p>
    `;

    if (q.type === 'short') {
      const currentVal = typeof state.answers[q.id] === 'string' ? state.answers[q.id] : '';
      const mode = getShortInputMode(q);
      html += `
        <div class="short-answer-box">
          <input
            type="text"
            id="short-answer-input"
            class="short-answer-input"
            value="${escapeHtml(currentVal)}"
            placeholder="${escapeHtml(q.placeholder || 'Nhập câu trả lời ngắn chính xác...')}"
            inputmode="${mode}"
            enterkeyhint="next"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
          />
          <span class="short-answer-hint">${mode === 'numeric' ? 'Bàn phím số tự động mở trên điện thoại — chỉ cần nhập con số chính xác.' : 'Nhập từ khóa, thuật ngữ hoặc con số chính xác (không phân biệt chữ hoa/thường).'}</span>
        </div>
      `;
    } else {
      const selected = state.answers[q.id];
      const elimList = (state.eliminated && state.eliminated[q.id]) || [];
      html += '<div class="options-list">';
      (q.options || []).forEach((optText, idx) => {
        const isSel = selected === idx;
        const isElim = elimList.includes(idx) && !isSel;
        html += `
          <div class="option-item ${isSel ? 'selected' : ''} ${isElim ? 'is-eliminated' : ''}" data-opt-idx="${idx}" role="button" tabindex="0">
            <span class="option-letter">${letters[idx]}</span>
            <span class="opt-text" style="flex:1;">${escapeHtml(optText)}</span>
            <button type="button" class="opt-elim-btn ${isElim ? 'active' : ''}" data-elim-opt="${idx}" title="Gạch loại trừ phương án này">${isElim ? '↺ Bỏ gạch' : '✕ Loại'}</button>
          </div>
        `;
      });
      html += '</div>';
    }

    html += `</div>`;
    stage.innerHTML = html;

    if (q.type === 'short') {
      const inp = $('short-answer-input');
      inp.addEventListener('input', (e) => {
        state.answers[q.id] = e.target.value;
        if (String(e.target.value || '').trim().length > 0) {
          emitCA4Event('ca4:answer-selected', { source: 'exam-mcq-short', questionId: q.id });
        }
        const ansCount = state.activeExam.questions.filter(isQuestionAnswered).length;
        $('mcq-answered-count').textContent = String(ansCount);
        const unansBadge = $('mcq-unanswered-badge');
        if (unansBadge) unansBadge.textContent = String(state.activeExam.questions.length - ansCount);
        const navBtn = document.querySelector(`[data-jump-idx="${state.currentQuestionIndex}"]`);
        if (navBtn) navBtn.classList.toggle('done', isQuestionAnswered(q));
        scheduleSaveDraft();
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const nextBtn = $('btn-next-q');
          if (nextBtn && !nextBtn.disabled) nextBtn.click();
        }
      });
    } else {
      stage.querySelectorAll('.opt-elim-btn').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const idx = parseInt(btn.dataset.elimOpt, 10);
          const list = (state.eliminated[q.id] || []).slice();
          const pos = list.indexOf(idx);
          if (pos >= 0) list.splice(pos, 1);
          else {
            list.push(idx);
            if (state.answers[q.id] === idx) delete state.answers[q.id];
          }
          state.eliminated[q.id] = list;
          renderMcqPhase();
          saveDraft();
        });
      });

      const updateMcqCountsInPlace = () => {
        const qsAll = state.activeExam.questions;
        const ansCount = qsAll.filter(isQuestionAnswered).length;
        const flaggedCount = qsAll.filter((item) => Boolean(state.flagged[item.id])).length;
        const ansEl = $('mcq-answered-count');
        if (ansEl) ansEl.textContent = String(ansCount);
        const unansBadge = $('mcq-unanswered-badge');
        if (unansBadge) unansBadge.textContent = String(qsAll.length - ansCount);
        const flagBadge = $('mcq-flagged-badge');
        if (flagBadge) flagBadge.textContent = String(flaggedCount);
        const navBtn = document.querySelector(`[data-jump-idx="${state.currentQuestionIndex}"]`);
        if (navBtn) navBtn.classList.toggle('done', isQuestionAnswered(q));
      };

      const selectOpt = (idx) => {
        cancelPendingAutoAdvance();
        state.answers[q.id] = idx;
        triggerHaptic(8);
        emitCA4Event('ca4:answer-selected', { source: 'exam-mcq', questionId: q.id });
        if (state.eliminated[q.id]) {
          state.eliminated[q.id] = state.eliminated[q.id].filter((x) => x !== idx);
        }
        // Instant Apple-fast in-place DOM update (no full 60-btn navigator rebuild!)
        stage.querySelectorAll('.option-item').forEach((el) => {
          const oi = parseInt(el.dataset.optIdx, 10);
          el.classList.toggle('selected', oi === idx);
          if (oi === idx) {
            el.classList.remove('is-eliminated');
            const eb = el.querySelector('.opt-elim-btn');
            if (eb) {
              eb.classList.remove('active');
              eb.textContent = '✕ Loại';
            }
          }
        });
        updateMcqCountsInPlace();
        scheduleSaveDraft();
        if (state.autoAdvance) {
          const filtered = getFilteredQuestionIndices();
          const pos = filtered.indexOf(state.currentQuestionIndex);
          if (pos >= 0 && pos < filtered.length - 1) {
            const nextIdx = filtered[pos + 1];
            const prevCur = state.currentQuestionIndex;
            autoAdvanceTimer = setTimeout(() => {
              autoAdvanceTimer = null;
              if (state.currentView === 'exam-mcq' && state.currentQuestionIndex === prevCur) {
                state.currentQuestionIndex = nextIdx;
                renderMcqPhase();
              }
            }, 180);
          }
        }
      };

      stage.querySelectorAll('.option-item').forEach((el) => {
        el.addEventListener('click', () => {
          selectOpt(parseInt(el.dataset.optIdx, 10));
        });
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectOpt(parseInt(el.dataset.optIdx, 10));
          }
        });
      });
    }
    emitCA4Event('ca4:mcq-rendered', { question: q, index: state.currentQuestionIndex });
  }

  function renderMcqNavigator() {
    const qs = state.activeExam.questions;
    const singleEl = $('nav-grid-single');
    const groupEl = $('nav-grid-group');
    const shortEl = $('nav-grid-short');

    const buildGrid = (slice) =>
      slice
        .map((q) => {
          const idx = q.id - 1;
          const classes = ['q-nav-btn'];
          if (isQuestionAnswered(q)) classes.push('done');
          if (state.flagged[q.id]) classes.push('flagged');
          if (idx === state.currentQuestionIndex) classes.push('current');
          return `<button class="${classes.join(' ')}" data-jump-idx="${idx}">${q.id}</button>`;
        })
        .join('');

    const singleQs = qs.filter((q) => q.type === 'single');
    const groupQs = qs.filter((q) => q.type === 'group');
    const shortQs = qs.filter((q) => q.type === 'short');

    singleEl.innerHTML = buildGrid(singleQs);
    groupEl.innerHTML = buildGrid(groupQs);
    shortEl.innerHTML = buildGrid(shortQs);

    if (singleEl.previousElementSibling) singleEl.previousElementSibling.classList.toggle('hidden', singleQs.length === 0);
    singleEl.classList.toggle('hidden', singleQs.length === 0);
    if (groupEl.previousElementSibling) groupEl.previousElementSibling.classList.toggle('hidden', groupQs.length === 0);
    groupEl.classList.toggle('hidden', groupQs.length === 0);
    if (shortEl.previousElementSibling) shortEl.previousElementSibling.classList.toggle('hidden', shortQs.length === 0);
    shortEl.classList.toggle('hidden', shortQs.length === 0);
  }

  function updateMcqFooterButtons() {
    const filtered = getFilteredQuestionIndices();
    const pos = filtered.indexOf(state.currentQuestionIndex);
    $('btn-prev-q').disabled = pos <= 0;
    $('btn-next-q').disabled = pos < 0 || pos >= filtered.length - 1;

    const curQ = state.activeExam.questions[state.currentQuestionIndex];
    const flagBtn = $('btn-flag-q');
    const isFlagged = Boolean(state.flagged[curQ.id]);
    flagBtn.classList.toggle('flagged', isFlagged);
    flagBtn.textContent = isFlagged ? '⚑ Bỏ đánh dấu' : '⚑ Đánh dấu xem lại';
  }

  function handleRequestSubmitFullExam() {
    const qs = state.activeExam.questions;
    const answered = qs.filter(isQuestionAnswered).length;
    const unanswered = qs.length - answered;
    const flaggedCount = qs.filter((q) => Boolean(state.flagged && state.flagged[q.id])).length;
    const warn =
      unanswered > 0
        ? `<p class="ui-crimson-ink" style="font-weight:600;">Bạn còn <strong>${unanswered}</strong> câu trắc nghiệm chưa trả lời (${answered}/${qs.length} câu đã làm).</p>`
        : `<p class="ui-emerald-ink" style="font-weight:600;">Bạn đã trả lời đầy đủ tất cả ${qs.length}/${qs.length} câu trắc nghiệm.</p>`;
    const flagWarn =
      flaggedCount > 0
        ? `<p class="ui-gold-ink" style="font-weight:600;">⚑ Có <strong>${flaggedCount}</strong> câu đang được đánh dấu xem lại.</p>`
        : '';

    const actions = [{ label: 'Kiểm tra lại bài', className: 'btn btn-outline' }];
    if (flaggedCount > 0) {
      actions.push({
        label: `Xem ${flaggedCount} câu đánh dấu`,
        className: 'btn btn-secondary',
        onClick: () => {
          state.mcqFilter = 'flagged';
          const tabs = document.querySelectorAll('#view-exam-mcq .mcq-filter-tabs .filter-tab');
          tabs.forEach((t) => t.classList.toggle('active', t.dataset.part === 'flagged'));
          const flaggedIdx = getFilteredQuestionIndices();
          if (flaggedIdx.length) state.currentQuestionIndex = flaggedIdx[0];
          renderMcqPhase();
        }
      });
    }
    const isMcqPractice = Boolean(state.activeExam && (state.activeExam.mcqOnly || state.activeExam.isQuickExam));
    actions.push({ label: isMcqPractice ? 'Nộp bài & Xem đáp án' : 'Xác nhận nộp bài', className: 'btn btn-danger', onClick: finalizeFullExam });

    showModal(
      isMcqPractice
        ? 'Hoàn thành luyện Trắc nghiệm — ' + state.activeExam.code
        : 'Xác nhận nộp bài thi trên máy tính — Mã đề ' + state.activeExam.code,
      warn +
        flagWarn +
        (isMcqPractice
          ? '<p>Hệ thống sẽ chấm điểm tự động ngay lập tức và hiển thị đầy đủ đáp án, giải thích pháp lý chi tiết.</p>'
          : '<p>Sau khi xác nhận nộp bài, hệ thống sẽ chốt dữ liệu bài làm của thí sinh <strong>' +
            escapeHtml(state.candidate.name) +
            ' (SBD: ' +
            escapeHtml(state.candidate.sbd) +
            ')</strong>, chấm điểm tự động Phần Trắc nghiệm (70đ) và lập biên bản xác nhận kết quả.</p>'),
      actions
    );
  }

  // ==================== RESULT & SCORING ====================
  function evaluateExamMcq(exam, answersMap) {
    const qs = (exam && exam.questions) || [];
    const safeAnswers = answersMap && typeof answersMap === 'object' ? answersMap : {};
    let totalCorrect = 0;
    const byType = {
      single: { correct: 0, total: 0 },
      group: { correct: 0, total: 0 },
      short: { correct: 0, total: 0 }
    };
    const byLevel = {
      'Nhận biết': { correct: 0, total: 0 },
      'Thông hiểu': { correct: 0, total: 0 },
      'Vận dụng': { correct: 0, total: 0 }
    };
    const byTopic = {};

    const details = qs.map((q) => {
      const userVal = safeAnswers[q.id];
      let ok = false;
      if (q.type === 'short') {
        ok = isShortAnswerCorrect(q, userVal);
      } else {
        ok = typeof userVal === 'number' && userVal === q.answer;
      }

      if (ok) totalCorrect++;
      if (byType[q.type]) {
        byType[q.type].total++;
        if (ok) byType[q.type].correct++;
      }
      if (byLevel[q.level]) {
        byLevel[q.level].total++;
        if (ok) byLevel[q.level].correct++;
      }
      const topicKey = q.topic || 'Khác';
      if (!byTopic[topicKey]) byTopic[topicKey] = { correct: 0, total: 0 };
      byTopic[topicKey].total++;
      if (ok) byTopic[topicKey].correct++;

      return { question: q, userVal, isCorrect: ok };
    });

    const mcqScore = qs.length ? (totalCorrect / qs.length) * (exam.mcqMaxScore || 70) : 0;
    return { totalCorrect, totalQuestions: qs.length, mcqScore, byType, byLevel, byTopic, details };
  }

  function evaluateMcq() {
    return evaluateExamMcq(state.activeExam, state.answers);
  }

  function finalizeFullExam() {
    stopTimer();
    clearDraft();
    state.examPhase = 'result';
    updatePhaseStepper();

    const evalRes = evaluateMcq();
    const minW = (state.activeExam.essay && state.activeExam.essay.minWords) || 500;
    const autoFormScore = state.activeExam.mcqOnly
      ? 0
      : state.essayWordCount >= minW
      ? 4.5
      : Math.round((state.essayWordCount / minW) * 4.5 * 4) / 4;
    const totalElapsedMin = Math.max(1, Math.round((state.essayElapsedSeconds + state.mcqElapsedSeconds) / 60));

    const isCustom = String(state.activeExam.id || '').startsWith('custom-');
    const isDyn = Boolean(state.activeExam.isDynamicSlot && state.activeExam.attemptSeed);
    const histRecord = {
      id: Date.now(),
      examId: state.activeExam.id,
      examCode: state.activeExam.code,
      isDynamicSlot: isDyn || undefined,
      attemptSeed: isDyn ? state.activeExam.attemptSeed : undefined,
      attemptCode: isDyn ? state.activeExam.attemptCode : undefined,
      essayIdx: isDyn ? state.activeExam.essayIdx : undefined,
      isQuickExam: Boolean(state.activeExam.isQuickExam),
      mcqOnly: Boolean(state.activeExam.mcqOnly),
      customQuestions: !isDyn && (state.activeExam.isQuickExam || isCustom) ? state.activeExam.questions : undefined,
      customEssay: !isDyn && isCustom ? state.activeExam.essay : undefined,
      candidateName: state.candidate.name,
      candidateSbd: state.candidate.sbd,
      candidateSchool: state.candidate.school,
      essayTitle: (state.activeExam.essay && state.activeExam.essay.title) || state.activeExam.title,
      essayWordCount: state.essayWordCount,
      essayText: state.essayText,
      answers: Object.assign({}, state.answers),
      flagged: Object.assign({}, state.flagged),
      mcqCorrect: evalRes.totalCorrect,
      mcqTotal: evalRes.totalQuestions,
      mcqScore: evalRes.mcqScore,
      byType: evalRes.byType,
      byLevel: evalRes.byLevel,
      byTopic: evalRes.byTopic,
      elapsedMinutes: totalElapsedMin,
      completedAt: new Date().toISOString()
    };
    saveHistoryItem(histRecord);
    recordSeenExam(state.activeExam);
    emitCA4Event('ca4:exam-submitted', { record: histRecord, evalRes: evalRes });

    renderResultView(evalRes, autoFormScore, { historyId: histRecord.id });
    switchView('exam-result');
  }

  function renderResultView(evalRes, initialFormScore, reviewContext) {
    const root = $('result-summary-root');
    const ctx = reviewContext || {};
    const exam = ctx.exam || state.activeExam;
    if (!exam) return;

    const isHistoryReview = Boolean(ctx.isHistoryReview);
    const hasSavedAnswers = ctx.hasSavedAnswers !== false;
    const candidate = ctx.candidate || state.candidate;
    const essayText = ctx.essayText !== undefined ? ctx.essayText : state.essayText;
    const essayWordCount = ctx.essayWordCount !== undefined ? ctx.essayWordCount : state.essayWordCount;
    const letters = ['A', 'B', 'C', 'D'];
    const minW = (exam.essay && exam.essay.minWords) || 500;

    const savedRubric = ctx.savedRubric && typeof ctx.savedRubric === 'object' ? ctx.savedRubric : null;
    const isMcqOnly = Boolean(exam.mcqOnly || ctx.mcqOnly);
    const isPracticeMode = Boolean(isMcqOnly || exam.isQuickExam || ctx.isQuickExam || state.examPhase === 'essay-practice');
    const initForm = isMcqOnly ? 0 : savedRubric ? Math.min(5, Math.max(0, Number(savedRubric.form) || 0)) : Math.min(5, initialFormScore);
    const initContent = isMcqOnly ? 0 : savedRubric ? Math.min(15, Math.max(0, Number(savedRubric.content) || 0)) : essayWordCount >= 400 ? 11 : essayWordCount >= 150 ? 6 : 0;
    const initPractice = isMcqOnly ? 0 : savedRubric ? Math.min(10, Math.max(0, Number(savedRubric.practice) || 0)) : essayWordCount >= 400 ? 7 : essayWordCount >= 150 ? 4 : 0;
    const initBonus = savedRubric ? Math.min(5, Math.max(0, Number(savedRubric.bonus) || 0)) : 0;
    const submittedTimeStr = ctx.submittedAt
      ? new Date(ctx.submittedAt).toLocaleString('vi-VN')
      : new Date().toLocaleString('vi-VN');

    const byTypeSummary = ctx.savedByType || evalRes.byType;
    const byLevelSummary = ctx.savedByLevel || evalRes.byLevel;
    const hasBreakdown = hasSavedAnswers || Boolean(ctx.savedByType);
    const formatStatCell = (stat) => (stat ? (hasBreakdown ? `${stat.correct}/${stat.total}` : `—/${stat.total}`) : '—');
    const displayCorrect = typeof ctx.savedMcqCorrect === 'number' ? ctx.savedMcqCorrect : evalRes.totalCorrect;
    const displayTotal = typeof ctx.savedMcqTotal === 'number' ? ctx.savedMcqTotal : evalRes.totalQuestions;
    const displayMcqScore = typeof ctx.savedMcqScore === 'number' ? ctx.savedMcqScore : evalRes.mcqScore;
    const accPct = displayTotal ? Math.round((displayCorrect / displayTotal) * 100) : 0;
    const unansweredCount = hasSavedAnswers
      ? evalRes.details.filter((d) =>
          d.question.type === 'short'
            ? typeof d.userVal !== 'string' || !d.userVal.trim()
            : typeof d.userVal !== 'number'
        ).length
      : 0;
    const readinessBadgeHtml = hasBreakdown
      ? accPct >= 80
        ? '<span class="badge badge-emerald">Sẵn sàng thi tốt</span>'
        : accPct >= 65
        ? '<span class="badge badge-gold">💪 Khá tốt — cần chốt câu sai</span>'
        : '<span class="badge badge-crimson">📌 Cần củng cố thêm</span>'
      : '';

    const topActionHtml = isPracticeMode
      ? `
        <div class="breadcrumb" style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center;">
          <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center;">
            ${isHistoryReview ? '<button class="link-btn" id="btn-back-history-result">← Quay lại Lịch Sử Bài Thi Đã Nộp</button>' : ''}
            <button class="link-btn" id="btn-back-home-result">← Về trang chủ chọn đề khác (60 đề 0% trùng)</button>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;" class="no-print">
            <button id="btn-print-result" class="btn btn-outline btn-sm">🖨 In / Xuất PDF</button>
            ${
              isHistoryReview
                ? `<button id="btn-retake-history-exam" class="btn btn-primary btn-sm">Luyện lại ${escapeHtml(exam.code)}</button>`
                : ''
            }
          </div>
        </div>
      `
      : `
        <div class="breadcrumb" style="display:flex;gap:16px;flex-wrap:wrap;align-items:center;">
          ${isHistoryReview ? '<button class="link-btn" id="btn-back-history-result">← Quay lại Lịch Sử Bài Thi Đã Nộp</button>' : ''}
          <button class="link-btn" id="btn-back-home-result">← Về trang chủ chọn đề khác (60 đề 0% trùng)</button>
        </div>

        <div class="receipt-banner">
          <div>
            <strong class="receipt-title">
              ${isHistoryReview ? 'XEM LẠI BÀI THI ĐÃ NỘP TRÊN HỆ THỐNG (MÔ PHỎNG BCA)' : 'BIÊN BẢN XÁC NHẬN HOÀN THÀNH BÀI THI TRÊN MÁY TÍNH (MÔ PHỎNG BCA)'}
            </strong>
            <div class="receipt-meta">
              Thí sinh: <strong>${escapeHtml(candidate.name || 'Thí sinh ôn tập')}</strong> • SBD: <strong>${escapeHtml(candidate.sbd || 'CA4-ONTHI')}</strong> • Hội đồng: <strong>${escapeHtml(candidate.school || 'Thi thử trực tuyến BCA')}</strong> • Thời điểm nộp: <strong>${escapeHtml(submittedTimeStr)}</strong>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;" class="no-print">
            <button id="btn-print-result" class="btn btn-outline btn-sm">🖨 In / Xuất PDF</button>
            ${
              isHistoryReview
                ? `<button id="btn-retake-history-exam" class="btn btn-primary btn-sm">Thi lại mã đề ${escapeHtml(exam.code)}</button>`
                : '<button id="btn-sign-receipt" class="btn btn-secondary btn-sm">✍ Ký xác nhận kết quả</button>'
            }
          </div>
        </div>
      `;

    const scoreTilesHtml = isMcqOnly
      ? `
          <div class="score-tile">
            <span>Trắc nghiệm (/70đ)</span>
            <strong>${Number(displayMcqScore).toFixed(2)}</strong>
          </div>
          <div class="score-tile">
            <span>Số câu đúng</span>
            <strong>${displayCorrect}/${displayTotal}</strong>
          </div>
          <div class="score-tile">
            <span>Tỷ lệ chính xác</span>
            <strong>${accPct}%</strong>
          </div>
        `
      : `
          <div class="score-tile">
            <span>Trắc nghiệm (/70đ)</span>
            <strong>${Number(displayMcqScore).toFixed(2)}</strong>
          </div>
          <div class="score-tile">
            <span>Tự luận tự chấm (/30đ)</span>
            <strong id="res-essay-score">${(initForm + initContent + initPractice).toFixed(2)}</strong>
          </div>
          <div class="score-tile">
            <span>Điểm XT (thang 30)</span>
            <strong id="res-dxt-score">0.00</strong>
          </div>
        `;

    root.innerHTML = `
      ${topActionHtml}

      <div class="result-hero">
        <div>
          <span class="badge badge-gold">${escapeHtml(exam.code)}${exam.isDynamicSlot && exam.attemptCode ? ` • PHIÊN #${escapeHtml(exam.attemptCode)}` : ''} • ${isHistoryReview ? 'XEM LẠI LỊCH SỬ' : isPracticeMode ? 'HOÀN THÀNH LUYỆN TẬP' : 'ĐÃ NỘP BÀI'}</span> ${readinessBadgeHtml}
          <h1 style="margin:10px 0 6px;font-size:24px;">${isMcqOnly ? 'Kết quả luyện Trắc nghiệm' : 'Kết quả bài thi Tổ hợp CA4'}</h1>
          <p class="result-hero-sub">
            ${
              isMcqOnly
                ? `Đúng <strong>${displayCorrect}/${displayTotal}</strong> câu trắc nghiệm (${accPct}%) • Hoàn thành lúc <strong>${escapeHtml(submittedTimeStr)}</strong>`
                : `Đúng <strong>${displayCorrect}/${displayTotal}</strong> câu trắc nghiệm • Tự luận đã viết <strong>${essayWordCount} từ</strong>`
            }
          </p>
        </div>
        <div class="score-boxes">
          ${scoreTilesHtml}
        </div>
      </div>

      ${
        hasSavedAnswers
          ? `<div class="result-quick-bar no-print">
              <button type="button" id="btn-copy-result" class="btn btn-outline btn-sm">Sao chép kết quả</button>
              ${
                evalRes.totalQuestions - evalRes.totalCorrect > 0
                  ? `<button type="button" id="btn-retry-wrong-result" class="btn btn-primary btn-sm">Luyện lại ${evalRes.totalQuestions - evalRes.totalCorrect} câu sai</button>`
                  : `<span class="badge badge-emerald">Xuất sắc: Đúng 100% câu hỏi</span>`
              }
            </div>`
          : ''
      }

      <div class="panel" style="margin-bottom:22px;">
        <h3 style="margin-top:0;">Phân tích chi tiết Phần II — Trắc nghiệm Lý luận Nhà nước &amp; Pháp luật</h3>
        <div class="structure-grid" style="margin-bottom:0;">
          <div class="struct-box">
            <h4 style="margin-top:0;">Theo 3 dạng thức đề BCA</h4>
            ${[
              { label: 'Dạng 1 (4 lựa chọn)', stat: byTypeSummary.single },
              { label: 'Dạng 2 (Nhóm ngữ liệu)', stat: byTypeSummary.group },
              { label: 'Dạng 3 (Trả lời ngắn)', stat: byTypeSummary.short }
            ]
              .map((row) => {
                const pct = hasBreakdown && row.stat && row.stat.total ? Math.round((row.stat.correct / row.stat.total) * 100) : 0;
                const clr = pct >= 80 ? '#059669' : pct >= 60 ? '#f59e0b' : '#dc2626';
                return `<div class="res-breakdown-row"><div class="res-breakdown-head"><span>${row.label}</span><strong>${formatStatCell(row.stat)}${hasBreakdown && row.stat && row.stat.total ? ` (${pct}%)` : ''}</strong></div><div class="mastery-track"><div class="mastery-fill" style="width:${pct}%;background:${clr};"></div></div></div>`;
              })
              .join('')}
          </div>
          <div class="struct-box">
            <h4 style="margin-top:0;">Theo mức độ nhận thức (20-30-50)</h4>
            ${[
              { label: 'Nhận biết', stat: byLevelSummary['Nhận biết'] },
              { label: 'Thông hiểu', stat: byLevelSummary['Thông hiểu'] },
              { label: 'Vận dụng', stat: byLevelSummary['Vận dụng'] }
            ]
              .map((row) => {
                const pct = hasBreakdown && row.stat && row.stat.total ? Math.round((row.stat.correct / row.stat.total) * 100) : 0;
                const clr = pct >= 80 ? '#059669' : pct >= 60 ? '#f59e0b' : '#dc2626';
                return `<div class="res-breakdown-row"><div class="res-breakdown-head"><span>${row.label}</span><strong>${formatStatCell(row.stat)}${hasBreakdown && row.stat && row.stat.total ? ` (${pct}%)` : ''}</strong></div><div class="mastery-track"><div class="mastery-fill" style="width:${pct}%;background:${clr};"></div></div></div>`;
              })
              .join('')}
          </div>
        </div>
        ${(() => {
          const topicMap = ctx.savedByTopic || evalRes.byTopic || {};
          const entries = Object.keys(topicMap)
            .map((k) => {
              const st = topicMap[k] || { correct: 0, total: 0 };
              const pct = hasBreakdown && st.total ? Math.round((st.correct / st.total) * 100) : 0;
              return { label: k, stat: st, pct };
            })
            .filter((x) => x.stat.total > 0)
            .sort((a, b) => a.pct - b.pct || (b.stat.total - b.stat.correct) - (a.stat.total - a.stat.correct));
          if (!entries.length) return '';
          const rowsHtml = entries
            .map((row) => {
              const clr = row.pct >= 80 ? '#059669' : row.pct >= 60 ? '#f59e0b' : '#dc2626';
              const tag = hasBreakdown && row.pct < 65 ? ' • Ưu tiên ôn' : '';
              return `<div class="res-breakdown-row"><div class="res-breakdown-head"><span>${escapeHtml(row.label)}${tag}</span><strong>${formatStatCell(row.stat)}${hasBreakdown ? ` (${row.pct}%)` : ''}</strong></div><div class="mastery-track"><div class="mastery-fill" style="width:${row.pct}%;background:${clr};"></div></div></div>`;
            })
            .join('');
          return `<div class="struct-box" style="margin-top:14px;"><h4 style="margin-top:0;">Theo mảng kiến thức (sắp xếp từ yếu nhất → vững nhất)</h4>${rowsHtml}</div>`;
        })()}
      </div>

      <div class="rubric-box ${isMcqOnly ? 'hidden' : ''}">
        <h3 style="margin-top:0;">Tự chấm Phần I Tự luận (30đ) &amp; Quy đổi Điểm xét tuyển BCA</h3>
        <p class="rubric-hint-note">
          Đối chiếu bài viết của bạn với dàn ý chuẩn bên dưới để tự nhập điểm thành phần; hệ thống tự động cộng vào công thức <code>ĐXT = (BTBCA × 3 / 10) + Điểm cộng</code>.
        </p>
        <div class="rubric-grid">
          <div class="rubric-item">
            <label for="rubric-form">1. Bố cục &amp; Dung lượng (0 – 5đ)</label>
            <input type="number" id="rubric-form" min="0" max="5" step="0.25" value="${initForm}" />
          </div>
          <div class="rubric-item">
            <label for="rubric-content">2. Lập luận &amp; Phân tích (0 – 15đ)</label>
            <input type="number" id="rubric-content" min="0" max="15" step="0.25" value="${initContent}" />
          </div>
          <div class="rubric-item">
            <label for="rubric-practice">3. Liên hệ thực tiễn CAND (0 – 10đ)</label>
            <input type="number" id="rubric-practice" min="0" max="10" step="0.25" value="${initPractice}" />
          </div>
          <div class="rubric-item">
            <label for="rubric-bonus">Điểm cộng ưu tiên + thưởng</label>
            <input type="number" id="rubric-bonus" min="0" max="5" step="0.05" value="${initBonus}" />
          </div>
        </div>
        ${ctx.historyId ? `<div style="margin-top:10px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;" class="no-print"><span class="rubric-autosave-note">💾 Điểm tự chấm được tự động lưu vào Lịch sử thi và cập nhật vào Dự báo ĐXT.</span><span id="rubric-save-status" class="badge badge-emerald hidden">Đã lưu điểm</span></div>` : ''}
      </div>

      <div class="essay-review-box ${isMcqOnly ? 'hidden' : ''}">
        <div class="pane-header">
          <h3 style="margin:0;">Bài Tự luận đã nộp — ${escapeHtml((exam.essay && exam.essay.title) || '')}</h3>
          <span class="badge ${essayWordCount >= minW ? 'badge-emerald' : 'badge-crimson'}">
            ${essayWordCount} / ${minW} từ tối thiểu
          </span>
        </div>
        <div id="result-essay-diagnostic"></div>
        <div class="essay-submitted-text">${escapeHtml(essayText || '(Thí sinh chưa nhập nội dung tự luận)')}</div>
        <div style="margin-top:14px;" class="no-print">
          <button id="btn-toggle-full-essay-detail" class="btn btn-outline btn-sm">
            Thu gọn Đáp án &amp; Bài văn mẫu Tự luận
          </button>
        </div>
        <div id="result-essay-full-detail" style="margin-top:12px;">
          ${exam.essay ? buildEssaySolutionDetailHtml(exam.essay, essayText, essayWordCount, false) : ''}
        </div>
      </div>

      <div class="section-heading" style="gap:12px;">
        <div>
          <h2>Xem lại chi tiết ${evalRes.totalQuestions} câu Trắc nghiệm &amp; Đầy đủ đáp án</h2>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;" class="no-print">
          <input type="text" id="review-search-input" class="exam-search-input review-search-input" placeholder="Lọc theo từ khóa, Điều luật..." aria-label="Lọc câu hỏi xem lại" />
        </div>
      </div>
      <div class="mcq-filter-tabs" id="review-filter-tabs" style="margin-bottom:12px;">
          <button class="filter-tab active" data-rev-filter="all">Tất cả (${evalRes.totalQuestions})</button>
          ${
            hasSavedAnswers
              ? `
            <button class="filter-tab" data-rev-filter="wrong">Chỉ câu sai (${evalRes.totalQuestions - evalRes.totalCorrect})</button>
            ${unansweredCount > 0 ? `<button class="filter-tab" data-rev-filter="blank">Bỏ trống (${unansweredCount})</button>` : ''}
            <button class="filter-tab" data-rev-filter="correct">Câu đúng (${evalRes.totalCorrect})</button>
            ${ctx.savedFlagged && Object.values(ctx.savedFlagged).some(Boolean) ? `<button class="filter-tab" data-rev-filter="flagged">Đã đánh dấu ⚑ (${evalRes.details.filter((d) => ctx.savedFlagged[d.question.id]).length})</button>` : ''}
            ${evalRes.totalQuestions - evalRes.totalCorrect > 0 ? `<button class="btn btn-outline btn-sm no-print" id="btn-star-all-wrong" title="Lưu toàn bộ câu sai của đề này vào bộ Flashcard đã lưu">☆ Lưu câu sai vào Flashcard</button>` : ''}
          `
              : ''
          }
      </div>
      ${
        !hasSavedAnswers
          ? '<div class="info-notice-box"><strong>Lưu ý lịch sử cũ:</strong> Lượt thi này được lưu trước bản cập nhật chi tiết phương án chọn từng câu. Hệ thống vẫn hiển thị đầy đủ tất cả 60 câu hỏi, toàn bộ phương án A/B/C/D, đáp án đúng và giải thích pháp lý bên dưới để bạn ôn tập.</div>'
          : ''
      }
      <div id="review-questions-list"></div>
    `;

    const printBtn = $('btn-print-result');
    if (printBtn) {
      printBtn.addEventListener('click', () => {
        window.print();
      });
    }

    const copyResBtn = $('btn-copy-result');
    if (copyResBtn) {
      copyResBtn.addEventListener('click', () => {
        const lines = [
          `Kết quả ôn thi CA4 — ${exam.code}${exam.isDynamicSlot && exam.attemptCode ? ` (Phiên #${exam.attemptCode})` : ''}`,
          `Trắc nghiệm: ${displayCorrect}/${displayTotal} câu (${accPct}%) • ${Number(displayMcqScore).toFixed(2)}/70đ`
        ];
        if (!isMcqOnly) {
          const eScore = $('res-essay-score') ? $('res-essay-score').textContent : '0.00';
          const dxtScore = $('res-dxt-score') ? $('res-dxt-score').textContent : '0.00';
          lines.push(`Tự luận: ${essayWordCount} từ (tự chấm ${eScore}/30đ)`);
          lines.push(`Dự báo ĐXT: ${dxtScore}/30đ`);
        }
        lines.push(`Thời gian: ${submittedTimeStr}`);
        copyTextSafe(lines.join('\n'), 'Đã sao chép kết quả — sẵn sàng dán gửi Zalo/nhóm học.');
      });
    }

    const retryWrongBtn = $('btn-retry-wrong-result');
    if (retryWrongBtn) {
      retryWrongBtn.addEventListener('click', () => {
        const wrongQs = evalRes.details
          .filter((d) => !d.isCorrect)
          .map((d, idx) => {
            const c = Object.assign({}, d.question);
            c.id = idx + 1;
            return c;
          });
        if (!wrongQs.length) {
          showToast('Không còn câu sai nào để luyện lại.');
          return;
        }
        startExam({
          id: 'retry-wrong-' + Date.now(),
          code: `ÔN LẠI ${wrongQs.length} CÂU SAI (${exam.code})`,
          title: `Luyện lại các câu sai — ${exam.code}`,
          mcqOnly: true,
          isQuickExam: true,
          mcqMinutes: Math.max(8, Math.round(wrongQs.length * 1.5)),
          mcqMaxScore: 70,
          essay: { title: 'Chế độ luyện lại câu sai', minWords: 500 },
          questions: wrongQs
        });
      });
    }

    const signBtn = $('btn-sign-receipt');
    if (signBtn) {
      signBtn.addEventListener('click', (e) => {
        e.target.textContent = '✓ Đã ký xác nhận kết quả';
        e.target.disabled = true;
        e.target.classList.remove('btn-secondary');
        e.target.classList.add('btn-primary');
      });
    }

    const retakeBtn = $('btn-retake-history-exam');
    if (retakeBtn) {
      retakeBtn.addEventListener('click', () => {
        if (exam.isDynamicSlot && isMcqOnly && typeof window.generateRandomCA4Exam === 'function') {
          const fresh = window.generateRandomCA4Exam(exam.id, getRecentUnseenSets());
          if (fresh) {
            startExam(Object.assign({}, fresh, { code: `${fresh.code} #${fresh.attemptCode} (Chỉ TN)`, mcqOnly: true }));
            return;
          }
        }
        if (isMcqOnly || exam.isQuickExam) startExam(exam);
        else openExamCheckin(exam.id);
      });
    }

    const backHistoryBtn = $('btn-back-history-result');
    if (backHistoryBtn) {
      backHistoryBtn.addEventListener('click', () => switchView('history'));
    }

    let rubricSaveTimer = null;
    const recalcResultScores = (shouldPersist) => {
      const fEl = $('rubric-form');
      const cEl = $('rubric-content');
      const pEl = $('rubric-practice');
      const bEl = $('rubric-bonus');
      if (!fEl || !cEl || !pEl || !bEl) return;
      const f = Math.min(5, Math.max(0, parseFloat(fEl.value) || 0));
      const c = Math.min(15, Math.max(0, parseFloat(cEl.value) || 0));
      const p = Math.min(10, Math.max(0, parseFloat(pEl.value) || 0));
      const b = Math.min(5, Math.max(0, parseFloat(bEl.value) || 0));
      const essayScore = f + c + p;
      const total100 = essayScore + Number(displayMcqScore);
      const dxt = (total100 * 3) / 10 + b;
      const esOut = $('res-essay-score');
      const dxtOut = $('res-dxt-score');
      if (esOut) esOut.textContent = essayScore.toFixed(2);
      if (dxtOut) dxtOut.textContent = dxt.toFixed(2);

      if (shouldPersist && ctx.historyId) {
        if (rubricSaveTimer) clearTimeout(rubricSaveTimer);
        rubricSaveTimer = setTimeout(() => {
          const list = getHistory().slice();
          const idx = list.findIndex((item) => item && item.id === ctx.historyId);
          if (idx >= 0) {
            list[idx] = Object.assign({}, list[idx], {
              essayRubric: { form: f, content: c, practice: p, bonus: b, total: essayScore, updatedAt: Date.now() }
            });
            persistHistory(list);
            const st = $('rubric-save-status');
            if (st) st.classList.remove('hidden');
            emitCA4Event('ca4:study-updated', { source: 'rubric' });
          }
        }, 300);
      }
    };

    if (!isMcqOnly) {
      ['rubric-form', 'rubric-content', 'rubric-practice', 'rubric-bonus'].forEach((id) => {
        const el = $(id);
        if (el) el.addEventListener('input', () => recalcResultScores(true));
      });
      recalcResultScores(false);
    }

    $('btn-back-home-result').addEventListener('click', () => switchView('home'));

    const toggleFullEssayBtn = $('btn-toggle-full-essay-detail');
    if (toggleFullEssayBtn) {
      toggleFullEssayBtn.addEventListener('click', () => {
        const panel = $('result-essay-full-detail');
        if (!panel) return;
        panel.classList.toggle('hidden');
        toggleFullEssayBtn.textContent = panel.classList.contains('hidden')
          ? 'Mở rộng Đáp án, Biểu điểm 30đ & Bài văn mẫu đầy đủ'
          : 'Thu gọn Đáp án & Bài văn mẫu Tự luận';
      });
    }

    let activeReviewFilter = 'all';
    let activeReviewQuery = '';

    const renderReviewList = (filterMode, queryText) => {
      if (typeof filterMode === 'string') activeReviewFilter = filterMode;
      if (typeof queryText === 'string') activeReviewQuery = queryText;
      const qNorm = stripVietnameseAccents(normalizeShortAnswer(activeReviewQuery));
      const filtered = evalRes.details.filter((d) => {
        if (hasSavedAnswers) {
          if (activeReviewFilter === 'wrong' && d.isCorrect) return false;
          if (activeReviewFilter === 'blank') {
            const isBlank =
              d.question.type === 'short'
                ? typeof d.userVal !== 'string' || !d.userVal.trim()
                : typeof d.userVal !== 'number';
            if (!isBlank) return false;
          }
          if (activeReviewFilter === 'correct' && !d.isCorrect) return false;
          if (activeReviewFilter === 'flagged' && !(ctx.savedFlagged && ctx.savedFlagged[d.question.id])) return false;
        }
        if (qNorm) {
          const qq = d.question;
          const hay = stripVietnameseAccents(
            [qq.prompt, qq.explanation, qq.topic, qq.passage, qq.displayAnswer, ...(qq.options || [])].join(' ').toLowerCase()
          );
          if (!hay.includes(qNorm)) return false;
        }
        return true;
      });
      if (!filtered.length) {
        $('review-questions-list').innerHTML =
          '<div class="panel" style="text-align:center;padding:24px;"><p style="margin:0;">Không tìm thấy câu hỏi nào khớp bộ lọc hiện tại.</p></div>';
        return;
      }
      $('review-questions-list').innerHTML = filtered
        .map((d) => {
          const q = d.question;
          const cardCls = hasSavedAnswers ? (d.isCorrect ? 'is-correct' : 'is-wrong') : 'is-correct';
          const badgeHtml = hasSavedAnswers
            ? `<span class="badge ${d.isCorrect ? 'badge-emerald' : 'badge-crimson'}">${d.isCorrect ? 'ĐÚNG' : 'SAI'}</span>`
            : `<span class="badge badge-navy">ĐÁP ÁN CHUẨN</span>`;

          const passageHtml =
            q.type === 'group' && q.passage
              ? `<div class="review-passage-inline"><strong>${escapeHtml(q.groupTitle || 'Ngữ liệu tình huống')}:</strong> ${escapeHtml(q.passage)}</div>`
              : '';

          let answerHtml = '';
          if (q.type === 'short') {
            const acc = q.acceptedAnswers || q.acceptableAnswers || [];
            const acceptedList =
              Array.isArray(acc) && acc.length > 1
                ? `<div class="accepted-answers-note"><strong>Các cách ghi được chấp nhận:</strong> ${escapeHtml(acc.join(' / '))}</div>`
                : '';
            answerHtml = `
              <p style="margin:6px 0;font-size:13.8px;">
                ${hasSavedAnswers ? `<strong>Bạn trả lời:</strong> ${escapeHtml(d.userVal || '(Bỏ trống)')} &nbsp;|&nbsp; ` : ''}
                <strong class="ui-emerald-ink">Đáp án chuẩn:</strong> ${escapeHtml(q.displayAnswer)}
              </p>
              ${acceptedList}
            `;
          } else {
            const optionsHtml = (q.options || [])
              .map((optText, oi) => {
                const isRight = oi === q.answer;
                const isUserChoice = hasSavedAnswers && typeof d.userVal === 'number' && d.userVal === oi;
                let cls = 'option-item is-readonly';
                let tagHtml = '';
                if (isRight) {
                  cls += ' correct';
                  tagHtml = `<span class="review-option-tag is-right">${isUserChoice ? '✓ Bạn chọn đúng' : '✓ Đáp án đúng'}</span>`;
                } else if (isUserChoice) {
                  cls += ' wrong';
                  tagHtml = '<span class="review-option-tag is-wrong">✗ Bạn chọn</span>';
                }
                return `
                  <div class="${cls}">
                    <span class="option-letter">${letters[oi]}</span>
                    <span class="option-text">${escapeHtml(optText)}</span>
                    ${tagHtml}
                  </div>
                `;
              })
              .join('');

            const userStr =
              hasSavedAnswers && typeof d.userVal === 'number' ? `${letters[d.userVal]}. ${q.options[d.userVal]}` : '(Chưa chọn)';
            const rightStr = `${letters[q.answer]}. ${q.options[q.answer]}`;

            answerHtml = `
              <div class="options-list" style="margin:8px 0 10px;gap:6px;">
                ${optionsHtml}
              </div>
              <p style="margin:6px 0;font-size:13.5px;">
                ${hasSavedAnswers ? `<strong>Bạn chọn:</strong> ${escapeHtml(userStr)} &nbsp;|&nbsp; ` : ''}
                <strong class="ui-emerald-ink">Đáp án đúng:</strong> ${escapeHtml(rightStr)}
              </p>
            `;
          }

          return `
            <div class="review-question-item ${cardCls}">
              <div class="question-meta-row">
                <span class="q-number">Câu ${q.id} (${escapeHtml(q.topic)} • ${escapeHtml(q.level)})</span>
                <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                  <button type="button" class="btn btn-outline btn-sm" data-speak-review-qid="${q.id}" title="Đọc câu hỏi, đáp án đúng và giải thích">🔊 Đọc câu &amp; đáp án</button>
                  ${badgeHtml}
                </div>
              </div>
              ${passageHtml}
              <p style="margin:0 0 8px;font-weight:600;">${escapeHtml(q.prompt)}</p>
              ${answerHtml}
              <div class="explanation-box">
                <strong>Giải thích pháp lý:</strong> ${escapeHtml(q.explanation)}
              </div>
            </div>
          `;
        })
        .join('');
    };

    renderReviewList('all', '');
    const revSearchInp = $('review-search-input');
    if (revSearchInp) {
      const debouncedRevFilter = debounce((val) => {
        renderReviewList(activeReviewFilter, val);
      }, 90);
      revSearchInp.addEventListener('input', (e) => debouncedRevFilter(e.target.value));
    }
    const starAllBtn = $('btn-star-all-wrong');
    if (starAllBtn) {
      starAllBtn.addEventListener('click', () => {
        const wrongQs = evalRes.details.filter((d) => !d.isCorrect).map((d) => d.question);
        emitCA4Event('ca4:star-batch', { questions: wrongQs });
        starAllBtn.textContent = `✓ Đã lưu ${wrongQs.length} câu sai`;
        starAllBtn.disabled = true;
      });
    }
    $('review-filter-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rev-filter]');
      if (!btn) return;
      $('review-filter-tabs').querySelectorAll('.filter-tab').forEach((t) => t.classList.remove('active'));
      btn.classList.add('active');
      renderReviewList(btn.dataset.revFilter);
    });
    emitCA4Event('ca4:result-rendered', { exam, evalRes, essayText, essayWordCount, isMcqOnly });
  }

  function resolveExamFromHistoryRecord(hist) {
    if (!hist) return null;
    if (hist.isDynamicSlot && hist.attemptSeed && typeof window.generateRandomCA4Exam === 'function') {
      const rebuilt = window.generateRandomCA4Exam(hist.examId, {
        seed: hist.attemptSeed,
        essayIdx: hist.essayIdx,
        ignoreUnseen: true
      });
      if (rebuilt) {
        return hist.mcqOnly
          ? Object.assign({}, rebuilt, { code: `${rebuilt.code} #${rebuilt.attemptCode} (Chỉ TN)`, mcqOnly: true })
          : rebuilt;
      }
    }
    if (hist.isQuickExam && Array.isArray(hist.customQuestions)) {
      return {
        id: hist.examId,
        code: hist.examCode,
        title: hist.examCode + ' — ' + (hist.essayTitle || 'Đề thi nhanh'),
        mcqOnly: Boolean(hist.mcqOnly),
        isQuickExam: true,
        mcqMaxScore: 70,
        essay: null,
        questions: hist.customQuestions
      };
    }
    if (typeof window.getCA4ExamById === 'function') {
      const exam = window.getCA4ExamById(hist.examId || 1);
      if (exam && !(String(hist.examId || '').startsWith('custom-') && exam.id !== hist.examId)) {
        return exam;
      }
    }
    if (Array.isArray(hist.customQuestions)) {
      return {
        id: hist.examId,
        code: hist.examCode,
        title: hist.examCode + ' — ' + (hist.essayTitle || 'Đề tùy chỉnh'),
        mcqOnly: Boolean(hist.mcqOnly),
        mcqMaxScore: 70,
        essay: hist.customEssay || null,
        questions: hist.customQuestions
      };
    }
    return null;
  }

  function openHistoryFullReview(historyIndex) {
    const hist = getHistory()[historyIndex];
    if (!hist) return;
    if (typeof window.getCA4ExamById !== 'function' && typeof window.generateRandomCA4Exam !== 'function') return;
    const exam = resolveExamFromHistoryRecord(hist);
    if (!exam) return;

    const hasSavedAnswers = Boolean(hist.answers && typeof hist.answers === 'object');
    const evalRes = evaluateExamMcq(exam, hasSavedAnswers ? hist.answers : {});
    const minW = (exam.essay && exam.essay.minWords) || 500;
    const wCount = typeof hist.essayWordCount === 'number' ? hist.essayWordCount : countVietnameseWords(hist.essayText || '');
    const autoFormScore = wCount >= minW ? 4.5 : Math.round((wCount / minW) * 4.5 * 4) / 4;

    renderResultView(evalRes, autoFormScore, {
      isHistoryReview: true,
      historyId: hist.id,
      savedRubric: hist.essayRubric || null,
      savedFlagged: hist.flagged || null,
      mcqOnly: Boolean(hist.mcqOnly),
      isQuickExam: Boolean(hist.isQuickExam),
      exam: exam,
      hasSavedAnswers: hasSavedAnswers,
      submittedAt: hist.completedAt,
      candidate: {
        name: hist.candidateName,
        sbd: hist.candidateSbd,
        school: hist.candidateSchool
      },
      essayText: hist.essayText || '',
      essayWordCount: wCount,
      savedMcqCorrect: !hasSavedAnswers && typeof hist.mcqCorrect === 'number' ? hist.mcqCorrect : undefined,
      savedMcqTotal: !hasSavedAnswers && typeof hist.mcqTotal === 'number' ? hist.mcqTotal : undefined,
      savedMcqScore: !hasSavedAnswers && typeof hist.mcqScore === 'number' ? hist.mcqScore : undefined,
      savedByType: !hasSavedAnswers && hist.byType ? hist.byType : undefined,
      savedByLevel: !hasSavedAnswers && hist.byLevel ? hist.byLevel : undefined,
      savedByTopic: !hasSavedAnswers && hist.byTopic ? hist.byTopic : undefined
    });
    switchView('exam-result');
  }

  // ==================== ESSAY BANK VIEW (ESSAYS WITH SEARCH & PAGINATION) ====================
  function renderEssayBankView() {
    const indexed = getEssaySearchIndex();
    const q = stripVietnameseAccents(normalizeShortAnswer(state.essayBankQuery));

    const catCounts = {};
    ESSAY_TOPIC_CATEGORIES.forEach((c) => {
      catCounts[c.id] = 0;
    });
    indexed.forEach((item) => {
      catCounts[item.category] = (catCounts[item.category] || 0) + 1;
    });

    const tabsEl = $('essay-topic-tabs');
    if (tabsEl) {
      const allBtn = `<button class="filter-tab ${state.essayTopicFilter === 'all' ? 'active' : ''}" data-essay-topic="all">Tất cả (${indexed.length})</button>`;
      const catBtns = ESSAY_TOPIC_CATEGORIES.map(
        (c) =>
          `<button class="filter-tab ${state.essayTopicFilter === c.id ? 'active' : ''}" data-essay-topic="${escapeHtml(c.id)}">${escapeHtml(c.label)} (${catCounts[c.id] || 0})</button>`
      ).join('');
      tabsEl.innerHTML = allBtn + catBtns;
    }

    const savedMap = getSavedEssaysMap();
    const filtered = indexed.filter((item) => {
      if (state.essayTopicFilter !== 'all' && item.category !== state.essayTopicFilter) return false;
      const saved = savedMap[String(item.idx)];
      const hasSaved = Boolean(saved && saved.text && saved.text.trim().length > 0);
      if (state.essayStatusFilter === 'saved' && !hasSaved) return false;
      if (state.essayStatusFilter === 'unsaved' && hasSaved) return false;
      if (!q) return true;
      return (
        item.titleNoAccent.includes(q) ||
        item.questionNoAccent.includes(q) ||
        item.categoryNoAccent.includes(q) ||
        item.numStr.includes(q)
      );
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / EXAMS_PER_PAGE));
    if (state.essayBankPage > totalPages) state.essayBankPage = totalPages;
    if (state.essayBankPage < 1) state.essayBankPage = 1;

    const startIdx = (state.essayBankPage - 1) * EXAMS_PER_PAGE;
    const pageItems = filtered.slice(startIdx, startIdx + EXAMS_PER_PAGE);

    const sub = $('essay-bank-subtitle');
    if (sub) sub.textContent = `${indexed.length} đề nghị luận xã hội riêng biệt (30 điểm • tối thiểu 500 chữ) phân theo 6 chuyên đề CAVB2 CA4, có bộ đếm từ tự động và dàn ý chấm điểm.`;

    const sum = $('essay-bank-summary');
    if (sum) sum.textContent = `Tìm thấy ${filtered.length}/${indexed.length} đề Tự luận • Trang ${state.essayBankPage}/${totalPages}`;

    const listEl = $('essay-bank-list');
    listEl.innerHTML = pageItems.length
      ? pageItems
          .map((item) => {
            const saved = savedMap[String(item.idx)];
            const hasSaved = Boolean(saved && saved.text && saved.text.trim().length > 0);
            const wordHint = hasSaved
              ? `<span class="badge badge-emerald" style="font-size:11.5px;">✓ Đã lưu bài (${saved.wordCount} từ)</span>`
              : '<span class="time-hint">30 điểm • ≥500 từ</span>';
            return `
        <article class="exam-card">
          <div>
            <div class="exam-card-top">
              <span class="badge badge-crimson">ĐỀ TỰ LUẬN #${String(item.idx + 1).padStart(3, '0')}</span>
              ${wordHint}
            </div>
            <div style="margin:4px 0 6px;"><span class="badge badge-gold" style="font-size:11px;">${escapeHtml(item.category)}</span></div>
            <h3>${escapeHtml(item.essay.title)}</h3>
            <p>${escapeHtml(item.essay.question)}</p>
          </div>
          <div class="essay-card-actions">
            <button class="btn btn-primary full-width" data-practice-essay="${item.idx}">
              ${hasSaved ? `Mở viết tiếp bài đã lưu (${saved.wordCount} từ)` : 'Mở phòng luyện viết & đếm từ'}
            </button>
            <button class="btn btn-outline btn-sm full-width" data-view-essay-solution="${item.idx}">
              Xem đáp án chi tiết &amp; bài văn mẫu
            </button>
          </div>
        </article>
      `;
          })
          .join('')
      : `<div class="panel" style="grid-column:1/-1;text-align:center;">
          <p style="margin:0 0 10px;">Không tìm thấy đề Tự luận phù hợp bộ lọc.</p>
          <button type="button" class="btn btn-outline btn-sm" data-reset-essay-filter="1">Xóa bộ lọc</button>
        </div>`;

    renderPaginationBar($('essay-bank-pagination'), state.essayBankPage, totalPages, 'data-essay-page');
  }

  // ==================== TOPIC PRACTICE VIEW (3 BCA FORMATS) ====================
  function buildFormatDrillExam(formatId) {
    const bank = window.CA4_MASTER_BANK;
    if (!bank) return null;
    const pickRandom = (arr, n) => {
      const copy = arr.slice();
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const t = copy[i];
        copy[i] = copy[j];
        copy[j] = t;
      }
      return copy.slice(0, Math.min(n, copy.length));
    };

    if (formatId === 'format_single') {
      const picked = pickRandom(bank.singlePool || [], 48).map((q, idx) =>
        Object.assign({}, q, { id: idx + 1, type: 'single' })
      );
      return {
        id: 'quick-format-1-' + Date.now(),
        code: 'DẠNG THỨC 1 (48 câu)',
        title: 'Luyện Dạng thức 1 (Câu 1 – 48): 4 lựa chọn A, B, C, D',
        mcqOnly: true,
        isQuickExam: true,
        mcqMinutes: 60,
        mcqMaxScore: 70,
        essay: { title: 'Luyện Dạng thức 1 — 48 câu 4 lựa chọn', minWords: 500 },
        questions: picked
      };
    }

    if (formatId === 'format_group') {
      const groups3 = (bank.groupPool || []).filter((g) => g.questions && g.questions.length === 3);
      const pickedGrps = pickRandom(groups3, 2);
      const qs = [];
      let qNum = 49;
      pickedGrps.forEach((g, gi) => {
        g.questions.forEach((gq) => {
          qs.push(
            Object.assign({}, gq, {
              id: qNum++,
              type: 'group',
              groupId: 'FG' + (gi + 1),
              groupTitle: `Nhóm ${gi + 1} (Câu ${gi === 0 ? '49–51' : '52–54'})`,
              passage: g.passage
            })
          );
        });
      });
      return {
        id: 'quick-format-2-' + Date.now(),
        code: 'DẠNG THỨC 2 (2 nhóm • 6 câu)',
        title: 'Luyện Dạng thức 2 (Câu 49 – 54): 02 nhóm ngữ liệu tình huống',
        mcqOnly: true,
        isQuickExam: true,
        mcqMinutes: 15,
        mcqMaxScore: 70,
        essay: { title: 'Luyện Dạng thức 2 — 2 nhóm ngữ liệu (6 câu)', minWords: 500 },
        questions: qs
      };
    }

    if (formatId === 'format_short') {
      const picked = pickRandom(bank.shortPool || [], 6).map((q, idx) =>
        Object.assign({}, q, { id: 55 + idx, type: 'short' })
      );
      return {
        id: 'quick-format-3-' + Date.now(),
        code: 'DẠNG THỨC 3 (6 câu ngắn)',
        title: 'Luyện Dạng thức 3 (Câu 55 – 60): 06 câu trả lời ngắn',
        mcqOnly: true,
        isQuickExam: true,
        mcqMinutes: 15,
        mcqMaxScore: 70,
        essay: { title: 'Luyện Dạng thức 3 — 6 câu trả lời ngắn', minWords: 500 },
        questions: picked
      };
    }
    return null;
  }

  function renderTopicCards() {
    const topics = (window.CA4_FORMAT_TOPICS || window.CA4_DISJOINT_TOPICS || []).slice();
    if (!topics.length) return;

    const grid = $('topic-cards-grid');
    if (!grid) return;

    const staleBanner = $('topic-disjoint-banner');
    if (staleBanner && staleBanner.parentElement) staleBanner.parentElement.removeChild(staleBanner);

    const progressMap = getTopicProgressMap();
    grid.innerHTML = topics
      .map((t) => {
        const p = progressMap[t.id];
        const passedTotal = p ? (Number(p.firstTryCorrect) || 0) + (Number(p.correctedCount) || 0) : 0;
        const mistakeTotal = p && p.mistakePrompts ? p.mistakePrompts.length : 0;
        const countLabel = t.groupCount ? `${t.count} câu (${t.groupCount} nhóm)` : `${t.count} câu hỏi`;
        const pctDone = t.count ? Math.min(100, Math.round((passedTotal / t.count) * 100)) : 0;
        const masteryLine = p
          ? `<div class="topic-mastery-bar">
              <div class="topic-progress-head">
                <span>Tiến độ: <strong>Câu ${Math.min(t.count, (p.idx || 0) + 1)}/${t.count}</strong> • Đã chốt <strong>${passedTotal}</strong> (${pctDone}%)${mistakeTotal ? ` • <span class="ui-crimson-ink" style="font-weight:700;">${mistakeTotal} câu sai</span>` : ''}</span>
                <button type="button" class="topic-reset-btn" data-reset-topic-progress="${t.id}" title="Xóa tiến độ đã lưu của dạng thức này">↺ Đặt lại</button>
              </div>
              <div class="mastery-track"><div class="mastery-fill" style="width:${pctDone}%;background:${pctDone >= 80 ? '#059669' : pctDone >= 30 ? '#2563eb' : '#f59e0b'};"></div></div>
            </div>`
          : '<div class="topic-mastery-bar">Chế độ học sửa sai thông minh • Tự động lưu tiến độ</div>';
        return `
      <article class="exam-card">
        <div>
          <div class="exam-card-top">
            <span class="badge ${t.highlight ? 'badge-gold' : 'badge-navy'}">${escapeHtml(t.badgeText || 'DẠNG THỨC CA4')}</span>
            <span class="time-hint">${escapeHtml(countLabel)}</span>
          </div>
          <h3>${escapeHtml(t.title)}</h3>
          ${t.desc ? `<p>${escapeHtml(t.desc)}</p>` : ''}
          ${masteryLine}
        </div>
        <div style="display:grid;gap:8px;">
          <button class="btn btn-primary full-width" data-topic-id="${t.id}">
            ${p ? `Tiếp tục ôn toàn bộ (Câu ${Math.min(t.count, (p.idx || 0) + 1)}/${t.count})` : `Ôn toàn bộ (${t.count} câu)`}
          </button>
          ${
            t.quickLabel
              ? `<button class="btn btn-outline btn-sm full-width" data-quick-format="${t.id}">${escapeHtml(t.quickLabel)}</button>`
              : ''
          }
        </div>
      </article>
    `;
      })
      .join('');

    window._CA4_TOPICS_CACHE = topics.concat(window.CA4_DISJOINT_TOPICS || []);
  }

  function extractMemoryAnchors(q) {
    const sourceText = [q.prompt || '', q.explanation || '', q.type === 'short' ? (q.displayAnswer || '') : ((q.options && q.options[q.answer]) || '')].join(' ');
    const anchors = [];
    const seen = new Set();
    const pushTag = (raw) => {
      const cleaned = String(raw || '').trim().replace(/[.,;:()]+$/, '');
      if (!cleaned || cleaned.length < 3) return;
      const key = cleaned.toLowerCase();
      if (!seen.has(key) && anchors.length < 5) {
        seen.add(key);
        anchors.push(cleaned);
      }
    };

    const patterns = [
      /(?:Nghị quyết|Luật|Nghị định|Thông tư)\s*(?:số\s*)?\d+\/\d{4}\/[A-ZĐ-]+/gi,
      /(?:Điều|Khoản)\s+\d+(?:\s+(?:Hiến pháp|BLHS|BLDS|BLTTHS|Luật\s+[A-ZĐa-zà-ỹ0-9]+))?/gi,
      /\b\d{1,2}\/\d{1,2}\/\d{4}\b/g,
      /\b\d+\s*(?:tỉnh|thành phố|Bộ|cơ quan ngang bộ|tội danh|khu vực|năm tù|năm|tháng|điểm|cấp|điều)\b/gi
    ];
    patterns.forEach((rx) => {
      const matches = sourceText.match(rx);
      if (matches) matches.forEach(pushTag);
    });
    if (!anchors.length && q.topic) pushTag(q.topic);
    if (q.level) pushTag(q.level);
    return anchors;
  }

  function buildRecallHint(q) {
    const anchors = extractMemoryAnchors(q);
    if (q.type === 'short') {
      const ans = String(q.displayAnswer || '').trim();
      const words = ans.split(/\s+/).filter(Boolean);
      const firstToken = words[0] || '';
      const clueParts = [];
      if (words.length > 1) clueParts.push(`Độ dài gồm ${words.length} cụm từ/từ`);
      if (firstToken && isNaN(Number(firstToken))) {
        clueParts.push(`Từ đầu bắt đầu bằng chữ "${firstToken.charAt(0).toUpperCase()}..."`);
      }
      const safeTags = anchors.filter((t) => !ans.toLowerCase().includes(t.toLowerCase()) && !t.toLowerCase().includes(ans.toLowerCase()));
      if (safeTags.length) clueParts.push(`Neo kiến thức: ${safeTags.slice(0, 3).join(' • ')}`);
      return clueParts.length ? clueParts.join(' | ') : 'Đọc kỹ từ khóa mốc thời gian hoặc tên cơ quan trong câu hỏi.';
    }

    const exp = String(q.explanation || '').trim();
    const rightOpt = String((q.options && q.options[q.answer]) || '').trim();
    const rightHead = rightOpt.slice(0, 24).toLowerCase();
    const firstSentence = exp.split(/(?<=[.!?])\s+/)[0] || exp;
    const isSpoiler = rightHead && firstSentence.toLowerCase().includes(rightHead);
    if (anchors.length) {
      return `Từ khóa neo: ${anchors.slice(0, 4).join(' • ')}${!isSpoiler && firstSentence ? ' — ' + firstSentence : ''}`;
    }
    return !isSpoiler && firstSentence ? firstSentence : 'Loại trừ các phương án trái thẩm quyền hoặc thuộc quy định cũ trước năm 2025.';
  }

  function resetCurrentTopicQuestionState(tq) {
    tq.wrongAttempts = [];
    tq.shortAttempts = 0;
    tq.revealedAnswer = false;
    tq.passedCurrent = false;
    tq.hadMistakeOnCurrent = false;
    tq.userVal = null;
  }

  function recordTopicMistake(tq, q) {
    if (!tq.mistakeItems) tq.mistakeItems = [];
    if (!tq.mistakeItems.includes(q)) {
      tq.mistakeItems.push(q);
    }
  }

  function startTopicQuiz(topicId) {
    const allLookup = []
      .concat(window.CA4_FORMAT_TOPICS || [], window.CA4_DISJOINT_TOPICS || [], window._CA4_TOPICS_CACHE || []);
    const topic = allLookup.find((t) => t.id === topicId);
    if (!topic) return;
    const saved = getTopicProgressMap()[topicId] || null;
    const savedLevel = saved && saved.levelFilter ? saved.levelFilter : 'all';
    const initialItems =
      savedLevel === 'all' ? topic.items : topic.items.filter((x) => x.level === savedLevel);
    const activeList = initialItems.length ? initialItems : topic.items;
    const restoredIdx = saved && typeof saved.idx === 'number' ? Math.max(0, Math.min(saved.idx, activeList.length - 1)) : 0;

    const mistakePrompts = new Set((saved && saved.mistakePrompts) || []);
    const restoredMistakes = topic.items.filter((q) => mistakePrompts.has(q.prompt));

    state.topicQuiz = {
      topic,
      levelFilter: initialItems.length ? savedLevel : 'all',
      filteredItems: activeList,
      idx: restoredIdx,
      wrongAttempts: [],
      shortAttempts: 0,
      revealedAnswer: false,
      passedCurrent: false,
      hadMistakeOnCurrent: false,
      userVal: null,
      firstTryCorrect: (saved && Number(saved.firstTryCorrect)) || 0,
      correctedCount: (saved && Number(saved.correctedCount)) || 0,
      mistakeItems: restoredMistakes,
      mistakeMode: false
    };
    $('topic-cards-grid').classList.add('hidden');
    $('topic-quiz-container').classList.remove('hidden');
    renderTopicQuizStage();
  }

  function renderTopicQuizStage() {
    const tq = state.topicQuiz;
    const container = $('topic-quiz-container');
    const items = tq.filteredItems || tq.topic.items;
    if (!items.length) {
      tq.mistakeMode = false;
      tq.levelFilter = 'all';
      tq.filteredItems = tq.topic.items;
    }
    const activeItems = tq.filteredItems;
    if (tq.idx >= activeItems.length) tq.idx = Math.max(0, activeItems.length - 1);
    const q = activeItems[tq.idx];
    const letters = ['A', 'B', 'C', 'D'];
    const isShort = q.type === 'short';
    const pct = activeItems.length ? Math.round(((tq.idx + 1) / activeItems.length) * 100) : 0;
    const anchors = extractMemoryAnchors(q);

    let bodyHtml = '';
    if (q.passage) {
      bodyHtml += `
        <div class="group-passage-card">
          <h4>${escapeHtml(q.groupTitle || 'Ngữ liệu tình huống')}</h4>
          <p>${escapeHtml(q.passage)}</p>
        </div>
      `;
    }

    bodyHtml += `
      <div class="question-card">
        <div class="question-meta-row">
          <span class="q-number">Câu ${tq.idx + 1} / ${activeItems.length}${tq.mistakeMode ? ' (Ôn câu từng sai)' : ''}</span>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            <button type="button" class="btn btn-outline btn-sm" id="btn-topic-speak" title="Đọc câu hỏi bằng giọng nói">🔊 Đọc</button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-topic-star" title="Lưu vào Flashcard cá nhân">☆ Lưu thẻ</button>
            ${q.is2025Update ? '<span class="badge badge-gold">Cập nhật 2025–2026</span>' : ''}
            <span class="q-level">${escapeHtml(q.level)}</span>
          </div>
        </div>
        <p class="q-prompt">${escapeHtml(q.prompt)}</p>
    `;

    if (isShort) {
      const mode = getShortInputMode(q);
      bodyHtml += `
        <div class="short-answer-box">
          <input type="text" id="topic-short-input" class="short-answer-input" value="${escapeHtml(tq.userVal || '')}" placeholder="${escapeHtml(q.placeholder || 'Nhập câu trả lời...')}" inputmode="${mode}" enterkeyhint="done" autocapitalize="off" spellcheck="false" ${tq.passedCurrent ? 'disabled' : ''} autocomplete="off" />
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${!tq.passedCurrent ? '<button class="btn btn-secondary" id="btn-topic-check-short">Kiểm tra đáp án</button>' : ''}
            ${!tq.passedCurrent && tq.shortAttempts > 0 && !tq.revealedAnswer ? '<button class="btn btn-outline btn-sm" id="btn-topic-reveal-short">Quên hẳn — Hiện đáp án để gõ lại nhớ</button>' : ''}
          </div>
        </div>
      `;
    } else {
      bodyHtml += '<div class="options-list">';
      (q.options || []).forEach((opt, oi) => {
        const isWrongElim = tq.wrongAttempts.includes(oi);
        const isRightDone = tq.passedCurrent && oi === q.answer;
        let cls = 'option-item';
        let tag = '';
        if (isRightDone) {
          cls += ' correct';
          tag = '<span class="review-option-tag is-right">✓ Đáp án đúng</span>';
        } else if (isWrongElim) {
          cls += ' wrong-eliminated';
          tag = '<span class="review-option-tag is-wrong">✗ Sai — Đã loại</span>';
        }
        bodyHtml += `
          <div class="${cls}" data-topic-opt="${oi}" role="button" tabindex="${isWrongElim || tq.passedCurrent ? '-1' : '0'}">
            <span class="option-letter">${letters[oi]}</span>
            <span class="opt-text" style="flex:1;">${escapeHtml(opt)}</span>
            ${tag}
          </div>
        `;
      });
      bodyHtml += '</div>';
    }

    if (!tq.passedCurrent && (tq.wrongAttempts.length > 0 || tq.shortAttempts > 0)) {
      const hintText = buildRecallHint(q);
      const revealNotice =
        isShort && tq.revealedAnswer
          ? `<div class="retry-reveal-box"><strong>Đáp án chuẩn để gõ lại cho nhớ:</strong> <code>${escapeHtml(q.displayAnswer)}</code></div>`
          : '';
      bodyHtml += `
        <div class="retry-banner">
          <strong>✗ Chưa chính xác${isShort ? ` (lần thử ${tq.shortAttempts})` : ''} — Bắt buộc làm lại cho đúng mới được sang câu tiếp theo!</strong>
          <div class="retry-hint-text"><strong>💡 Gợi ý nhớ nhanh:</strong> ${escapeHtml(hintText)}</div>
          ${revealNotice}
        </div>
      `;
    }

    if (tq.passedCurrent) {
      const coreRight = isShort ? q.displayAnswer : `${letters[q.answer]}. ${(q.options && q.options[q.answer]) || ''}`;
      const statusBadge = tq.hadMistakeOnCurrent
        ? '<span class="badge badge-crimson">✓ Đã sửa đúng (Đã lưu vào mục Ôn câu sai)</span>'
        : '<span class="badge badge-emerald">✓ Xuất sắc — Đúng ngay lần đầu!</span>';
      bodyHtml += `
        <div class="memory-anchor-card">
          <div class="memory-anchor-head">
            <strong class="memory-anchor-title">CHỐT ĐÁP ÁN &amp; MẸO GHI NHỚ</strong>
            ${statusBadge}
          </div>
          <div class="memory-core-answer">
            <strong>Đáp án cần nhớ:</strong> ${escapeHtml(coreRight)}
          </div>
          ${
            anchors.length
              ? `<div class="memory-tags-row">${anchors.map((a) => `<span class="memory-tag">${escapeHtml(a)}</span>`).join('')}</div>`
              : ''
          }
          <div class="memory-anchor-desc">
            <strong>Bản chất pháp lý:</strong> ${escapeHtml(q.explanation)}
          </div>
        </div>
      `;
    }
    bodyHtml += '</div>';

    const levels = ['all', 'Nhận biết', 'Thông hiểu', 'Vận dụng'];
    const levelTabsHtml = levels
      .map((lv) => {
        const cnt = lv === 'all' ? tq.topic.items.length : tq.topic.items.filter((x) => x.level === lv).length;
        if (lv !== 'all' && cnt === 0) return '';
        return `<button class="filter-tab ${!tq.mistakeMode && tq.levelFilter === lv ? 'active' : ''}" data-topic-level="${lv}">${lv === 'all' ? 'Tất cả' : lv} (${cnt})</button>`;
      })
      .join('');

    const mistakeCount = (tq.mistakeItems || []).length;
    const canGoNext = tq.passedCurrent && tq.idx < activeItems.length - 1;

    container.innerHTML = `
      <div class="panel">
        <div class="mcq-section-banner">
          <div>
            <button class="link-btn" id="btn-topic-back">← Chọn chuyên đề khác</button>
            <h2 style="margin-top:6px;">${escapeHtml(tq.topic.title)}</h2>
          </div>
          <div class="topic-stats-strip">
            <span class="badge badge-emerald">Thuộc ngay: ${tq.firstTryCorrect}</span>
            <span class="badge badge-navy">Đã sửa đúng: ${tq.correctedCount}</span>
            ${
              mistakeCount > 0
                ? `<button class="btn btn-sm btn-mistake-drill" id="btn-topic-drill-mistakes">${tq.mistakeMode ? `Đang ôn câu sai (${mistakeCount})` : `🔁 Ôn lại ${mistakeCount} câu từng sai`}</button>`
                : ''
            }
          </div>
        </div>
        <div class="topic-quiz-toolbar">
          <div class="mcq-filter-tabs" style="margin:0;">${levelTabsHtml}</div>
          <div class="topic-jump-box">
            <label for="topic-jump-input">Đến câu:</label>
            <input type="number" id="topic-jump-input" class="topic-jump-input" min="1" max="${activeItems.length}" value="${tq.idx + 1}" />
            <button class="btn btn-outline btn-sm" id="btn-topic-jump">Đi</button>
            <button class="btn btn-outline btn-sm" id="btn-topic-shuffle" title="Trộn ngẫu nhiên thứ tự câu hỏi hiện tại">🔀 Trộn</button>
            <button class="btn btn-outline-danger btn-sm" id="btn-topic-reset" title="Đặt lại tiến độ chuyên đề về câu 1">↺ Làm lại</button>
          </div>
        </div>
        <div class="progress-mini-track" title="Tiến độ ${pct}%">
          <div class="progress-mini-fill" style="width:${pct}%"></div>
        </div>
        ${bodyHtml}
        <div class="mcq-nav-footer">
          <button class="btn btn-outline" id="btn-topic-prev" ${tq.idx === 0 ? 'disabled' : ''}>← Câu trước</button>
          <span class="meta-subtle-text">
            ${!tq.passedCurrent ? 'Chế độ học chắc: Hãy trả lời đúng để mở khóa Câu tiếp theo' : tq.idx >= activeItems.length - 1 ? 'Đã tới câu cuối danh sách.' : 'Đã chốt kiến thức — Bấm → hoặc Enter để sang câu kế tiếp'}
          </span>
          <button class="btn btn-primary" id="btn-topic-next" ${!canGoNext ? 'disabled' : ''}>Câu tiếp theo →</button>
        </div>
      </div>
    `;

    $('btn-topic-back').addEventListener('click', () => {
      saveTopicProgress(tq.topic.id, tq);
      state.topicQuiz = null;
      $('topic-quiz-container').classList.add('hidden');
      $('topic-cards-grid').classList.remove('hidden');
      renderTopicCards();
    });
    $('btn-topic-prev').addEventListener('click', () => {
      if (tq.idx > 0) {
        tq.idx--;
        resetCurrentTopicQuestionState(tq);
        saveTopicProgress(tq.topic.id, tq);
        renderTopicQuizStage();
      }
    });
    $('btn-topic-next').addEventListener('click', () => {
      if (tq.passedCurrent && tq.idx < activeItems.length - 1) {
        tq.idx++;
        resetCurrentTopicQuestionState(tq);
        saveTopicProgress(tq.topic.id, tq);
        renderTopicQuizStage();
      }
    });

    const shuffleBtn = $('btn-topic-shuffle');
    if (shuffleBtn) {
      shuffleBtn.addEventListener('click', () => {
        const arr = (tq.filteredItems || tq.topic.items).slice();
        for (let i = arr.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = arr[i];
          arr[i] = arr[j];
          arr[j] = tmp;
        }
        tq.filteredItems = arr;
        tq.idx = 0;
        resetCurrentTopicQuestionState(tq);
        renderTopicQuizStage();
        showToast('Đã xáo trộn ngẫu nhiên thứ tự câu hỏi!');
      });
    }

    const resetBtn = $('btn-topic-reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        resetTopicProgress(tq.topic.id);
        tq.levelFilter = 'all';
        tq.mistakeMode = false;
        tq.filteredItems = tq.topic.items;
        tq.idx = 0;
        tq.firstTryCorrect = 0;
        tq.correctedCount = 0;
        tq.mistakeItems = [];
        resetCurrentTopicQuestionState(tq);
        renderTopicQuizStage();
        showToast('Đã đặt lại tiến độ chuyên đề về câu 1.');
      });
    }

    const drillBtn = $('btn-topic-drill-mistakes');
    if (drillBtn) {
      drillBtn.addEventListener('click', () => {
        if (!tq.mistakeItems || !tq.mistakeItems.length) return;
        tq.mistakeMode = true;
        tq.filteredItems = tq.mistakeItems.slice();
        tq.idx = 0;
        resetCurrentTopicQuestionState(tq);
        renderTopicQuizStage();
      });
    }

    container.querySelectorAll('[data-topic-level]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lv = btn.dataset.topicLevel;
        tq.mistakeMode = false;
        tq.levelFilter = lv;
        tq.filteredItems = lv === 'all' ? tq.topic.items : tq.topic.items.filter((x) => x.level === lv);
        tq.idx = 0;
        resetCurrentTopicQuestionState(tq);
        saveTopicProgress(tq.topic.id, tq);
        renderTopicQuizStage();
      });
    });

    const doJump = () => {
      const targetNum = parseInt($('topic-jump-input').value, 10);
      if (!isNaN(targetNum) && targetNum >= 1 && targetNum <= activeItems.length) {
        tq.idx = targetNum - 1;
        resetCurrentTopicQuestionState(tq);
        saveTopicProgress(tq.topic.id, tq);
        renderTopicQuizStage();
      }
    };
    $('btn-topic-jump').addEventListener('click', doJump);
    $('topic-jump-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doJump();
    });

    if (isShort && !tq.passedCurrent) {
      const inp = $('topic-short-input');
      const submitShort = () => {
        tq.userVal = inp.value;
        if (isShortAnswerCorrect(q, tq.userVal)) {
          tq.passedCurrent = true;
          triggerHaptic(8);
          if (tq.hadMistakeOnCurrent) {
            tq.correctedCount++;
          } else {
            tq.firstTryCorrect++;
            if (tq.mistakeMode) {
              tq.mistakeItems = tq.mistakeItems.filter((item) => item !== q);
            }
          }
        } else {
          tq.shortAttempts++;
          tq.hadMistakeOnCurrent = true;
          triggerHaptic(18);
          recordTopicMistake(tq, q);
        }
        saveTopicProgress(tq.topic.id, tq);
        emitCA4Event('ca4:topic-answered', { topicId: tq.topic.id, question: q, isCorrect: tq.passedCurrent && !tq.hadMistakeOnCurrent });
        renderTopicQuizStage();
      };
      $('btn-topic-check-short').addEventListener('click', submitShort);
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submitShort();
      });
      const revealBtn = $('btn-topic-reveal-short');
      if (revealBtn) {
        revealBtn.addEventListener('click', () => {
          tq.revealedAnswer = true;
          tq.hadMistakeOnCurrent = true;
          recordTopicMistake(tq, q);
          saveTopicProgress(tq.topic.id, tq);
          emitCA4Event('ca4:topic-answered', { topicId: tq.topic.id, question: q, isCorrect: false });
          renderTopicQuizStage();
        });
      }
      if (tq.shortAttempts > 0 && inp.focus) {
        inp.focus();
      }
    } else if (!isShort && !tq.passedCurrent) {
      container.querySelectorAll('[data-topic-opt]').forEach((el) => {
        el.addEventListener('click', () => {
          const oi = parseInt(el.dataset.topicOpt, 10);
          if (tq.wrongAttempts.includes(oi)) return;
          tq.userVal = oi;
          if (oi === q.answer) {
            tq.passedCurrent = true;
            triggerHaptic(8);
            if (tq.hadMistakeOnCurrent) {
              tq.correctedCount++;
            } else {
              tq.firstTryCorrect++;
              if (tq.mistakeMode) {
                tq.mistakeItems = tq.mistakeItems.filter((item) => item !== q);
              }
            }
          } else {
            tq.wrongAttempts.push(oi);
            tq.hadMistakeOnCurrent = true;
            triggerHaptic(18);
            recordTopicMistake(tq, q);
          }
          saveTopicProgress(tq.topic.id, tq);
          emitCA4Event('ca4:topic-answered', { topicId: tq.topic.id, question: q, isCorrect: oi === q.answer });
          renderTopicQuizStage();
        });
      });
    }
    emitCA4Event('ca4:topic-stage-rendered', { topicId: tq.topic.id, question: q });
  }

  // ==================== HISTORY VIEW ====================
  function renderHistoryView() {
    const allHistory = getHistory();
    const allSavedEssays = getSavedEssaysList();
    const container = $('history-list');
    if (!container) return;

    const filterMode = state.historyFilter || 'all';
    const qNorm = stripVietnameseAccents(normalizeShortAnswer(state.historyQuery || ''));

    document.querySelectorAll('#history-filter-tabs [data-hist-filter]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.histFilter === filterMode);
    });

    if (!allHistory.length && !allSavedEssays.length) {
      container.innerHTML =
        '<div class="panel" style="text-align:center;">Bạn chưa nộp bài thi hay lưu bài viết Tự luận nào. Hãy chọn 1 trong 60 đề 0% trùng hoặc mở Kho 800 đề Tự luận!</div>';
      return;
    }

    const savedEssays =
      filterMode === 'all' || filterMode === 'essay'
        ? allSavedEssays.filter((s) => {
            if (!qNorm) return true;
            const hay = stripVietnameseAccents(`${s.essayIdx + 1} ${s.title || ''}`.toLowerCase());
            return hay.includes(qNorm);
          })
        : [];

    const history = allHistory
      .map((h, origIdx) => ({ h, origIdx }))
      .filter(({ h }) => {
        if (filterMode === 'essay') return false;
        if (filterMode === 'full' && h.isQuickExam) return false;
        if (filterMode === 'quick' && !h.isQuickExam) return false;
        if (!qNorm) return true;
        const hay = stripVietnameseAccents(
          `${h.examCode || ''} ${h.essayTitle || ''} ${h.candidateSbd || ''}`.toLowerCase()
        );
        return hay.includes(qNorm);
      });

    if (!savedEssays.length && !history.length) {
      container.innerHTML =
        '<div class="panel" style="text-align:center;">Không tìm thấy bài thi hoặc bài Tự luận nào khớp bộ lọc hiện tại.</div>';
      return;
    }

    const savedSectionHtml = savedEssays.length
      ? `
        <h2 style="margin:0 0 12px;font-size:18px;color:var(--ui-text-strong);">Bài viết Tự luận đã lưu (${savedEssays.length} bài)</h2>
        ${savedEssays
          .map((s) => {
            const dtStr = new Date(s.updatedAt).toLocaleString('vi-VN');
            return `
              <div class="review-question-item is-correct">
                <div class="question-meta-row">
                  <strong>ĐỀ TỰ LUẬN #${String(s.essayIdx + 1).padStart(3, '0')} — ${escapeHtml(s.title)}</strong>
                  <span class="time-hint">Lưu lúc ${escapeHtml(dtStr)}</span>
                </div>
                <p style="margin:6px 0 10px;font-size:14px;">
                  <strong>Số từ đã viết:</strong> ${s.wordCount} / 500 từ tối thiểu
                  ${s.wordCount >= 500 ? '<span class="badge badge-emerald" style="margin-left:6px;">Đạt chuẩn độ dài</span>' : '<span class="badge badge-crimson" style="margin-left:6px;">Chưa đủ 500 từ</span>'}
                </p>
                <div class="history-card-actions">
                  <button class="btn btn-primary btn-sm" data-view-essay-solution="${s.essayIdx}">Xem bài đã lưu &amp; Đáp án chi tiết</button>
                  <button class="btn btn-outline btn-sm" data-practice-essay="${s.essayIdx}">Mở viết tiếp bài này</button>
                  <button class="btn btn-outline-danger btn-sm" data-delete-saved-essay="${s.essayIdx}">Xóa</button>
                </div>
              </div>
            `;
          })
          .join('')}
      `
      : '';

    const fullExamHtml = history.length
      ? `
        <h2 style="margin:${savedEssays.length ? '24px' : '0'} 0 12px;font-size:18px;color:var(--ui-text-strong);">Lịch sử Bài thi đã nộp (${history.length} lượt)</h2>
        ${history
          .map(({ h, origIdx }) => {
            const dt = new Date(h.completedAt);
            const dateStr = dt.toLocaleString('vi-VN');
            const rubricBadge = h.essayRubric && typeof h.essayRubric.total === 'number'
              ? ` <span class="badge badge-gold">TL tự chấm: ${Number(h.essayRubric.total).toFixed(1)}/30đ</span>`
              : '';
            const sessionTag = h.isDynamicSlot && h.attemptCode ? ` <span class="badge badge-navy" style="font-size:11px;">#${escapeHtml(h.attemptCode)}</span>` : '';
            return `
              <div class="review-question-item is-correct">
                <div class="question-meta-row">
                  <strong>${escapeHtml(h.examCode)}${sessionTag} — ${escapeHtml(h.essayTitle)}</strong>
                  <span class="time-hint">${escapeHtml(dateStr)} • ${h.elapsedMinutes} phút</span>
                </div>
                <p style="margin:4px 0 10px;font-size:14px;">
                  ${h.candidateSbd ? `<strong>SBD:</strong> ${escapeHtml(h.candidateSbd)} &nbsp;|&nbsp; ` : ''}
                  <strong>Trắc nghiệm:</strong> ${h.mcqCorrect}/${h.mcqTotal} câu đúng (<strong>${Number(h.mcqScore).toFixed(2)}/70đ</strong>) &nbsp;|&nbsp;
                  <strong>Tự luận:</strong> ${h.essayWordCount} từ${rubricBadge}
                </p>
                <div class="history-card-actions">
                  <button class="btn btn-primary btn-sm" data-view-history-full="${origIdx}">Xem lại Trắc nghiệm &amp; Tự luận (Đầy đủ đáp án)</button>
                  <button class="btn btn-outline btn-sm" data-view-history-essay="${origIdx}">Mở nhanh Đáp án Tự luận</button>
                  ${h.examId ? `<button class="btn btn-outline btn-sm" data-start-exam="${escapeHtml(h.examId)}">${h.isDynamicSlot ? 'Thi lượt mới' : 'Thi lại mã đề này'}</button>` : ''}
                  <button class="btn btn-outline-danger btn-sm" data-delete-history="${origIdx}" data-delete-history-key="${escapeHtml(getExamRecordKey(h))}">Xóa</button>
                </div>
              </div>
            `;
          })
          .join('')}
      `
      : '';

    container.innerHTML = savedSectionHtml + fullExamHtml;
  }

  // ==================== CALCULATOR IN STRUCTURE VIEW ====================
  function initAdmissionCalculator() {
    const ids = ['calc-essay', 'calc-mcq', 'calc-bonus'];
    const recalc = () => {
      const e = Math.min(30, Math.max(0, parseFloat($('calc-essay').value) || 0));
      const m = Math.min(70, Math.max(0, parseFloat($('calc-mcq').value) || 0));
      const b = Math.min(5, Math.max(0, parseFloat($('calc-bonus').value) || 0));
      const dxt = ((e + m) * 3) / 10 + b;
      $('calc-output').textContent = dxt.toFixed(2);
    };
    ids.forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('input', recalc);
    });
    recalc();
  }

  // ==================== GLOBAL EVENTS & INIT ====================
  function bindEvents() {
    document.addEventListener('click', (e) => {
      const sampleTab = e.target.closest('[data-sample-tab]');
      if (sampleTab) {
        const group = sampleTab.closest('[data-sample-group]');
        if (!group) return;
        const target = sampleTab.dataset.sampleTab;
        group.querySelectorAll('[data-sample-tab]').forEach((btn) => {
          const active = btn.dataset.sampleTab === target;
          btn.classList.toggle('active', active);
          btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        group.querySelectorAll('[data-sample-panel]').forEach((panel) => {
          panel.classList.toggle('hidden', panel.dataset.samplePanel !== target);
        });
        return;
      }

      const copySampleBtn = e.target.closest('[data-copy-sample-essay]');
      if (copySampleBtn) {
        const group = copySampleBtn.closest('[data-sample-group]');
        if (!group) return;
        const activePanel = group.querySelector('.sample-essay-panel:not(.hidden)');
        if (!activePanel) return;
        const text = Array.from(activePanel.querySelectorAll('.sample-essay-prose p'))
          .map((p) => p.textContent.replace(/^\[[^\]]+\]\s*/, '').trim())
          .filter(Boolean)
          .join('\n\n');
        copyTextSafe(text, 'Đã sao chép bài văn mẫu đang xem.');
        return;
      }

      const viewTrigger = e.target.closest('[data-view]');
      if (viewTrigger) {
        const targetView = viewTrigger.dataset.view;
        const jumpHlu = viewTrigger.dataset.jumpHlu;
        if (jumpHlu || (targetView === 'topic-practice' && viewTrigger.classList.contains('nav-btn'))) {
          state.topicQuiz = null;
        }
        switchView(targetView);
        if (jumpHlu && targetView === 'topic-practice') {
          startTopicQuiz(jumpHlu);
        }
        return;
      }

      const startOrigBtn = e.target.closest('[data-start-original]');
      if (startOrigBtn) {
        openExamCheckin(startOrigBtn.dataset.startOriginal, { forceOriginal: true });
        return;
      }

      const startBtn = e.target.closest('[data-start-exam]');
      if (startBtn) {
        openExamCheckin(startBtn.dataset.startExam);
        return;
      }

      const essayPracticeBtn = e.target.closest('[data-practice-essay]');
      if (essayPracticeBtn) {
        startStandaloneEssayPractice(parseInt(essayPracticeBtn.dataset.practiceEssay, 10));
        return;
      }

      const viewEssaySolBtn = e.target.closest('[data-view-essay-solution]');
      if (viewEssaySolBtn) {
        openEssaySolutionModal(parseInt(viewEssaySolBtn.dataset.viewEssaySolution, 10));
        return;
      }

      const viewHistFullBtn = e.target.closest('[data-view-history-full]');
      if (viewHistFullBtn) {
        openHistoryFullReview(parseInt(viewHistFullBtn.dataset.viewHistoryFull, 10));
        return;
      }

      const delEssayBtn = e.target.closest('[data-delete-saved-essay]');
      if (delEssayBtn) {
        const essayIdx = parseInt(delEssayBtn.dataset.deleteSavedEssay, 10);
        const target = getSavedEssaysMap()[String(essayIdx)];
        if (target) {
          showModal(
            'Xóa bài Tự luận đã lưu?',
            `<p>Bạn có chắc muốn xóa bài viết <strong>Đề #${String(essayIdx + 1).padStart(3, '0')} — ${escapeHtml(target.title || '')}</strong>? Thay đổi sẽ được đồng bộ trên mọi thiết bị.</p>`,
            [
              { label: 'Hủy', className: 'btn btn-outline' },
              {
                label: 'Xóa bài viết',
                className: 'btn btn-danger',
                onClick: () => {
                  const deleted = deleteSavedEssayRecord(essayIdx);
                  if (deleted) {
                    renderHistoryView();
                    emitCA4Event('ca4:data-synced', { viewName: state.currentView });
                    emitCA4Event('ca4:study-updated', { source: 'essay-delete', immediate: true });
                    showToast(`Đã xóa bài Tự luận #${String(essayIdx + 1).padStart(3, '0')}.`);
                  } else {
                    showToast('Bài viết không còn tồn tại.');
                  }
                }
              }
            ]
          );
        }
        return;
      }

      const delHistBtn = e.target.closest('[data-delete-history]');
      if (delHistBtn) {
        const idx = parseInt(delHistBtn.dataset.deleteHistory, 10);
        const recKey = delHistBtn.dataset.deleteHistoryKey || '';
        const list = getHistory().slice();
        const found = (recKey && list.find((item) => getExamRecordKey(item) === recKey)) || list[idx];
        if (found) {
          const targetCode = found.examCode || 'lượt thi này';
          const stableKey = getExamRecordKey(found) || recKey;
          showModal(
            'Xóa lượt thi?',
            `<p>Bạn có chắc muốn xóa lịch sử bài thi <strong>${escapeHtml(targetCode)}</strong>? Thay đổi sẽ được đồng bộ trên mọi thiết bị.</p>`,
            [
              { label: 'Hủy', className: 'btn btn-outline' },
              {
                label: 'Xóa',
                className: 'btn btn-danger',
                onClick: () => {
                  const deleted = deleteHistoryRecord(stableKey || idx);
                  if (deleted) {
                    renderHistoryView();
                    renderExamDirectory();
                    emitCA4Event('ca4:data-synced', { viewName: state.currentView });
                    emitCA4Event('ca4:study-updated', { source: 'history-delete', immediate: true });
                    showToast(`Đã xóa lịch sử ${targetCode}.`);
                  } else {
                    renderHistoryView();
                    showToast('Lượt thi này đã được xóa trước đó.');
                  }
                }
              }
            ]
          );
        }
        return;
      }

      const viewHistEssayBtn = e.target.closest('[data-view-history-essay]');
      if (viewHistEssayBtn) {
        const idx = parseInt(viewHistEssayBtn.dataset.viewHistoryEssay, 10);
        const hist = getHistory()[idx];
        if (!hist) return;
        const bank = window.CA4_ESSAY_BANK || [];
        let essayIdx = typeof hist.essayIdx === 'number' && hist.essayIdx >= 0 && hist.essayIdx < bank.length ? hist.essayIdx : bank.findIndex((es) => es.title === hist.essayTitle);
        if (essayIdx < 0 && hist.examId && typeof window.getCA4ExamById === 'function') {
          const ex = window.getCA4ExamById(hist.examId);
          if (ex && ex.essay) {
            essayIdx = bank.findIndex((es) => es.title === ex.essay.title);
          }
        }
        if (essayIdx >= 0) {
          openEssaySolutionModal(essayIdx, hist.essayText || '', hist.essayWordCount || 0, true);
        }
        return;
      }

      const resetHomeBtn = e.target.closest('[data-reset-home-filter]');
      if (resetHomeBtn) {
        state.searchQuery = '';
        state.examStatusFilter = 'disjoint';
        state.currentPage = 1;
        const sInp = $('exam-search-input');
        if (sInp) sInp.value = '';
        renderExamDirectory();
        return;
      }

      const resetTopicBtn = e.target.closest('[data-reset-topic-progress]');
      if (resetTopicBtn) {
        const tid = resetTopicBtn.dataset.resetTopicProgress;
        if (tid) {
          resetTopicProgress(tid);
          renderTopicCards();
          showToast('Đã đặt lại tiến độ ôn tập dạng thức này.');
        }
        return;
      }

      const quickFmtBtn = e.target.closest('[data-quick-format]');
      if (quickFmtBtn) {
        const examObj = buildFormatDrillExam(quickFmtBtn.dataset.quickFormat);
        if (examObj) startExam(examObj);
        return;
      }

      const topicBtn = e.target.closest('[data-topic-id]');
      if (topicBtn) {
        startTopicQuiz(topicBtn.dataset.topicId);
        return;
      }

      const pageBtn = e.target.closest('[data-page]');
      if (pageBtn && !pageBtn.disabled) {
        state.currentPage = parseInt(pageBtn.dataset.page, 10);
        renderExamDirectory();
        return;
      }

      const essayPageBtn = e.target.closest('[data-essay-page]');
      if (essayPageBtn && !essayPageBtn.disabled) {
        state.essayBankPage = parseInt(essayPageBtn.dataset.essayPage, 10);
        renderEssayBankView();
        return;
      }

      const essayTopicTab = e.target.closest('#essay-topic-tabs [data-essay-topic]');
      if (essayTopicTab) {
        state.essayTopicFilter = essayTopicTab.dataset.essayTopic || 'all';
        state.essayBankPage = 1;
        renderEssayBankView();
        return;
      }

      if (e.target.closest('[data-reset-essay-filter]')) {
        state.essayBankQuery = '';
        state.essayTopicFilter = 'all';
        state.essayStatusFilter = 'all';
        state.essayBankPage = 1;
        const sEl = $('essay-bank-search');
        if (sEl) sEl.value = '';
        const stEl = $('essay-status-filter');
        if (stEl) stEl.value = 'all';
        renderEssayBankView();
        return;
      }

      const examStatusTab = e.target.closest('#exam-status-tabs [data-exam-status]');
      if (examStatusTab) {
        state.examStatusFilter = examStatusTab.dataset.examStatus || 'disjoint';
        state.currentPage = 1;
        renderExamDirectory();
        return;
      }

      if (e.target.closest('[data-resume-draft]')) {
        resumeDraftExam();
        return;
      }

      if (e.target.closest('[data-discard-draft]')) {
        clearDraft();
        renderExamDirectory();
        showToast('Đã xóa phiên thi nháp.');
        return;
      }

      const jumpBtn = e.target.closest('[data-jump-idx]');
      if (jumpBtn) {
        cancelPendingAutoAdvance();
        state.currentQuestionIndex = parseInt(jumpBtn.dataset.jumpIdx, 10);
        state.mcqFilter = 'all';
        renderMcqPhase();
        return;
      }

      const filterTab = e.target.closest('.mcq-filter-tabs [data-part]');
      if (filterTab) {
        cancelPendingAutoAdvance();
        state.mcqFilter = filterTab.dataset.part;
        const filtered = getFilteredQuestionIndices();
        if (filtered.length && !filtered.includes(state.currentQuestionIndex)) {
          state.currentQuestionIndex = filtered[0];
        } else if (!filtered.length) {
          showToast(state.mcqFilter === 'unanswered' ? 'Tuyệt vời! Bạn đã làm hết tất cả câu.' : 'Chưa có câu nào trong mục lọc này.');
        }
        renderMcqPhase();
      }
    });

    const autoAdvEl = $('mcq-auto-advance');
    if (autoAdvEl) {
      autoAdvEl.addEventListener('change', (e) => {
        state.autoAdvance = Boolean(e.target.checked);
        emitCA4Event('ca4:study-updated', { source: 'prefs' });
        showToast(state.autoAdvance ? 'Đã bật tự động chuyển câu khi chọn đáp án.' : 'Đã tắt tự động chuyển câu.');
      });
    }

    $('brand-home').addEventListener('click', () => switchView('home'));
    $('strict-mode-toggle').addEventListener('change', (e) => {
      state.strictMode = e.target.checked;
      emitCA4Event('ca4:study-updated', { source: 'prefs' });
    });

    const debouncedExamSearch = debounce((val) => {
      state.searchQuery = val;
      state.currentPage = 1;
      renderExamDirectory();
    }, 100);
    $('exam-search-input').addEventListener('input', (e) => {
      debouncedExamSearch(e.target.value);
    });
    $('exam-search-input').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const raw = String(e.target.value || '').trim();
      const numMatch = raw.match(/(?:ca4[-\s]*)?0*(\d{1,3})$/i);
      const total = window.CA4_TOTAL_EXAM_CODES || 800;
      if (numMatch) {
        const num = parseInt(numMatch[1], 10);
        if (num >= 1 && num <= total) {
          e.preventDefault();
          openExamCheckin('exam-' + num);
        }
      }
    });

    const essaySearchEl = $('essay-bank-search');
    if (essaySearchEl) {
      const debouncedEssaySearch = debounce((val) => {
        state.essayBankQuery = val;
        state.essayBankPage = 1;
        renderEssayBankView();
      }, 100);
      essaySearchEl.addEventListener('input', (e) => {
        debouncedEssaySearch(e.target.value);
      });
    }

    const essayStatusEl = $('essay-status-filter');
    if (essayStatusEl) {
      essayStatusEl.addEventListener('change', (e) => {
        state.essayStatusFilter = e.target.value || 'all';
        state.essayBankPage = 1;
        renderEssayBankView();
      });
    }

    const randomEssayBtn = $('btn-random-essay');
    if (randomEssayBtn) {
      randomEssayBtn.addEventListener('click', () => {
        const indexed = getEssaySearchIndex();
        const pool =
          state.essayTopicFilter === 'all'
            ? indexed
            : indexed.filter((item) => item.category === state.essayTopicFilter);
        if (!pool.length) return;
        const picked = pool[Math.floor(Math.random() * pool.length)];
        startStandaloneEssayPractice(picked.idx);
      });
    }

    $('btn-random-exam').addEventListener('click', () => {
      const djList = window.CA4_DISJOINT_EXAMS || [];
      const pool = (window.CA4_OFFICIAL_REF_2026 ? ['exam-ref-2026'] : []).concat(djList.map((d) => d.id));
      if (!pool.length) {
        const total = window.CA4_TOTAL_EXAM_CODES || 800;
        openExamCheckin('exam-' + (Math.floor(Math.random() * total) + 1));
        return;
      }
      const pickedId = pool[Math.floor(Math.random() * pool.length)];
      openExamCheckin(pickedId);
    });

    $('btn-confirm-start-exam').addEventListener('click', launchExamFromCheckin);

    const rerollBtn = $('btn-reroll-checkin');
    if (rerollBtn) rerollBtn.addEventListener('click', rerollPendingCheckinExam);

    const randToggle = $('chk-random-toggle');
    if (randToggle) {
      randToggle.addEventListener('change', (e) => {
        state.pendingUseRandom = Boolean(e.target.checked);
        rerollPendingCheckinExam();
      });
    }

    // Topbar tools
    $('btn-font-dec').addEventListener('click', () => {
      state.fontSizePx = Math.max(13, state.fontSizePx - 1);
      applyExamFontSize();
      emitCA4Event('ca4:study-updated', { source: 'prefs' });
    });
    $('btn-font-inc').addEventListener('click', () => {
      state.fontSizePx = Math.min(20, state.fontSizePx + 1);
      applyExamFontSize();
      emitCA4Event('ca4:study-updated', { source: 'prefs' });
    });
    $('btn-fullscreen').addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {});
      } else {
        document.exitFullscreen && document.exitFullscreen().catch(() => {});
      }
    });

    // Essay controls
    $('essay-textarea').addEventListener('input', () => {
      updateWordCounterUI();
      scheduleSaveDraft();
    });
    $('essay-textarea').addEventListener('blur', flushDraftSave);

    $('btn-toggle-outline').addEventListener('click', () => {
      $('essay-outline-box').classList.toggle('hidden');
    });

    const insertTplBtn = $('btn-insert-essay-template');
    if (insertTplBtn) {
      insertTplBtn.addEventListener('click', () => {
        if (state.essayLocked) return;
        const area = $('essay-textarea');
        const title = (state.activeExam && state.activeExam.essay && state.activeExam.essay.title) || 'vấn đề nghị luận';
        const tpl =
          `MỞ BÀI:\n- Dẫn dắt bối cảnh thực tiễn và trích dẫn ngữ liệu đề bài.\n- Nêu vấn đề nghị luận: ${title}.\n\n` +
          `THÂN BÀI:\n1. Giải thích khái niệm & nhận thức cốt lõi:\n...\n\n` +
          `2. Phân tích ý nghĩa, thực trạng & dẫn chứng thực tế:\n...\n\n` +
          `3. Bàn luận mở rộng, phản đề & liên hệ trách nhiệm lực lượng CAND / bản thân:\n...\n\n` +
          `KẾT BÀI:\n- Khẳng định lại giá trị vấn đề và thông điệp hành động của người dự tuyển Văn bằng 2 CAND.\n`;
        const doInsert = () => {
          area.value = tpl;
          updateWordCounterUI();
          scheduleSaveDraft();
          showToast('Đã chèn khung bố cục 3 phần chuẩn BCA.');
        };
        if (area.value.trim().length > 0) {
          showModal('Chèn khung dàn ý vào bài viết?', '<p>Nội dung hiện tại trong khung soạn thảo sẽ được thay bằng khung bố cục 3 phần.</p>', [
            { label: 'Hủy', className: 'btn btn-outline' },
            { label: 'Chèn khung mẫu', className: 'btn btn-primary', onClick: doInsert }
          ]);
        } else {
          doInsert();
        }
      });
    }

    const copyEssayBtn = $('btn-copy-essay');
    if (copyEssayBtn) {
      copyEssayBtn.addEventListener('click', () => {
        const txt = ($('essay-textarea') && $('essay-textarea').value) || '';
        if (!txt.trim()) {
          showToast('Chưa có nội dung bài viết để sao chép.');
          return;
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(() => showToast('Đã sao chép bài viết vào Clipboard!')).catch(() => {});
        } else {
          $('essay-textarea').select && $('essay-textarea').select();
          document.execCommand && document.execCommand('copy');
          showToast('Đã sao chép bài viết!');
        }
      });
    }

    const dlEssayBtn = $('btn-download-essay');
    if (dlEssayBtn) {
      dlEssayBtn.addEventListener('click', () => {
        const txt = ($('essay-textarea') && $('essay-textarea').value) || '';
        if (!txt.trim()) {
          showToast('Chưa có nội dung bài viết để tải về.');
          return;
        }
        const title = (state.activeExam && state.activeExam.essay && state.activeExam.essay.title) || 'Bai-tu-luan-CA4';
        const header = `${title}\nSố từ: ${state.essayWordCount} từ\n${'='.repeat(50)}\n\n`;
        const blob = new Blob([header + txt], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ca4-tu-luan-${new Date().toISOString().slice(0, 10)}.txt`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast('Đã tải xuống file bài Tự luận (.txt).');
      });
    }

    $('btn-submit-essay').addEventListener('click', () => {
      flushDraftSave();
      handleRequestSubmitEssay();
    });
    $('btn-save-essay-only').addEventListener('click', () => {
      flushDraftSave();
      finishEssayPracticeOnly();
    });

    // MCQ navigation controls
    $('btn-prev-q').addEventListener('click', () => {
      cancelPendingAutoAdvance();
      const filtered = getFilteredQuestionIndices();
      const pos = filtered.indexOf(state.currentQuestionIndex);
      if (pos > 0) {
        state.currentQuestionIndex = filtered[pos - 1];
        renderMcqPhase();
      }
    });

    $('btn-next-q').addEventListener('click', () => {
      cancelPendingAutoAdvance();
      const filtered = getFilteredQuestionIndices();
      const pos = filtered.indexOf(state.currentQuestionIndex);
      if (pos >= 0 && pos < filtered.length - 1) {
        state.currentQuestionIndex = filtered[pos + 1];
        renderMcqPhase();
      }
    });

    $('btn-clear-q').addEventListener('click', () => {
      cancelPendingAutoAdvance();
      const curQ = state.activeExam.questions[state.currentQuestionIndex];
      delete state.answers[curQ.id];
      renderMcqPhase();
      saveDraft();
    });

    $('btn-flag-q').addEventListener('click', () => {
      const curQ = state.activeExam.questions[state.currentQuestionIndex];
      state.flagged[curQ.id] = !state.flagged[curQ.id];
      renderMcqPhase();
      saveDraft();
    });

    $('btn-submit-exam').addEventListener('click', handleRequestSubmitFullExam);

    $('btn-exit-exam').addEventListener('click', () => {
      showModal(
        'Thoát khỏi phòng thi?',
        '<p>Nếu thoát ngay bây giờ, phiên làm bài hiện tại sẽ dừng lại. Bạn có chắc chắn muốn quay về trang chủ?</p>',
        [
          { label: 'Tiếp tục làm bài', className: 'btn btn-outline' },
          {
            label: 'Thoát về trang chủ',
            className: 'btn btn-danger',
            onClick: () => {
              stopTimer();
              clearDraft();
              switchView('home');
            }
          }
        ]
      );
    });

    const exportCsvBtn = $('btn-export-history-csv');
    if (exportCsvBtn) {
      exportCsvBtn.addEventListener('click', () => {
        const history = getHistory();
        if (!history.length) {
          showToast('Chưa có bài thi nào để xuất bảng điểm CSV.');
          return;
        }
        const csvCell = (v) => {
          const s = String(v == null ? '' : v);
          const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
          return '"' + safe.replace(/"/g, '""') + '"';
        };
        const headers = ['STT', 'Ma de', 'SBD', 'Chuyen de Tu luan', 'Dung TN', 'Tong TN', 'Diem TN (/70)', 'So tu TL', 'TL tu cham (/30)', 'Thoi gian (phut)', 'Ngay nop'];
        const rows = history.map((h, i) => [
          i + 1,
          h.examCode || '',
          h.candidateSbd || '',
          h.essayTitle || '',
          h.mcqCorrect || 0,
          h.mcqTotal || 0,
          Number(h.mcqScore || 0).toFixed(2),
          h.essayWordCount || 0,
          h.essayRubric && typeof h.essayRubric.total === 'number' ? Number(h.essayRubric.total).toFixed(2) : '',
          h.elapsedMinutes || 0,
          h.completedAt ? new Date(h.completedAt).toLocaleString('vi-VN') : ''
        ]);
        const csv = '\uFEFF' + [headers].concat(rows).map((r) => r.map(csvCell).join(',')).join('\r\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ca4-bang-diem-ca-nhan-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast('Đã xuất bảng điểm cá nhân (.csv chuẩn Excel).');
      });
    }

    const exportBtn = $('btn-export-history');
    if (exportBtn) {
      exportBtn.addEventListener('click', () => {
        const extraData = {};
        emitCA4Event('ca4:collect-export', { extraData });
        const payload = {
          version: 2,
          exportedAt: new Date().toISOString(),
          candidate: state.candidate,
          fullExams: getHistory(),
          savedEssays: getSavedEssaysList(),
          topicProgress: getTopicProgressMap(),
          extraData: extraData
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ca4-sao-luu-toan-bo-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast('Đã xuất file sao lưu toàn bộ tiến độ & lịch sử (.json).');
      });
    }

    const importBtn = $('btn-import-history');
    const importInput = $('import-history-file');
    if (importBtn && importInput) {
      importBtn.addEventListener('click', () => {
        importInput.value = '';
        importInput.click();
      });
      importInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result || '{}'));
            let addedExams = 0;
            let addedEssays = 0;
            const restoreTs = Math.max(Date.now(), getHistoryClearedAt() + 1);
            if (Array.isArray(parsed.fullExams)) {
              const cur = getHistory().slice();
              const seen = new Set(cur.map((h) => getExamRecordKey(h)));
              const delMap = Object.assign({}, getDeletedExamsMap());
              let delChanged = false;
              parsed.fullExams.forEach((h) => {
                if (!h || !h.examCode || !h.completedAt) return;
                const key = getExamRecordKey(h);
                if (delMap[key]) {
                  delete delMap[key];
                  delChanged = true;
                }
                if (!seen.has(key)) {
                  seen.add(key);
                  const copy = Object.assign({}, h, { restoredAt: restoreTs });
                  cur.push(copy);
                  addedExams++;
                }
              });
              if (delChanged) persistDeletedExamsMap(delMap);
              cur.sort((a, b) => toMsSafe(b.completedAt) - toMsSafe(a.completedAt));
              persistHistory(cur);
            }
            if (Array.isArray(parsed.savedEssays)) {
              const map = Object.assign({}, getSavedEssaysMap());
              const delEssayMap = Object.assign({}, getDeletedEssaysMap());
              let delEssayChanged = false;
              parsed.savedEssays.forEach((s) => {
                if (!s || typeof s.essayIdx !== 'number' || !s.text) return;
                const k = String(s.essayIdx);
                if (delEssayMap[k]) {
                  delete delEssayMap[k];
                  delEssayChanged = true;
                }
                const prev = map[k];
                if (!prev || toMsSafe(s.updatedAt) > toMsSafe(prev.updatedAt)) {
                  map[k] = Object.assign({}, s, { restoredAt: restoreTs });
                  addedEssays++;
                }
              });
              if (delEssayChanged) persistDeletedEssaysMap(delEssayMap);
              savedEssaysCache = map;
              localStorage.setItem(STORAGE_SAVED_ESSAYS_KEY, JSON.stringify(map));
              updateHistoryCountBadge();
            }
            if (parsed.topicProgress && typeof parsed.topicProgress === 'object') {
              const mergedTopics = Object.assign({}, getTopicProgressMap(), parsed.topicProgress);
              topicProgressCache = mergedTopics;
              localStorage.setItem(STORAGE_TOPIC_PROGRESS_KEY, JSON.stringify(mergedTopics));
            }
            if (typeof invalidateCaches === 'function') invalidateCaches();
            if (parsed.extraData && typeof parsed.extraData === 'object') {
              emitCA4Event('ca4:restore-import', { extraData: parsed.extraData });
            }
            renderHistoryView();
            renderExamDirectory();
            emitCA4Event('ca4:data-synced', { viewName: state.currentView });
            emitCA4Event('ca4:study-updated', { source: 'import', immediate: true });
            showToast(`Đã khôi phục +${addedExams} lượt thi, +${addedEssays} bài Tự luận & toàn bộ dữ liệu ôn tập.`);
          } catch (err) {
            showToast('File JSON sao lưu không hợp lệ.');
          }
        };
        reader.readAsText(file, 'utf8');
      });
    }

    const histSearchEl = $('history-search-input');
    if (histSearchEl) {
      const debouncedHistSearch = debounce((val) => {
        state.historyQuery = val;
        renderHistoryView();
      }, 100);
      histSearchEl.addEventListener('input', (e) => debouncedHistSearch(e.target.value));
    }

    const histFilterEl = $('history-filter-tabs');
    if (histFilterEl) {
      histFilterEl.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-hist-filter]');
        if (!btn) return;
        state.historyFilter = btn.dataset.histFilter || 'all';
        renderHistoryView();
      });
    }

    $('btn-clear-history').addEventListener('click', () => {
      const exCnt = getHistory().length;
      const esCnt = getSavedEssaysList().length;
      if (!exCnt && !esCnt) {
        showToast('Chưa có lịch sử bài thi hoặc bài Tự luận nào để xóa.');
        return;
      }
      showModal(
        'Xóa toàn bộ lịch sử thi & bài viết?',
        `<p>Thao tác này sẽ xóa <strong>${exCnt} lượt thi</strong> và <strong>${esCnt} bài Tự luận đã lưu</strong> trên thiết bị này <strong>và đồng bộ xóa với Google Drive</strong>.</p>`,
        [
          { label: 'Hủy', className: 'btn btn-outline' },
          {
            label: 'Xóa tất cả',
            className: 'btn btn-danger',
            onClick: () => {
              clearAllHistoryAndEssays();
              renderHistoryView();
              renderExamDirectory();
              emitCA4Event('ca4:data-synced', { viewName: state.currentView });
              emitCA4Event('ca4:study-updated', { source: 'history-clear', immediate: true });
              showToast('Đã xóa toàn bộ lịch sử bài thi & bài Tự luận.');
            }
          }
        ]
      );
    });

    window.addEventListener('beforeunload', (e) => {
      if ((state.currentView === 'exam-essay' || state.currentView === 'exam-mcq') && state.activeExam) {
        flushDraftSave();
        e.preventDefault();
        e.returnValue = '';
      }
    });

    // Instant timer resync when iPhone Safari wakes up from background / app switcher
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && phaseEndTimeMs && state.timerInterval) {
        syncTimerNow();
      }
    });
    window.addEventListener('pageshow', () => {
      if (phaseEndTimeMs && state.timerInterval) {
        syncTimerNow();
      }
    });

    $('modal-close-x').addEventListener('click', hideModal);
    $('modal-backdrop').addEventListener('click', (e) => {
      if (e.target === $('modal-backdrop')) hideModal();
    });

    document.addEventListener('keydown', (e) => {
      const modalOpen = !$('modal-backdrop').classList.contains('hidden');
      if (e.key === 'Escape' && modalOpen) {
        hideModal();
        return;
      }
      if (modalOpen) return;

      const tag = (document.activeElement && document.activeElement.tagName) || '';
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (isTyping) return;

      if (state.currentView === 'exam-mcq' && state.activeExam) {
        if (e.key === 'ArrowLeft') {
          $('btn-prev-q').click();
        } else if (e.key === 'ArrowRight') {
          $('btn-next-q').click();
        } else if (String(e.key).toLowerCase() === 'f') {
          $('btn-flag-q').click();
        } else if (e.key === 'Backspace' || e.key === 'Delete') {
          const clearBtn = $('btn-clear-q');
          if (clearBtn) clearBtn.click();
        } else {
          const curQ = state.activeExam.questions[state.currentQuestionIndex];
          if (curQ && curQ.type !== 'short') {
            const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
            const oi = keyMap[String(e.key).toLowerCase()];
            if (typeof oi === 'number' && curQ.options && oi < curQ.options.length) {
              cancelPendingAutoAdvance();
              const optEl = document.querySelector(`#mcq-question-stage .option-item[data-opt-idx="${oi}"]`);
              if (optEl) {
                optEl.click();
              } else {
                state.answers[curQ.id] = oi;
                triggerHaptic(8);
                emitCA4Event('ca4:answer-selected', { source: 'exam-mcq-key', questionId: curQ.id });
                if (state.eliminated[curQ.id]) {
                  state.eliminated[curQ.id] = state.eliminated[curQ.id].filter((x) => x !== oi);
                }
                scheduleSaveDraft();
                renderMcqPhase();
              }
            }
          }
        }
      } else if (state.currentView === 'topic-practice' && state.topicQuiz) {
        if (e.key === 'ArrowLeft' && $('btn-topic-prev') && !$('btn-topic-prev').disabled) {
          $('btn-topic-prev').click();
        } else if ((e.key === 'ArrowRight' || (state.topicQuiz.passedCurrent && (e.key === 'Enter' || e.key === ' '))) && $('btn-topic-next') && !$('btn-topic-next').disabled) {
          e.preventDefault();
          $('btn-topic-next').click();
        } else if (!state.topicQuiz.passedCurrent) {
          const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
          const oi = keyMap[String(e.key).toLowerCase()];
          if (typeof oi === 'number') {
            const optEl = document.querySelector(`[data-topic-opt="${oi}"]`);
            if (optEl) optEl.click();
          }
        }
      }
    });
  }

  function invalidateCaches() {
    historyCache = null;
    savedEssaysCache = null;
    deletedExamsCache = null;
    deletedEssaysCache = null;
    topicProgressCache = null;
    activeDraftCache = undefined;
    unseenSetsCache = null;
    unseenSetsCacheKey = '';
    lastWordCounterText = null;
  }

  function init() {
    window.CA4_BRIDGE = {
      state: state,
      invalidateCaches: invalidateCaches,
      getHistory: getHistory,
      persistHistory: persistHistory,
      saveHistoryItem: saveHistoryItem,
      deleteHistoryRecord: deleteHistoryRecord,
      deleteSavedEssayRecord: deleteSavedEssayRecord,
      clearAllHistoryAndEssays: clearAllHistoryAndEssays,
      getDeletedExamsMap: getDeletedExamsMap,
      persistDeletedExamsMap: persistDeletedExamsMap,
      getDeletedEssaysMap: getDeletedEssaysMap,
      persistDeletedEssaysMap: persistDeletedEssaysMap,
      getHistoryClearedAt: getHistoryClearedAt,
      setHistoryClearedAt: setHistoryClearedAt,
      getExamRecordKey: getExamRecordKey,
      getSavedEssaysMap: getSavedEssaysMap,
      getSavedEssaysList: getSavedEssaysList,
      getTopicProgressMap: getTopicProgressMap,
      saveTopicProgress: saveTopicProgress,
      resetTopicProgress: resetTopicProgress,
      getActiveDraft: getActiveDraft,
      saveDraft: saveDraft,
      clearDraft: clearDraft,
      resumeDraftExam: resumeDraftExam,
      loadCandidateProfile: loadCandidateProfile,
      saveCandidateProfile: saveCandidateProfile,
      syncTopbarCandidate: syncTopbarCandidate,
      updateHistoryCountBadge: updateHistoryCountBadge,
      isShortAnswerCorrect: isShortAnswerCorrect,
      countVietnameseWords: countVietnameseWords,
      countParagraphs: countParagraphs,
      stripVietnameseAccents: stripVietnameseAccents,
      normalizeShortAnswer: normalizeShortAnswer,
      escapeHtml: escapeHtml,
      formatTimer: formatTimer,
      copyTextSafe: copyTextSafe,
      showToast: showToast,
      showModal: showModal,
      hideModal: hideModal,
      switchView: switchView,
      openExamCheckin: openExamCheckin,
      startExam: startExam,
      startStandaloneEssayPractice: startStandaloneEssayPractice,
      renderEssayPhase: renderEssayPhase,
      updateWordCounterUI: updateWordCounterUI,
      scheduleSaveDraft: scheduleSaveDraft,
      renderMcqPhase: renderMcqPhase,
      evaluateExamMcq: evaluateExamMcq,
      resolveExamFromHistoryRecord: resolveExamFromHistoryRecord,
      getRecentUnseenSets: getRecentUnseenSets,
      renderExamDirectory: renderExamDirectory,
      renderEssayBankView: renderEssayBankView,
      renderTopicCards: renderTopicCards,
      renderHistoryView: renderHistoryView,
      extractMemoryAnchors: extractMemoryAnchors,
      buildRecallHint: buildRecallHint,
      applyExamFontSize: applyExamFontSize,
      emitCA4Event: emitCA4Event
    };
    loadCandidateProfile();
    updateHistoryCountBadge();
    renderExamDirectory();
    initAdmissionCalculator();
    bindEvents();
    emitCA4Event('ca4:ready', {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
