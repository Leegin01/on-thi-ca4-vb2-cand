(function () {
  'use strict';

  const STORAGE_THEME_KEY = 'ca4_theme_v1';
  const STORAGE_SOUND_KEY = 'ca4_sound_enabled_v1';
  const STORAGE_DAILY_KEY = 'ca4_daily_activity_v1';
  const STORAGE_GOALS_KEY = 'ca4_study_goals_v1';
  const STORAGE_RESOLVED_MISTAKES_KEY = 'ca4_resolved_mistakes_v1';
  const STORAGE_FLASHCARD_KEY = 'ca4_flashcard_progress_v1';
  const STORAGE_STARRED_KEY = 'ca4_custom_flashcards_v1';
  const STORAGE_SNAPSHOTS_KEY = 'ca4_essay_snapshots_v1';
  const STORAGE_TTS_RATE_KEY = 'ca4_tts_rate_v1';
  const PROD_TTS_ORIGIN = 'https://on-thi-ca4-vb2-cand.vercel.app';

  const CORE_CAND_KEYWORDS = [
    'hiến pháp',
    'pháp luật',
    'nhà nước',
    'kỷ cương',
    'nhân dân',
    'công an nhân dân',
    'trách nhiệm',
    'đạo đức',
    'thực tiễn',
    'giải pháp',
    'bản lĩnh',
    'liêm chính',
    'tổ quốc',
    'công dân'
  ];

  const VI_STOPWORDS = new Set([
    'cua', 'va', 'la', 'trong', 'cho', 'nhung', 'cac', 'mot', 'nguoi', 'co', 'khong',
    'duoc', 'khi', 'den', 'voi', 'tu', 'nay', 'do', 'nhu', 've', 'theo', 'ma', 'da',
    'se', 'dang', 'phai', 'can', 'de', 'tai', 'tren', 'duoi', 'hay', 'hoac', 'vi',
    'thi', 'cung', 'rat', 'nhieu', 'moi', 'tung', 'nay', 'ay', 'vay', 'nen', 'neu',
    'bang', 'qua', 'ra', 'vao', 'len', 'xuong', 'lam', 'su', 'tinh', 'viec', 'ban'
  ]);

  const upState = {
    hubTab: 'mistakes',
    soundEnabled: true,
    chimePlayed300: false,
    chimePlayed60: false,
    lastTimerSec: null,
    // Mistake Bank state
    mistakeShowResolved: false,
    mistakeTopicFilter: 'all',
    mistakeQuery: '',
    mistakeSort: 'count',
    mistakeLimit: typeof window !== 'undefined' && window.innerWidth <= 720 ? 20 : 40,
    mistakeDrill: null, // { items, idx, wrongAttempts, shortAttempts, passedCurrent, revealedAnswer, userVal }
    // Flashcard state
    fcDeck: 'bca2026_1000',
    fcFilter: 'all',
    fcSubFilter: 'all',
    fcSessionQueue: null,
    fcIdx: 0,
    fcFlipped: false,
    fcShowOptions: false,
    fcShowHint: false,
    fcAutoPlay: false,
    // Fast-memory cheat sheet state
    csCat: 'all',
    csQuery: '',
    csBlind: false,
    csRevealed: {},
    // Search state
    searchQuery: '',
    searchTopic: 'all',
    searchType: 'all',
    searchLevel: 'all',
    searchOnly2025: false,
    searchPage: 1,
    // Quick Exam modal state
    quickMode: 'mcq60'
  };

  let allQuestionsCache = null;
  let questionByKeyCache = null;
  let questionByPromptCache = null;
  let searchIndexCache = null;
  let bca1000DeckCache = null;
  let mistakeStatsCache = null;

  function B() {
    return window.CA4_BRIDGE;
  }

  function $(id) {
    return document.getElementById(id);
  }

  function getTodayKey() {
    const d = new Date();
    return (
      d.getFullYear() +
      '-' +
      String(d.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getDate()).padStart(2, '0')
    );
  }

  const storageMemCache = new Map();

  function readJsonStorage(key, fallback) {
    if (storageMemCache.has(key)) return storageMemCache.get(key);
    try {
      const raw = localStorage.getItem(key);
      const val = raw ? JSON.parse(raw) : fallback;
      storageMemCache.set(key, val);
      return val;
    } catch (e) {
      return fallback;
    }
  }

  function writeJsonStorage(key, val) {
    storageMemCache.set(key, val);
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {
      // Ignore quota errors
    }
  }

  function invalidateUpgradeStorageCache() {
    storageMemCache.clear();
    mistakeStatsCache = null;
  }

  function fnv1aHash(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
  }

  function makeQuestionKey(q) {
    const promptNorm = B().stripVietnameseAccents(String((q && q.prompt) || '').toLowerCase())
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const tail = q && q.type === 'short'
      ? B().stripVietnameseAccents(String(q.displayAnswer || '').toLowerCase()).trim()
      : (Array.isArray(q && q.options) ? q.options.map((o) => B().stripVietnameseAccents(String(o || '').toLowerCase()).trim()).sort().join('|') : '');
    const passNorm = q && q.passage ? B().stripVietnameseAccents(String(q.passage).toLowerCase()).slice(0, 80) : '';
    const full = promptNorm + '||' + tail + '||' + passNorm;
    return promptNorm.slice(0, 60) + '#' + fnv1aHash(full);
  }

  // ==================== THEME & AUDIO & SHORTCUTS ====================
  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    const tc = document.getElementById('ca4-theme-color');
    if (tc) tc.setAttribute('content', isDark ? '#070d18' : '#0c2340');
    writeJsonStorage(STORAGE_THEME_KEY, isDark ? 'dark' : 'light');
    const mainBtn = $('btn-theme-toggle');
    if (mainBtn) mainBtn.textContent = isDark ? '☀️ Sáng' : '🌙 Tối';
    const examBtn = $('btn-exam-theme-toggle');
    if (examBtn) examBtn.textContent = isDark ? '☀️' : '🌙';
  }

  function toggleTheme() {
    const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const next = cur === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    B().emitCA4Event && B().emitCA4Event('ca4:study-updated', { source: 'theme' });
  }

  function applySoundPref(enabled) {
    upState.soundEnabled = Boolean(enabled);
    writeJsonStorage(STORAGE_SOUND_KEY, upState.soundEnabled);
    const btn = $('btn-sound-toggle');
    if (btn) {
      btn.textContent = upState.soundEnabled ? '🔔' : '🔕';
      btn.title = upState.soundEnabled ? 'Âm báo cuối giờ: Đang bật' : 'Âm báo cuối giờ: Đang tắt';
    }
  }

  function playAlertTone(isUrgent) {
    if (!upState.soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = isUrgent ? [880, 660, 880] : [587.33, 783.99];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const start = ctx.currentTime + i * 0.16;
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.15);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.16);
      });
    } catch (e) {
      // Ignore Web Audio restrictions
    }
  }

  function openShortcutHelpModal() {
    const html = `
      <div style="display:grid;gap:10px;font-size:13.8px;">
        <div class="essay-solution-section" style="margin:0;">
          <h4>Trong phòng thi Trắc nghiệm &amp; Luyện chuyên đề</h4>
          <ul style="margin:6px 0 0;padding-left:18px;display:grid;gap:4px;">
            <li><code>A</code> / <code>B</code> / <code>C</code> / <code>D</code> hoặc <code>1</code> / <code>2</code> / <code>3</code> / <code>4</code>: Chọn nhanh đáp án</li>
            <li><code>←</code> / <code>→</code>: Chuyển câu trước / câu tiếp theo</li>
            <li><code>F</code>: Đánh dấu / bỏ đánh dấu xem lại câu hiện tại</li>
            <li><code>S</code>: Lưu / bỏ lưu câu hỏi vào bộ Flashcard cá nhân</li>
            <li><code>R</code>: Đọc câu hỏi bằng giọng AI Tự nhiên</li>
            <li><code>Backspace</code> / <code>Delete</code>: Xóa lựa chọn câu hiện tại</li>
            <li><code>Ctrl+K</code> / <code>Cmd+K</code>: Mở bảng Đi nhanh Spotlight toàn hệ thống</li>
            <li><code>/</code>: Nhảy nhanh vào ô tìm kiếm mã đề / bài viết</li>
            <li><code>Esc</code>: Đóng hộp thoại / bảng câu hỏi hiện tại</li>
            <li><code>?</code>: Mở bảng hướng dẫn phím tắt này</li>
          </ul>
        </div>
        <div class="essay-solution-section" style="margin:0;">
          <h4>Trong Flashcard &amp; Mẹo nhớ thần tốc</h4>
          <ul style="margin:6px 0 0;padding-left:18px;display:grid;gap:4px;">
            <li><code>Space</code> hoặc bấm vào thẻ: Lật mặt trước / mặt sau (Flashcard)</li>
            <li><code>Enter</code> / <code>Space</code>: Lật mở đáp án đang che trong Mẹo nhớ thần tốc</li>
            <li><code>1</code> / <code>2</code> / <code>3</code>: Đánh giá Chưa nhớ / Cần ôn / Đã thuộc</li>
            <li><code>←</code> / <code>→</code>: Chuyển thẻ trước / thẻ sau</li>
          </ul>
        </div>
      </div>
    `;
    B().showModal('Phím tắt hỗ trợ thao tác nhanh', html, [{ label: 'Đã hiểu', className: 'btn btn-primary' }]);
  }

  // ==================== DAILY STREAK & STUDY GOALS ====================
  const DAY_CODE_ORDER = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
  const DAY_LABELS_VI = { MO: 'T2', TU: 'T3', WE: 'T4', TH: 'T5', FR: 'T6', SA: 'T7', SU: 'CN' };
  const JS_DAY_TO_CODE = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

  function getDefaultStudyReminder() {
    return {
      title: 'Ôn thi VB2 CAND (CA4) — Tự luận & Trắc nghiệm',
      startDate: '',
      startTime: '20:00',
      durationMin: 60,
      repeat: 'daily', // 'daily' | 'weekdays' | 'weekends' | 'custom' | 'once'
      days: ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'],
      alarmMin: 15,
      note: ''
    };
  }

  function getGoals() {
    const g = readJsonStorage(STORAGE_GOALS_KEY, null);
    const defRem = getDefaultStudyReminder();
    const rawRem = g && g.studyReminder && typeof g.studyReminder === 'object' ? g.studyReminder : null;
    const studyReminder = rawRem
      ? {
          title: typeof rawRem.title === 'string' && rawRem.title.trim() ? rawRem.title.trim() : defRem.title,
          startDate: typeof rawRem.startDate === 'string' ? rawRem.startDate : '',
          startTime: /^\d{2}:\d{2}$/.test(String(rawRem.startTime || '')) ? rawRem.startTime : defRem.startTime,
          durationMin: Math.max(15, Math.min(240, parseInt(rawRem.durationMin, 10) || defRem.durationMin)),
          repeat: ['daily', 'weekdays', 'weekends', 'custom', 'once'].includes(rawRem.repeat) ? rawRem.repeat : defRem.repeat,
          days: Array.isArray(rawRem.days) && rawRem.days.length
            ? rawRem.days.filter((d) => DAY_CODE_ORDER.includes(d))
            : defRem.days.slice(),
          alarmMin: Math.max(0, Math.min(180, parseInt(rawRem.alarmMin, 10) >= 0 ? parseInt(rawRem.alarmMin, 10) : defRem.alarmMin)),
          note: typeof rawRem.note === 'string' ? rawRem.note : ''
        }
      : defRem;
    return {
      dailyMcq: (g && Number(g.dailyMcq)) || 30,
      dailyEssayOrFc: (g && Number(g.dailyEssayOrFc)) || 10,
      examDate: (g && typeof g.examDate === 'string') ? g.examDate : '',
      studyReminder: studyReminder
    };
  }

  function saveGoalsRaw(nextObj) {
    const payload = Object.assign({}, nextObj, { updatedAt: Date.now() });
    writeJsonStorage(STORAGE_GOALS_KEY, payload);
    B().emitCA4Event && B().emitCA4Event('ca4:study-updated', { source: 'goals' });
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatDateYMD(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function resolveEffectiveDays(rem) {
    if (rem.repeat === 'daily') return DAY_CODE_ORDER.slice();
    if (rem.repeat === 'weekdays') return ['MO', 'TU', 'WE', 'TH', 'FR'];
    if (rem.repeat === 'weekends') return ['SA', 'SU'];
    if (rem.repeat === 'custom') return rem.days && rem.days.length ? rem.days.slice() : ['MO', 'WE', 'FR'];
    return [];
  }

  function computeNextStudyDate(rem) {
    const now = new Date();
    const parts = String(rem.startTime || '20:00').split(':').map((x) => parseInt(x, 10));
    const hh = Number.isFinite(parts[0]) ? parts[0] : 20;
    const mm = Number.isFinite(parts[1]) ? parts[1] : 0;

    if (rem.startDate && /^\d{4}-\d{2}-\d{2}$/.test(rem.startDate)) {
      const [y, m, day] = rem.startDate.split('-').map((x) => parseInt(x, 10));
      const candidate = new Date(y, m - 1, day, hh, mm, 0, 0);
      if (!isNaN(candidate.getTime())) return candidate;
    }

    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
    if (base.getTime() <= now.getTime() + 5 * 60 * 1000) {
      base.setDate(base.getDate() + 1);
    }
    const effDays = resolveEffectiveDays(rem);
    if (rem.repeat !== 'once' && effDays.length > 0 && effDays.length < 7) {
      for (let i = 0; i < 8; i++) {
        if (effDays.includes(JS_DAY_TO_CODE[base.getDay()])) break;
        base.setDate(base.getDate() + 1);
      }
    }
    return base;
  }

  function buildRecurrenceRule(rem) {
    if (rem.repeat === 'once') return '';
    if (rem.repeat === 'daily') return 'FREQ=DAILY';
    const effDays = resolveEffectiveDays(rem);
    if (!effDays.length) return '';
    if (effDays.length === 7) return 'FREQ=DAILY';
    const ordered = DAY_CODE_ORDER.filter((d) => effDays.includes(d));
    return `FREQ=WEEKLY;BYDAY=${ordered.join(',')}`;
  }

  function formatGCalLocal(d) {
    return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}T${pad2(d.getHours())}${pad2(d.getMinutes())}00`;
  }

  function formatIcsUtc(d) {
    return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`;
  }

  function escapeIcsText(s) {
    return String(s || '')
      .replace(/\\/g, '\\\\')
      .replace(/\r?\n/g, '\\n')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,');
  }

  function getReminderAppUrl() {
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      return location.origin + location.pathname;
    }
    return PROD_TTS_ORIGIN + '/';
  }

  function buildStudyReminderDescription(rem) {
    const goals = getGoals();
    const unresolved = getMistakeStats().unresolvedCount;
    const lines = [
      rem.note && rem.note.trim() ? rem.note.trim() : `Mục tiêu ngày: ${goals.dailyMcq} câu Trắc nghiệm + ${goals.dailyEssayOrFc} điểm Flashcard/Tự luận.`,
      unresolved > 0 ? `• Hiện còn ${unresolved} câu hay sai cần xử lý lại.` : '• Duy trì chuỗi ngày ôn tập liên tục!',
      goals.examDate ? `• Ngày thi mục tiêu: ${goals.examDate.split('-').reverse().join('/')}` : '',
      `• Vào ôn thi ngay: ${getReminderAppUrl()}`
    ].filter(Boolean);
    return lines.join('\n');
  }

  function describeRecurrenceVi(rem) {
    if (rem.repeat === 'once') return 'Chỉ 1 lần';
    if (rem.repeat === 'daily') return 'Lặp lại hằng ngày';
    if (rem.repeat === 'weekdays') return 'Lặp lại Thứ 2 – Thứ 6';
    if (rem.repeat === 'weekends') return 'Lặp lại cuối tuần (T7, CN)';
    const ordered = DAY_CODE_ORDER.filter((d) => (rem.days || []).includes(d));
    if (!ordered.length) return 'Chỉ 1 lần';
    if (ordered.length === 7) return 'Lặp lại hằng ngày';
    return 'Lặp lại ' + ordered.map((d) => DAY_LABELS_VI[d]).join(', ');
  }

  function buildGoogleCalendarUrl(rem) {
    const start = computeNextStudyDate(rem);
    const end = new Date(start.getTime() + rem.durationMin * 60 * 1000);
    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: rem.title || getDefaultStudyReminder().title,
      dates: `${formatGCalLocal(start)}/${formatGCalLocal(end)}`,
      ctz: 'Asia/Ho_Chi_Minh',
      details: buildStudyReminderDescription(rem),
      location: getReminderAppUrl()
    });
    const rrule = buildRecurrenceRule(rem);
    if (rrule) params.set('recur', `RRULE:${rrule}`);
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  function buildExamDateGoogleCalendarUrl(examDateStr) {
    if (!examDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(examDateStr)) return '';
    const [y, m, day] = examDateStr.split('-').map((x) => parseInt(x, 10));
    const d1 = new Date(y, m - 1, day);
    const d2 = new Date(y, m - 1, day + 1);
    const fmtDay = (d) => `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
    const goals = getGoals();
    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: 'Ngày thi VB2 CAND — Tổ hợp CA4',
      dates: `${fmtDay(d1)}/${fmtDay(d2)}`,
      ctz: 'Asia/Ho_Chi_Minh',
      details: `Kỳ thi tuyển sinh Đại học chính quy tuyển mới (Văn bằng 2 CAND) — Tổ hợp CA4.\n• Mục tiêu: ${goals.dailyMcq} câu TN/ngày\n• Mở hệ thống ôn thi: ${getReminderAppUrl()}`,
      location: 'Điểm thi theo Giấy báo dự thi'
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  function downloadStudyReminderIcs(rem) {
    const start = computeNextStudyDate(rem);
    const end = new Date(start.getTime() + rem.durationMin * 60 * 1000);
    const rrule = buildRecurrenceRule(rem);
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//On Thi VB2 CA4//Study Reminder//VI',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:ca4-study-${Date.now()}@on-thi-ca4`,
      `DTSTAMP:${formatIcsUtc(new Date())}`,
      `DTSTART:${formatIcsUtc(start)}`,
      `DTEND:${formatIcsUtc(end)}`,
      `SUMMARY:${escapeIcsText(rem.title || getDefaultStudyReminder().title)}`,
      `DESCRIPTION:${escapeIcsText(buildStudyReminderDescription(rem))}`,
      `LOCATION:${escapeIcsText(getReminderAppUrl())}`,
      `URL:${getReminderAppUrl()}`
    ];
    if (rrule) lines.push(`RRULE:${rrule}`);
    if (rem.alarmMin > 0) {
      lines.push(
        'BEGIN:VALARM',
        `TRIGGER:-PT${rem.alarmMin}M`,
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeIcsText('Sắp đến giờ ôn thi VB2 CAND (CA4)!')}`,
        'END:VALARM'
      );
    }
    lines.push('END:VEVENT', 'END:VCALENDAR');
    const blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nhac-hoc-vb2-ca4-${rem.startTime.replace(':', 'h')}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    B().showToast('Đã tải file lịch .ics (hỗ trợ Google Calendar, Apple Calendar & Outlook).');
  }

  function openCalendarReminderModal() {
    const goals = getGoals();
    const rem = Object.assign({}, goals.studyReminder);
    const nextSuggested = computeNextStudyDate(Object.assign({}, rem, { startDate: '' }));
    if (!rem.startDate) rem.startDate = formatDateYMD(nextSuggested);
    const esc = B().escapeHtml;
    const examDateUrl = buildExamDateGoogleCalendarUrl(goals.examDate);
    const examDateLabel = goals.examDate ? goals.examDate.split('-').reverse().join('/') : '';

    const html = `
      <div class="gcal-modal-wrap">
        <div class="gcal-preset-row">
          <button type="button" class="gcal-preset-chip" data-gcal-preset="evening">🌙 Tối 20:00 (60p)</button>
          <button type="button" class="gcal-preset-chip" data-gcal-preset="morning">🌅 Sáng 05:30 (60p)</button>
          <button type="button" class="gcal-preset-chip" data-gcal-preset="weekend">📝 Cuối tuần 08:00 (150p)</button>
        </div>

        <div class="form-field">
          <label for="gcal-title">Tiêu đề sự kiện nhắc học</label>
          <input type="text" id="gcal-title" value="${esc(rem.title)}" maxlength="120" placeholder="Ví dụ: Ôn thi VB2 CAND (CA4)" />
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="gcal-date">Ngày bắt đầu</label>
            <input type="date" id="gcal-date" value="${esc(rem.startDate)}" />
          </div>
          <div class="form-field">
            <label for="gcal-time">Giờ học (GMT+7)</label>
            <input type="time" id="gcal-time" value="${esc(rem.startTime)}" />
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="gcal-duration">Thời lượng mỗi buổi</label>
            <select id="gcal-duration">
              ${[30, 45, 60, 90, 120, 150]
                .map((m) => `<option value="${m}" ${rem.durationMin === m ? 'selected' : ''}>${m} phút${m === 150 ? ' (thi thử đủ đề)' : m === 90 ? ' (trắc nghiệm)' : m === 60 ? ' (khuyên dùng)' : ''}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-field">
            <label for="gcal-alarm">Báo trước (trong file .ics)</label>
            <select id="gcal-alarm">
              ${[0, 5, 10, 15, 30, 60]
                .map((m) => `<option value="${m}" ${rem.alarmMin === m ? 'selected' : ''}>${m === 0 ? 'Không báo trước' : `Trước ${m} phút`}</option>`)
                .join('')}
            </select>
          </div>
        </div>

        <div class="form-field">
          <label for="gcal-repeat">Tần suất lặp lại</label>
          <select id="gcal-repeat">
            <option value="daily" ${rem.repeat === 'daily' ? 'selected' : ''}>Hằng ngày</option>
            <option value="weekdays" ${rem.repeat === 'weekdays' ? 'selected' : ''}>Thứ 2 – Thứ 6</option>
            <option value="weekends" ${rem.repeat === 'weekends' ? 'selected' : ''}>Cuối tuần (Thứ 7 &amp; CN)</option>
            <option value="custom" ${rem.repeat === 'custom' ? 'selected' : ''}>Tùy chọn các ngày trong tuần</option>
            <option value="once" ${rem.repeat === 'once' ? 'selected' : ''}>Chỉ nhắc 1 lần</option>
          </select>
        </div>

        <div id="gcal-days-wrap" class="form-field ${rem.repeat === 'custom' ? '' : 'hidden'}">
          <label>Chọn các ngày học trong tuần</label>
          <div class="gcal-day-pills">
            ${DAY_CODE_ORDER.map(
              (code) => `<button type="button" class="gcal-day-pill ${(rem.days || []).includes(code) ? 'is-active' : ''}" data-gcal-day="${code}">${DAY_LABELS_VI[code]}</button>`
            ).join('')}
          </div>
        </div>

        <div class="form-field">
          <label for="gcal-note">Nội dung ưu tiên ôn tập (tùy chọn)</label>
          <textarea id="gcal-note" rows="2" placeholder="VD: 30 câu Trắc nghiệm + 10 thẻ Flashcard + luyện 1 đoạn mở bài Tự luận...">${esc(rem.note || '')}</textarea>
        </div>

        <div id="gcal-preview-box" class="gcal-preview-box"></div>

        ${
          examDateUrl
            ? `<div class="gcal-examdate-row">
                <span>Ngày thi mục tiêu đã lưu: <strong>${esc(examDateLabel)}</strong></span>
                <a href="${esc(examDateUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">+ Thêm ngày thi vào Lịch Google</a>
              </div>`
            : `<div class="gcal-examdate-row is-muted">
                <span>Chưa đặt ngày thi mục tiêu. Bạn có thể đặt tại nút <strong>Mục tiêu</strong> để thêm đếm ngược &amp; nhắc ngày thi.</span>
              </div>`
        }
      </div>
    `;

    B().showModal(
      'Nhắc nhở lịch học vào Google Calendar',
      html,
      [
        {
          label: 'Lưu lịch',
          className: 'btn btn-outline',
          keepOpen: true,
          onClick: () => {
            const cur = readFormReminder();
            const g = getGoals();
            saveGoalsRaw({ dailyMcq: g.dailyMcq, dailyEssayOrFc: g.dailyEssayOrFc, examDate: g.examDate, studyReminder: cur });
            renderDailyGoalStrip();
            B().showToast('Đã lưu cài đặt nhắc lịch học & đồng bộ đám mây.');
          }
        },
        {
          label: 'Tải file .ics',
          className: 'btn btn-secondary',
          keepOpen: true,
          onClick: () => {
            const cur = readFormReminder();
            const g = getGoals();
            saveGoalsRaw({ dailyMcq: g.dailyMcq, dailyEssayOrFc: g.dailyEssayOrFc, examDate: g.examDate, studyReminder: cur });
            renderDailyGoalStrip();
            downloadStudyReminderIcs(cur);
          }
        },
        {
          label: 'Mở Google Calendar',
          className: 'btn btn-primary btn-gcal',
          keepOpen: true,
          onClick: () => {
            const cur = readFormReminder();
            const g = getGoals();
            saveGoalsRaw({ dailyMcq: g.dailyMcq, dailyEssayOrFc: g.dailyEssayOrFc, examDate: g.examDate, studyReminder: cur });
            renderDailyGoalStrip();
            const url = buildGoogleCalendarUrl(cur);
            window.open(url, '_blank', 'noopener,noreferrer');
            B().showToast('Đã mở Google Calendar — bấm "Lưu" trong Lịch Google để bật thông báo!');
          }
        }
      ],
      true
    );

    const readFormReminder = () => {
      const repeatVal = ($('gcal-repeat') && $('gcal-repeat').value) || 'daily';
      const activeDays = Array.from(document.querySelectorAll('#modal-body .gcal-day-pill.is-active')).map(
        (b) => b.dataset.gcalDay
      );
      return {
        title: (($('gcal-title') && $('gcal-title').value) || '').trim() || getDefaultStudyReminder().title,
        startDate: ($('gcal-date') && $('gcal-date').value) || '',
        startTime: ($('gcal-time') && $('gcal-time').value) || '20:00',
        durationMin: Math.max(15, Math.min(240, parseInt(($('gcal-duration') && $('gcal-duration').value) || '60', 10) || 60)),
        alarmMin: Math.max(0, Math.min(180, parseInt(($('gcal-alarm') && $('gcal-alarm').value) || '15', 10))),
        repeat: repeatVal,
        days: repeatVal === 'custom'
          ? (activeDays.length ? activeDays : ['MO', 'WE', 'FR'])
          : resolveEffectiveDays({ repeat: repeatVal, days: activeDays }),
        note: (($('gcal-note') && $('gcal-note').value) || '').trim()
      };
    };

    const updatePreview = () => {
      const cur = readFormReminder();
      const wrap = $('gcal-days-wrap');
      if (wrap) wrap.classList.toggle('hidden', cur.repeat !== 'custom');
      const box = $('gcal-preview-box');
      if (!box) return;
      const start = computeNextStudyDate(cur);
      const end = new Date(start.getTime() + cur.durationMin * 60 * 1000);
      const weekdayNames = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
      const dateStr = `${weekdayNames[start.getDay()]}, ${pad2(start.getDate())}/${pad2(start.getMonth() + 1)}/${start.getFullYear()}`;
      const timeRange = `${pad2(start.getHours())}:${pad2(start.getMinutes())} – ${pad2(end.getHours())}:${pad2(end.getMinutes())}`;
      const alarmText = cur.alarmMin > 0 ? `Báo trước ${cur.alarmMin} phút` : 'Không báo trước';
      box.innerHTML = `
        <div class="gcal-preview-title">⏰ Xem trước lịch nhắc</div>
        <div class="gcal-preview-main">${esc(dateStr)} • <strong>${esc(timeRange)}</strong></div>
        <div class="gcal-preview-meta">${esc(describeRecurrenceVi(cur))} • ${esc(alarmText)} (múi giờ Việt Nam GMT+7)</div>
      `;
    };

    const mb = $('modal-body');
    if (mb) {
      mb.querySelectorAll('input, select, textarea').forEach((el) => {
        el.addEventListener('input', updatePreview);
        el.addEventListener('change', updatePreview);
      });
      mb.querySelectorAll('.gcal-day-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
          btn.classList.toggle('is-active');
          updatePreview();
        });
      });
      mb.querySelectorAll('[data-gcal-preset]').forEach((chip) => {
        chip.addEventListener('click', () => {
          const p = chip.dataset.gcalPreset;
          if (p === 'evening') {
            $('gcal-time').value = '20:00';
            $('gcal-duration').value = '60';
            $('gcal-repeat').value = 'daily';
            $('gcal-title').value = 'Ôn thi VB2 CAND (CA4) — Buổi tối';
            $('gcal-note').value = 'Làm 30 câu Trắc nghiệm + ôn câu sai + 10 thẻ Flashcard.';
          } else if (p === 'morning') {
            $('gcal-time').value = '05:30';
            $('gcal-duration').value = '60';
            $('gcal-repeat').value = 'daily';
            $('gcal-title').value = 'Ôn thi VB2 CAND (CA4) — Buổi sáng';
            $('gcal-note').value = 'Luyện viết Tự luận 30–40 phút + đọc nhẩm Flashcard pháp luật.';
          } else if (p === 'weekend') {
            $('gcal-time').value = '08:00';
            $('gcal-duration').value = '150';
            $('gcal-repeat').value = 'weekends';
            $('gcal-title').value = 'Thi thử 1 đề đầy đủ VB2 CAND (CA4)';
            $('gcal-note').value = 'Thi chuẩn 150 phút (60p Tự luận + 90p Trắc nghiệm), chấm điểm và ghi chú lỗi sai.';
          }
          const refreshed = computeNextStudyDate(Object.assign({}, readFormReminder(), { startDate: '' }));
          $('gcal-date').value = formatDateYMD(refreshed);
          const eff = resolveEffectiveDays({ repeat: $('gcal-repeat').value, days: [] });
          mb.querySelectorAll('.gcal-day-pill').forEach((dBtn) => {
            dBtn.classList.toggle('is-active', eff.includes(dBtn.dataset.gcalDay));
          });
          updatePreview();
        });
      });
    }
    updatePreview();
  }

  function getExamCountdownDays(examDateStr) {
    if (!examDateStr) return null;
    const parts = String(examDateStr).split('-').map((n) => parseInt(n, 10));
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    const target = new Date(parts[0], parts[1] - 1, parts[2]);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
  }

  function getDailyMap() {
    return readJsonStorage(STORAGE_DAILY_KEY, {});
  }

  function recordDailyActivity(field, delta) {
    const map = getDailyMap();
    const today = getTodayKey();
    if (!map[today]) map[today] = { mcq: 0, essay: 0, flashcard: 0, exams: 0 };
    map[today][field] = (Number(map[today][field]) || 0) + (delta || 1);
    // Keep last 90 days
    const keys = Object.keys(map).sort();
    if (keys.length > 90) {
      keys.slice(0, keys.length - 90).forEach((k) => delete map[k]);
    }
    writeJsonStorage(STORAGE_DAILY_KEY, map);
    renderDailyGoalStrip();
  }

  function calculateStreakDays(map) {
    const isActiveDay = (rec) =>
      rec && ((rec.mcq || 0) > 0 || (rec.essay || 0) > 0 || (rec.flashcard || 0) > 0 || (rec.exams || 0) > 0);
    let streak = 0;
    const d = new Date();
    // If today has no activity yet, check starting from yesterday so ongoing streak isn't zeroed at morning
    if (!isActiveDay(map[getTodayKey()])) {
      d.setDate(d.getDate() - 1);
    }
    for (let i = 0; i < 90; i++) {
      const k =
        d.getFullYear() +
        '-' +
        String(d.getMonth() + 1).padStart(2, '0') +
        '-' +
        String(d.getDate()).padStart(2, '0');
      if (isActiveDay(map[k])) {
        streak++;
        d.setDate(d.getDate() - 1);
      } else {
        break;
      }
    }
    return streak;
  }

  function renderDailyGoalStrip() {
    const el = $('daily-goal-strip');
    if (!el) return;
    const map = getDailyMap();
    const today = map[getTodayKey()] || { mcq: 0, essay: 0, flashcard: 0, exams: 0 };
    const goals = getGoals();
    const streak = calculateStreakDays(map);
    const mcqDone = Number(today.mcq) || 0;
    const secondDone = (Number(today.flashcard) || 0) + (Number(today.essay) || 0) * 5;
    const mcqPct = Math.min(100, Math.round((mcqDone / goals.dailyMcq) * 100));
    const secPct = Math.min(100, Math.round((secondDone / goals.dailyEssayOrFc) * 100));
    const mistakeCount = getMistakeStats().unresolvedCount;
    const cdDays = getExamCountdownDays(goals.examDate);
    let countdownHtml = '';
    if (cdDays !== null) {
      if (cdDays > 0) {
        countdownHtml = `<div class="countdown-pill ${cdDays <= 14 ? 'is-soon' : ''}" title="Ngày thi mục tiêu: ${B().escapeHtml(goals.examDate)}"><span>🎯 Còn</span><strong>${cdDays}</strong><span>ngày thi</span></div>`;
      } else if (cdDays === 0) {
        countdownHtml = `<div class="countdown-pill is-soon"><strong>HÔM NAY THI!</strong><span>Chúc bạn đạt điểm cao</span></div>`;
      } else {
        countdownHtml = `<div class="countdown-pill"><span>Đã qua ngày thi</span><strong>${Math.abs(cdDays)}d</strong></div>`;
      }
    }

    el.innerHTML = `
      <div class="daily-streak-box">
        <div class="streak-flame" title="Chuỗi ngày ôn luyện liên tục">🔥</div>
        <div>
          <div style="font-size:12px;color:var(--ui-text-muted);font-weight:600;">Chuỗi ôn tập</div>
          <strong style="font-size:18px;font-family:var(--font-mono);color:var(--ui-text-strong);">${streak} ngày</strong>
        </div>
      </div>
      ${countdownHtml}
      <div class="daily-progress-group">
        <div class="daily-metric-item">
          <div class="daily-metric-head">
            <span>Mục tiêu Trắc nghiệm hôm nay</span>
            <span>${mcqDone}/${goals.dailyMcq} câu</span>
          </div>
          <div class="daily-mini-bar"><div class="daily-mini-fill" style="width:${mcqPct}%"></div></div>
        </div>
        <div class="daily-metric-item">
          <div class="daily-metric-head">
            <span>Flashcard &amp; Tự luận hôm nay</span>
            <span>${secondDone}/${goals.dailyEssayOrFc} điểm</span>
          </div>
          <div class="daily-mini-bar"><div class="daily-mini-fill is-secondary" style="width:${secPct}%;"></div></div>
        </div>
      </div>
      <div class="daily-quick-links">
        <button type="button" class="btn btn-outline btn-sm" data-open-hub="mistakes">Câu sai (${mistakeCount})</button>
        <button type="button" class="btn btn-outline btn-sm" data-open-hub="flashcards">Flashcard</button>
        <button type="button" class="btn btn-outline btn-sm" data-open-hub="cheatsheet">Mẹo nhớ</button>
        <button type="button" class="btn btn-outline btn-sm" data-open-hub="search">Tra cứu</button>
        <button type="button" class="btn btn-outline btn-sm" data-open-hub="analytics">Phân tích</button>
        <button type="button" class="btn btn-outline btn-sm btn-gcal-strip" id="btn-open-calendar-reminder" title="Thêm nhắc nhở giờ học vào Lịch Google">Nhắc học</button>
        <button type="button" class="btn btn-outline btn-sm" id="btn-open-spotlight" title="Đi nhanh toàn hệ thống (Ctrl+K / Cmd+K)">⌘ Đi nhanh<span class="kbd-hint">Ctrl+K</span></button>
        <button type="button" class="btn btn-outline btn-sm" id="btn-edit-daily-goals" title="Chỉnh mục tiêu ngày">⚙</button>
      </div>
    `;
  }

  function openGoalSettingsModal() {
    const g = getGoals();
    const html = `
      <div style="display:grid;gap:12px;">
        <div class="form-field">
          <label for="goal-mcq-input">Số câu Trắc nghiệm mục tiêu mỗi ngày</label>
          <input type="number" id="goal-mcq-input" min="5" max="300" step="5" value="${g.dailyMcq}" />
        </div>
        <div class="form-field">
          <label for="goal-fc-input">Điểm Flashcard / Tự luận mỗi ngày (1 thẻ = 1đ, 1 bài viết = 5đ)</label>
          <input type="number" id="goal-fc-input" min="3" max="100" step="1" value="${g.dailyEssayOrFc}" />
        </div>
        <div class="form-field">
          <label for="goal-exam-date-input">Ngày thi VB2 CAND mục tiêu (để hiện đếm ngược — để trống nếu chưa có lịch)</label>
          <input type="date" id="goal-exam-date-input" value="${B().escapeHtml(g.examDate || '')}" />
        </div>
        <div class="gcal-examdate-row">
          <span>Muốn điện thoại tự nhắc giờ học mỗi ngày?</span>
          <button type="button" class="btn btn-outline btn-sm" id="btn-goal-open-calendar">📅 Đặt lịch Google</button>
        </div>
      </div>
    `;
    B().showModal('Cài đặt mục tiêu ôn tập & Ngày thi', html, [
      { label: 'Hủy', className: 'btn btn-outline' },
      {
        label: 'Lưu mục tiêu',
        className: 'btn btn-primary',
        onClick: () => {
          const mcq = Math.max(5, Math.min(300, parseInt($('goal-mcq-input').value, 10) || 30));
          const fc = Math.max(3, Math.min(100, parseInt($('goal-fc-input').value, 10) || 10));
          const examDate = ($('goal-exam-date-input') && $('goal-exam-date-input').value) || '';
          saveGoalsRaw({ dailyMcq: mcq, dailyEssayOrFc: fc, examDate, studyReminder: g.studyReminder });
          renderDailyGoalStrip();
          B().showToast('Đã cập nhật mục tiêu ôn tập hàng ngày.');
        }
      }
    ]);
    const gcalBtn = $('btn-goal-open-calendar');
    if (gcalBtn) {
      gcalBtn.addEventListener('click', () => {
        openCalendarReminderModal();
      });
    }
  }

  // ==================== QUESTION BANK INDEXING ====================
  function ensureBankIndexes() {
    if (allQuestionsCache) return;
    const bank = window.CA4_MASTER_BANK;
    if (!bank) return;
    const list = [];
    const byKey = new Map();
    const byPrompt = new Map();

    const addItem = (q, extra) => {
      if (!q || !q.prompt) return;
      const item = Object.assign({}, q, extra || {});
      const key = makeQuestionKey(item);
      item._qKey = key;
      list.push(item);
      if (!byKey.has(key)) byKey.set(key, item);
      const pKey = B().stripVietnameseAccents(String(item.prompt || '').toLowerCase())
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .slice(0, 180);
      if (!byPrompt.has(pKey)) byPrompt.set(pKey, item);
    };

    (bank.singlePool || []).forEach((q, i) => addItem(q, { type: 'single', _uid: 'S-' + i }));
    (bank.groupPool || []).forEach((g, gi) => {
      (g.questions || []).forEach((gq, qi) =>
        addItem(gq, {
          type: 'group',
          groupTitle: g.groupTitle,
          passage: g.passage,
          is2025Update: Boolean(gq.is2025Update || g.is2025Update),
          _uid: 'G-' + gi + '-' + qi
        })
      );
    });
    (bank.shortPool || []).forEach((q, i) => addItem(q, { type: 'short', _uid: 'T-' + i }));

    if (window.CA4_OFFICIAL_REF_2026 && Array.isArray(window.CA4_OFFICIAL_REF_2026.questions)) {
      window.CA4_OFFICIAL_REF_2026.questions.forEach((q, i) => addItem(q, { _uid: 'REF-' + i }));
    }

    allQuestionsCache = list;
    questionByKeyCache = byKey;
    questionByPromptCache = byPrompt;
  }

  function getSearchIndex() {
    ensureBankIndexes();
    if (searchIndexCache) return searchIndexCache;
    searchIndexCache = (allQuestionsCache || []).map((q) => {
      const hay = [
        q.prompt || '',
        q.passage || '',
        q.explanation || '',
        q.displayAnswer || '',
        (q.options || []).join(' ')
      ].join(' ');
      return {
        q: q,
        hayNoAccent: B().stripVietnameseAccents(hay.toLowerCase())
      };
    });
    return searchIndexCache;
  }

  // ==================== GLOBAL MISTAKE BANK ====================
  function getResolvedMistakesMap() {
    return readJsonStorage(STORAGE_RESOLVED_MISTAKES_KEY, {});
  }

  function markMistakeResolved(qKey, resolved) {
    const map = getResolvedMistakesMap();
    if (resolved) {
      map[qKey] = Date.now();
    } else {
      delete map[qKey];
    }
    writeJsonStorage(STORAGE_RESOLVED_MISTAKES_KEY, map);
    mistakeStatsCache = null;
    updateMistakeBadges();
    B().emitCA4Event && B().emitCA4Event('ca4:study-updated', { source: 'mistakes' });
  }

  function buildGlobalMistakeBank() {
    const history = B().getHistory();
    const topicMap = B().getTopicProgressMap();
    const hasTopicMistakes = Object.keys(topicMap).some(
      (tid) => topicMap[tid] && Array.isArray(topicMap[tid].mistakePrompts) && topicMap[tid].mistakePrompts.length > 0
    );
    if (!history.length && !hasTopicMistakes) {
      return [];
    }

    ensureBankIndexes();
    const resolvedMap = getResolvedMistakesMap();
    const agg = new Map();

    const recordMiss = (q, sourceLabel, ts) => {
      if (!q || !q.prompt) return;
      const key = q._qKey || makeQuestionKey(q);
      const canonical = (questionByKeyCache && questionByKeyCache.get(key)) || q;
      let entry = agg.get(key);
      if (!entry) {
        entry = {
          qKey: key,
          question: canonical,
          missCount: 0,
          sources: new Set(),
          lastMissedAt: 0
        };
        agg.set(key, entry);
      }
      entry.missCount++;
      if (sourceLabel) entry.sources.add(sourceLabel);
      if (ts > entry.lastMissedAt) entry.lastMissedAt = ts;
    };

    // 1. Scan all submitted exam history (rebuild dynamic random slots accurately!)
    history.forEach((h) => {
      if (!h || !h.answers || typeof h.answers !== 'object') return;
      let exam = null;
      if (typeof B().resolveExamFromHistoryRecord === 'function') {
        exam = B().resolveExamFromHistoryRecord(h);
      } else if (h.isDynamicSlot && h.attemptSeed && typeof window.generateRandomCA4Exam === 'function') {
        exam = window.generateRandomCA4Exam(h.examId, { seed: h.attemptSeed, essayIdx: h.essayIdx, ignoreUnseen: true });
      } else if (Array.isArray(h.customQuestions)) {
        exam = { questions: h.customQuestions };
      } else if (typeof window.getCA4ExamById === 'function') {
        exam = window.getCA4ExamById(h.examId || 1);
      }
      if (!exam || !Array.isArray(exam.questions)) return;
      const ts = new Date(h.completedAt || 0).getTime() || 1;
      const evalRes = B().evaluateExamMcq(exam, h.answers);
      evalRes.details.forEach((d) => {
        if (!d.isCorrect) {
          recordMiss(d.question, h.examCode || 'Bài thi', ts);
        }
      });
    });

    // 2. Scan topic practice mistakePrompts
    const topicNames = {
      format_single: 'Dạng thức 1 (Câu 1–48)',
      format_group: 'Dạng thức 2 (Câu 49–54)',
      format_short: 'Dạng thức 3 (Câu 55–60)',
      ref2026: 'CĐ Đề 6/2026 BCA',
      docs_2025_2026: 'CĐ Văn kiện 2025–2026',
      mod1: 'CĐ Nguồn gốc & Hình thức NN',
      mod2: 'CĐ Bộ máy & Pháp quyền XHCN',
      mod3: 'CĐ Nguồn PL & VBQPPL',
      mod4: 'CĐ QPPL, QHPL & Thực hiện PL',
      mod5: 'CĐ VPPL, TNPL & Ý thức PL',
      hlu_ch1: 'ĐH Luật HN Ch.1',
      hlu_ch2: 'ĐH Luật HN Ch.2',
      hlu_ch3: 'ĐH Luật HN Ch.3',
      hlu_ch4: 'ĐH Luật HN Ch.4',
      hlu_ch5: 'ĐH Luật HN Ch.5',
      state: 'CĐ Nhà nước',
      law: 'CĐ Pháp luật',
      group: 'CĐ Nhóm ngữ liệu',
      short: 'CĐ Trả lời ngắn',
      updates2025: 'CĐ Cập nhật 2025–2026',
      count_short: 'CĐ Đếm nhận định đúng'
    };
    Object.keys(topicMap).forEach((tid) => {
      const p = topicMap[tid];
      if (!p || !Array.isArray(p.mistakePrompts)) return;
      const ts = p.updatedAt ? new Date(p.updatedAt).getTime() : 1;
      p.mistakePrompts.forEach((prompt) => {
        const pKey = B().stripVietnameseAccents(String(prompt || '').toLowerCase())
          .replace(/[^a-z0-9]+/g, ' ')
          .trim()
          .slice(0, 180);
        const q = questionByPromptCache && questionByPromptCache.get(pKey);
        if (q) recordMiss(q, topicNames[tid] || 'Luyện chuyên đề', ts);
      });
    });

    const items = Array.from(agg.values()).map((entry) => {
      const resolvedAt = Number(resolvedMap[entry.qKey]) || 0;
      const isResolved = resolvedAt > 0 && resolvedAt >= entry.lastMissedAt;
      return {
        qKey: entry.qKey,
        question: entry.question,
        missCount: entry.missCount,
        sources: Array.from(entry.sources),
        lastMissedAt: entry.lastMissedAt,
        isResolved: isResolved
      };
    });

    items.sort((a, b) => b.missCount - a.missCount || b.lastMissedAt - a.lastMissedAt);
    return items;
  }

  function getMistakeStats() {
    if (mistakeStatsCache) return mistakeStatsCache;
    const items = buildGlobalMistakeBank();
    mistakeStatsCache = {
      all: items,
      unresolvedCount: items.filter((i) => !i.isResolved).length,
      resolvedCount: items.filter((i) => i.isResolved).length
    };
    return mistakeStatsCache;
  }

  function updateMistakeBadges() {
    const count = getMistakeStats().unresolvedCount;
    const navBadge = $('mistake-nav-badge');
    if (navBadge) {
      navBadge.textContent = String(count);
      navBadge.classList.toggle('hidden', count === 0);
    }
    const hubCount = $('hub-mistake-count');
    if (hubCount) hubCount.textContent = String(count);
  }

  function getFilteredMistakeItems(stats) {
    const qNorm = B().stripVietnameseAccents((upState.mistakeQuery || '').trim().toLowerCase());
    const filtered = stats.all.filter((it) => {
      if (upState.mistakeShowResolved ? !it.isResolved : it.isResolved) return false;
      if (upState.mistakeTopicFilter === '2025') {
        if (!it.question.is2025Update) return false;
      } else if (upState.mistakeTopicFilter !== 'all') {
        if (it.question.topic !== upState.mistakeTopicFilter) return false;
      }
      if (!qNorm) return true;
      const hay = `${it.question.prompt || ''} ${it.question.explanation || ''} ${it.question.passage || ''} ${(it.question.options || []).join(' ')} ${it.question.displayAnswer || ''} ${(it.sources || []).join(' ')}`;
      return B().stripVietnameseAccents(hay.toLowerCase()).includes(qNorm);
    });
    if (upState.mistakeSort === 'recent') {
      filtered.sort((a, b) => b.lastMissedAt - a.lastMissedAt || b.missCount - a.missCount);
    } else {
      filtered.sort((a, b) => b.missCount - a.missCount || b.lastMissedAt - a.lastMissedAt);
    }
    return filtered;
  }

  function updateMistakeBankDom(stage) {
    if (!stage) return;
    const esc = B().escapeHtml;
    const stats = getMistakeStats();
    const filtered = getFilteredMistakeItems(stats);
    const letters = ['A', 'B', 'C', 'D'];

    const actEl = $('mistake-header-actions');
    if (actEl) {
      actEl.innerHTML =
        stats.unresolvedCount > 0
          ? `<button id="btn-start-mistake-drill" class="btn btn-primary">Ôn sửa ${stats.unresolvedCount} câu sai ngay</button>
             <button id="btn-launch-mistake-exam" class="btn btn-secondary">Tạo đề thi từ câu sai</button>`
          : '';
    }

    stage.querySelectorAll('[data-mistake-status]').forEach((btn) => {
      const isDone = btn.dataset.mistakeStatus === 'done';
      btn.classList.toggle('active', upState.mistakeShowResolved === isDone);
      btn.textContent = isDone
        ? `Đã nắm vững (${stats.resolvedCount})`
        : `Chưa khắc phục (${stats.unresolvedCount})`;
    });
    stage.querySelectorAll('[data-mistake-topic]').forEach((btn) => {
      btn.classList.toggle('active', upState.mistakeTopicFilter === btn.dataset.mistakeTopic);
    });

    const summaryEl = $('mistake-filter-summary');
    if (summaryEl) {
      summaryEl.textContent = `Đang hiển thị ${Math.min(upState.mistakeLimit, filtered.length)}/${filtered.length} câu phù hợp`;
    }

    const listWrap = $('mistake-list-container');
    if (listWrap) {
      listWrap.innerHTML = filtered.length
        ? filtered
            .slice(0, upState.mistakeLimit)
            .map((it) => {
              const q = it.question;
              const ansText =
                q.type === 'short'
                  ? q.displayAnswer
                  : `${letters[q.answer]}. ${(q.options && q.options[q.answer]) || ''}`;
              return `
                <div class="review-question-item ${it.isResolved ? 'is-correct' : 'is-wrong'}">
                  <div class="question-meta-row">
                    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                      <span class="q-number">${esc(q.topic || 'CA4')} • ${esc(q.level || '')}</span>
                      ${q.is2025Update ? '<span class="badge badge-gold">2025–2026</span>' : ''}
                      <span class="badge badge-crimson">Sai ${it.missCount} lần</span>
                    </div>
                    <span class="time-hint">Nguồn: ${esc(it.sources.slice(0, 3).join(', '))}</span>
                  </div>
                  ${q.passage ? `<div class="review-passage-inline"><strong>Ngữ liệu:</strong> ${esc(q.passage)}</div>` : ''}
                  <p style="margin:6px 0 8px;font-weight:600;">${esc(q.prompt)}</p>
                  <div class="memory-core-answer" style="margin-bottom:8px;">
                    <strong>Đáp án đúng:</strong> ${esc(ansText)}
                  </div>
                  <div class="explanation-box" style="margin-bottom:10px;">
                    <strong>Giải thích:</strong> ${esc(q.explanation)}
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-outline btn-sm" data-speak-qkey="${esc(it.qKey)}">Đọc câu &amp; đáp án</button>
                    ${
                      it.isResolved
                        ? `<button class="btn btn-outline btn-sm" data-unresolve-mistake="${esc(it.qKey)}">Đưa lại vào danh sách cần ôn</button>`
                        : `<button class="btn btn-outline btn-sm" data-resolve-mistake="${esc(it.qKey)}">✓ Đánh dấu đã nắm vững</button>`
                    }
                    <button class="btn btn-outline btn-sm" data-star-q="${esc(it.qKey)}">${isStarredQuestion(it.qKey) ? '★ Đã lưu Flashcard' : '☆ Lưu Flashcard'}</button>
                  </div>
                </div>
              `;
            })
            .join('')
        : `<div class="panel" style="text-align:center;">
            <p style="margin:0 0 ${stats.all.length ? '10px' : '0'};">${
              stats.all.length === 0
                ? 'Tuyệt vời! Bạn chưa có câu sai nào được ghi nhận từ các bài thi hoặc luyện chuyên đề.'
                : 'Không có câu hỏi nào trong bộ lọc này.'
            }</p>
            ${
              stats.all.length > 0
                ? '<button type="button" class="btn btn-outline btn-sm" data-mistake-reset-filter="1">Xóa bộ lọc</button>'
                : ''
            }
          </div>`;
    }

    const moreWrap = $('mistake-load-more-wrap');
    if (moreWrap) {
      moreWrap.innerHTML =
        filtered.length > upState.mistakeLimit
          ? `<div style="text-align:center;margin-top:14px;"><button type="button" id="btn-mistake-load-more" class="btn btn-outline">Hiển thị thêm (đang xem ${upState.mistakeLimit}/${filtered.length} câu)</button></div>`
          : '';
    }
  }

  function renderMistakeBankTab(stage) {
    if (!stage) return;
    if (upState.mistakeDrill) {
      renderMistakeDrillStage(stage);
      return;
    }

    const esc = B().escapeHtml;
    const hasShell = Boolean($('mistake-search-input') && $('mistake-list-container'));
    if (!hasShell) {
      stage.innerHTML = `
        <div class="panel" style="margin-bottom:16px;">
          <div class="section-heading" style="margin-bottom:12px;">
            <div>
              <h2 style="margin:0 0 4px;">Kho Câu Hay Sai Toàn Hệ Thống</h2>
              <p style="margin:0;">Tự động tổng hợp câu sai từ cả <strong>Bài thi thử 60 câu</strong> và <strong>Luyện theo chuyên đề</strong>.</p>
            </div>
            <div id="mistake-header-actions" style="display:flex;gap:8px;flex-wrap:wrap;"></div>
          </div>
          <div class="cs-toolbar" style="margin-bottom:10px;">
            <input type="search" id="mistake-search-input" class="exam-search-input" value="${esc(upState.mistakeQuery)}" placeholder="Tìm câu sai theo từ khóa, số điều (vd: Điều 12, NQ 66, lỗi)..." autocomplete="off" />
            <select id="mistake-sort-select" class="exam-search-input" style="max-width:210px;flex:0 0 auto;">
              <option value="count" ${upState.mistakeSort === 'count' ? 'selected' : ''}>Sắp xếp: Sai nhiều nhất</option>
              <option value="recent" ${upState.mistakeSort === 'recent' ? 'selected' : ''}>Sắp xếp: Sai gần đây nhất</option>
            </select>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
            <div class="mcq-filter-tabs" style="margin:0;">
              <button type="button" class="filter-tab" data-mistake-status="todo"></button>
              <button type="button" class="filter-tab" data-mistake-status="done"></button>
            </div>
            <div class="mcq-filter-tabs" style="margin:0;">
              <button type="button" class="filter-tab" data-mistake-topic="all">Tất cả</button>
              <button type="button" class="filter-tab" data-mistake-topic="Nhà nước học">Nhà nước học</button>
              <button type="button" class="filter-tab" data-mistake-topic="Pháp luật học">Pháp luật học</button>
              <button type="button" class="filter-tab" data-mistake-topic="2025">Cập nhật 2025–2026</button>
            </div>
          </div>
          <div id="mistake-filter-summary" class="exam-filter-meta" style="margin-top:8px;"></div>
        </div>
        <div id="mistake-list-container"></div>
        <div id="mistake-load-more-wrap"></div>
      `;

      const sInp = $('mistake-search-input');
      if (sInp) {
        let mTimer = null;
        sInp.addEventListener('input', () => {
          upState.mistakeQuery = sInp.value;
          upState.mistakeLimit = 40;
          clearTimeout(mTimer);
          mTimer = setTimeout(() => {
            updateMistakeBankDom(stage);
          }, 90);
        });
      }
      const sortSel = $('mistake-sort-select');
      if (sortSel) {
        sortSel.addEventListener('change', () => {
          upState.mistakeSort = sortSel.value === 'recent' ? 'recent' : 'count';
          upState.mistakeLimit = 40;
          updateMistakeBankDom(stage);
        });
      }
    }

    updateMistakeBankDom(stage);
  }

  function startMistakeDrill() {
    const unresolved = getMistakeStats().all.filter((i) => {
      if (i.isResolved) return false;
      if (upState.mistakeTopicFilter === '2025') return Boolean(i.question.is2025Update);
      if (upState.mistakeTopicFilter !== 'all') return i.question.topic === upState.mistakeTopicFilter;
      return true;
    });
    if (!unresolved.length) {
      B().showToast('Không có câu sai nào cần ôn lại trong bộ lọc hiện tại.');
      return;
    }
    upState.mistakeDrill = {
      items: unresolved.map((u) => u.question),
      idx: 0,
      wrongAttempts: [],
      shortAttempts: 0,
      passedCurrent: false,
      revealedAnswer: false,
      hadMistake: false,
      userVal: null,
      resolvedCount: 0,
      retriedCount: 0,
      finished: false
    };
    renderSmartHub();
  }

  function renderMistakeDrillStage(stage) {
    const md = upState.mistakeDrill;
    const esc = B().escapeHtml;

    if (md.finished) {
      const pct = md.items.length ? Math.round((md.resolvedCount / md.items.length) * 100) : 0;
      stage.innerHTML = `
        <div class="panel drill-summary-card">
          <div style="font-size:42px;margin-bottom:8px;">${pct >= 80 ? '🎉' : '💪'}</div>
          <h2 style="margin:0 0 6px;">Hoàn thành phiên ôn sửa câu sai!</h2>
          <p style="margin:0;color:var(--ui-text-muted);">Bạn đã đi hết <strong>${md.items.length}</strong> câu trong danh sách ôn tập.</p>
          <div class="drill-summary-metrics">
            <div class="drill-metric-box">
              <span>Tổng câu ôn</span>
              <strong>${md.items.length}</strong>
            </div>
            <div class="drill-metric-box is-ok">
              <span>Đúng ngay lần 1 (Đã vững)</span>
              <strong>${md.resolvedCount}</strong>
            </div>
            <div class="drill-metric-box is-warn">
              <span>Cần ôn lại thêm</span>
              <strong>${md.retriedCount}</strong>
            </div>
            <div class="drill-metric-box">
              <span>Tỷ lệ khắc phục</span>
              <strong>${pct}%</strong>
            </div>
          </div>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
            ${md.retriedCount > 0 ? '<button id="btn-md-retry-remaining" class="btn btn-primary">Ôn lại câu chưa vững</button>' : ''}
            <button id="btn-md-exit" class="btn btn-outline">← Quay lại Kho câu sai</button>
          </div>
        </div>
      `;
      return;
    }

    const q = md.items[md.idx];
    const letters = ['A', 'B', 'C', 'D'];
    const isShort = q.type === 'short';
    const progPct = md.items.length ? Math.round(((md.idx + (md.passedCurrent ? 1 : 0)) / md.items.length) * 100) : 0;

    let answerUi = '';
    if (isShort) {
      answerUi = `
        <div class="short-answer-box">
          <input type="text" id="md-short-input" class="short-answer-input" value="${esc(md.userVal || '')}" placeholder="Nhập câu trả lời..." ${md.passedCurrent ? 'disabled' : ''} />
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${!md.passedCurrent ? '<button id="btn-md-check-short" class="btn btn-secondary">Kiểm tra đáp án</button>' : ''}
            ${!md.passedCurrent && md.shortAttempts > 0 && !md.revealedAnswer ? '<button id="btn-md-reveal-short" class="btn btn-outline btn-sm">Hiện đáp án để gõ lại</button>' : ''}
          </div>
        </div>
      `;
    } else {
      answerUi = '<div class="options-list">';
      (q.options || []).forEach((opt, oi) => {
        const isWrong = md.wrongAttempts.includes(oi);
        const isRight = md.passedCurrent && oi === q.answer;
        const cls = isRight ? 'option-item correct' : isWrong ? 'option-item wrong-eliminated' : 'option-item';
        answerUi += `
          <div class="${cls}" data-md-opt="${oi}" role="button" tabindex="0">
            <span class="option-letter">${letters[oi]}</span>
            <span class="opt-text" style="flex:1;">${esc(opt)}</span>
          </div>
        `;
      });
      answerUi += '</div>';
    }

    const hintHtml =
      !md.passedCurrent && (md.wrongAttempts.length > 0 || md.shortAttempts > 0)
        ? `<div class="retry-banner">
            <strong>✗ Chưa chính xác — Hãy thử lại!</strong>
            <div style="margin-top:4px;"><strong>Gợi ý:</strong> ${esc(B().buildRecallHint(q))}</div>
            ${isShort && md.revealedAnswer ? `<div style="margin-top:6px;">Đáp án chuẩn: <code>${esc(q.displayAnswer)}</code></div>` : ''}
          </div>`
        : '';

    const passHtml = md.passedCurrent
      ? `<div class="memory-anchor-card">
          <strong>${md.hadMistake ? '✓ Đã sửa đúng (giữ lại để ôn thêm)' : 'Chính xác — Đã đánh dấu câu này là Đã nắm vững'}</strong>
          <p style="margin:6px 0 0;font-size:13.5px;"><strong>Giải thích:</strong> ${esc(q.explanation)}</p>
        </div>`
      : '';

    stage.innerHTML = `
      <div class="panel">
        <div class="mcq-section-banner">
          <div>
            <button id="btn-md-exit" class="link-btn">← Quay lại danh sách câu sai</button>
            <h2 style="margin-top:6px;">Luyện khắc phục câu sai (${md.idx + 1}/${md.items.length})</h2>
          </div>
          <span class="badge badge-emerald">Đã khắc phục: ${md.resolvedCount}</span>
        </div>
        <div class="fc-progress-wrap" style="margin:0 0 14px;"><div class="fc-progress-fill" style="width:${progPct}%;"></div></div>
        ${q.passage ? `<div class="group-passage-card"><h4>Ngữ liệu</h4><p>${esc(q.passage)}</p></div>` : ''}
        <div class="question-card">
          <div class="question-meta-row">
            <span class="q-number">${esc(q.topic || 'CA4')} • ${esc(q.level || '')}</span>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <button type="button" id="btn-md-speak" class="btn btn-outline btn-sm">${md.passedCurrent ? 'Đọc câu &amp; đáp án' : 'Đọc câu hỏi'}</button>
              ${q.is2025Update ? '<span class="badge badge-gold">2025–2026</span>' : ''}
            </div>
          </div>
          <p class="q-prompt">${esc(q.prompt)}</p>
          ${answerUi}
          ${hintHtml}
          ${passHtml}
        </div>
        <div class="mcq-nav-footer">
          <button id="btn-md-prev" class="btn btn-outline" ${md.idx === 0 ? 'disabled' : ''}>← Câu trước</button>
          <button id="btn-md-next" class="btn btn-primary" ${!md.passedCurrent ? 'disabled' : ''}>${md.idx >= md.items.length - 1 ? 'Hoàn thành phiên ôn ✓' : 'Câu tiếp theo →'}</button>
        </div>
      </div>
    `;
    const mdShortInp = $('md-short-input');
    if (mdShortInp) {
      mdShortInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const btn = $('btn-md-check-short');
          if (btn) btn.click();
        }
      });
    }
  }

  // ==================== FLASHCARD ENGINE (1.000 CÂU CHUẨN 6/2026 BCA) ====================
  function fcMulberry32(seed) {
    let t = seed >>> 0;
    return function () {
      t += 0x6d2b79f5;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function fcDeterministicShuffle(arr, seed) {
    const copy = arr.slice();
    const rng = fcMulberry32(seed);
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function buildBca2026Deck1000() {
    if (bca1000DeckCache) return bca1000DeckCache;
    ensureBankIndexes();
    const bank = window.CA4_MASTER_BANK;
    if (!bank) return [];

    const usedKeys = new Set();
    const singlePicked = [];
    const groupPicked = [];
    const shortPicked = [];
    const levelCounts = { 'Nhận biết': 0, 'Thông hiểu': 0, 'Vận dụng': 0 };
    const singleTarget = { 'Nhận biết': 160, 'Thông hiểu': 240, 'Vận dụng': 400 }; // 20% - 30% - 50% of 800

    const pushUnique = (targetArr, q, extra) => {
      if (!q || !q.prompt) return false;
      const item = Object.assign({}, q, extra || {});
      const key = item._qKey || makeQuestionKey(item);
      if (usedKeys.has(key)) return false;
      usedKeys.add(key);
      item._qKey = key;
      targetArr.push(item);
      return true;
    };

    // 1. Anchor with the 60 official questions from Đề tham khảo BCA 6/2026
    const refQuestions = (window.CA4_OFFICIAL_REF_2026 && window.CA4_OFFICIAL_REF_2026.questions) || [];
    refQuestions.forEach((rq, idx) => {
      const extra = { _isRef2026: true, _uid: 'FC-REF-' + idx };
      if (rq.type === 'short') {
        pushUnique(shortPicked, rq, extra);
      } else if (rq.type === 'group') {
        pushUnique(groupPicked, rq, extra);
      } else {
        if (pushUnique(singlePicked, rq, extra)) {
          if (levelCounts[rq.level] !== undefined) levelCounts[rq.level]++;
        }
      }
    });

    // 2. Fill Single-choice up to 800 (160 Nhận biết, 240 Thông hiểu, 400 Vận dụng)
    // Prioritize 2025-2026 updates first, then deterministically balance Nhà nước học & Pháp luật học
    const shuffledSingles = fcDeterministicShuffle(bank.singlePool || [], 20260601);
    const single2025 = shuffledSingles.filter((q) => q.is2025Update);
    const singleRegular = shuffledSingles.filter((q) => !q.is2025Update);
    const orderedSingles = single2025.concat(singleRegular);

    ['Nhận biết', 'Thông hiểu', 'Vận dụng'].forEach((lv) => {
      for (let i = 0; i < orderedSingles.length && levelCounts[lv] < singleTarget[lv]; i++) {
        const q = orderedSingles[i];
        if (q.level !== lv) continue;
        if (pushUnique(singlePicked, q, { type: 'single', _uid: 'FC-S-' + i })) {
          levelCounts[lv]++;
        }
      }
    });

    // Fallback if any level came short
    for (let i = 0; i < orderedSingles.length && singlePicked.length < 800; i++) {
      pushUnique(singlePicked, orderedSingles[i], { type: 'single', _uid: 'FC-SF-' + i });
    }

    // 3. Fill Group-passage up to 100 (10%) keeping passage questions grouped together
    const shuffledGroups = fcDeterministicShuffle(bank.groupPool || [], 20260602);
    const orderedGroups = shuffledGroups
      .filter((g) => g.is2025Update)
      .concat(shuffledGroups.filter((g) => !g.is2025Update));

    for (let gi = 0; gi < orderedGroups.length && groupPicked.length < 100; gi++) {
      const g = orderedGroups[gi];
      const gQs = g.questions || [];
      for (let qi = 0; qi < gQs.length && groupPicked.length < 100; qi++) {
        pushUnique(groupPicked, gQs[qi], {
          type: 'group',
          groupTitle: g.groupTitle,
          passage: g.passage,
          is2025Update: Boolean(gQs[qi].is2025Update || g.is2025Update),
          _uid: 'FC-G-' + gi + '-' + qi
        });
      }
    }

    // 4. Fill Short-answer up to 100 (10%), prioritizing 2025-2026 updates & "nhận định đúng" items
    const shuffledShort = fcDeterministicShuffle(bank.shortPool || [], 20260603);
    const isCountPattern = (q) => /bao nhiêu nhận định|nhận định đúng/i.test(q.prompt || '');
    const orderedShort = shuffledShort
      .filter((q) => q.is2025Update || isCountPattern(q))
      .concat(shuffledShort.filter((q) => !q.is2025Update && !isCountPattern(q)));

    for (let si = 0; si < orderedShort.length && shortPicked.length < 100; si++) {
      pushUnique(shortPicked, orderedShort[si], { type: 'short', _uid: 'FC-T-' + si });
    }

    // Order cards cleanly: 60 official BCA 6/2026 anchor cards first, then structured remaining cards
    const allPicked = singlePicked.concat(groupPicked, shortPicked);
    const refFirst = allPicked.filter((q) => q._isRef2026);
    const restSingle = singlePicked.filter((q) => !q._isRef2026);
    const restGroup = groupPicked.filter((q) => !q._isRef2026);
    const restShort = shortPicked.filter((q) => !q._isRef2026);

    bca1000DeckCache = refFirst.concat(restSingle, restGroup, restShort);
    return bca1000DeckCache;
  }

  function getFlashcardEntry(progMap, qKey) {
    const raw = progMap[qKey];
    if (!raw) return { status: 'new', reps: 0, dueAt: 0 };
    if (typeof raw === 'string') return { status: raw, reps: raw === 'mastered' ? 1 : 0, dueAt: 0 };
    return {
      status: raw.status || 'new',
      reps: Number(raw.reps) || 0,
      dueAt: Number(raw.dueAt) || 0
    };
  }

  function getStarredMap() {
    return readJsonStorage(STORAGE_STARRED_KEY, {});
  }

  function isStarredQuestion(qKey) {
    return Boolean(getStarredMap()[qKey]);
  }

  function toggleStarredQuestion(qKey) {
    const map = getStarredMap();
    if (map[qKey]) {
      delete map[qKey];
      B().showToast('Đã bỏ khỏi bộ Flashcard đã lưu.');
    } else {
      map[qKey] = Date.now();
      B().showToast('Đã lưu câu hỏi vào bộ Flashcard cá nhân!');
    }
    writeJsonStorage(STORAGE_STARRED_KEY, map);
    B().emitCA4Event && B().emitCA4Event('ca4:study-updated', { source: 'starred' });
  }

  function getFlashcardProgressMap() {
    return readJsonStorage(STORAGE_FLASHCARD_KEY, {});
  }

  function getFlashcardDeckItems(deckId) {
    ensureBankIndexes();
    const list = allQuestionsCache || [];
    if (deckId === 'bca2026_1000') return buildBca2026Deck1000();
    if (deckId === 'docs_key') return list.filter((q) => Boolean(q.docTag));
    if (deckId === 'hlu5ch') return list.filter((q) => Boolean(q.hluChapter));
    if (deckId === 'hlu_ch4') {
      return list.filter((q) => {
        if (q.hluChapter === 'hlu_ch4') return true;
        const hay = B().stripVietnameseAccents(`${q.prompt || ''} ${q.explanation || ''}`.toLowerCase());
        return /y thuc phap luat|van hoa phap ly|thuc hien phap luat|tuan thu phap luat|thi hanh phap luat|su dung phap luat|ap dung phap luat|tam ly phap luat|he tu tuong phap luat/.test(hay);
      });
    }
    if (deckId === 'updates2025') return list.filter((q) => q.is2025Update);
    if (deckId === 'short') return list.filter((q) => q.type === 'short');
    if (deckId === 'mistakes') return getMistakeStats().all.filter((m) => !m.isResolved).map((m) => m.question);
    if (deckId === 'starred') {
      const starred = getStarredMap();
      return list.filter((q) => Boolean(starred[q._qKey]));
    }
    return list.filter((q) => q.type === 'single').slice(0, 500);
  }

  function getFilteredFlashcardItems() {
    const progMap = getFlashcardProgressMap();
    const rawItems = getFlashcardDeckItems(upState.fcDeck);

    // Apply optional session queue order if user clicked shuffle or SRS re-queued a card
    let ordered = rawItems;
    if (upState.fcSessionQueue && upState.fcSessionQueue.deck === upState.fcDeck) {
      const byKey = new Map(rawItems.map((q) => [q._qKey, q]));
      const rebuilt = [];
      upState.fcSessionQueue.keys.forEach((k) => {
        const item = byKey.get(k);
        if (item) {
          rebuilt.push(item);
          byKey.delete(k);
        }
      });
      byKey.forEach((item) => rebuilt.push(item));
      ordered = rebuilt;
    }

    const subFiltered = ordered.filter((q) => {
      if (upState.fcSubFilter === 'single') return q.type === 'single';
      if (upState.fcSubFilter === 'group') return q.type === 'group';
      if (upState.fcSubFilter === 'short') return q.type === 'short';
      if (upState.fcSubFilter === '2025') return Boolean(q.is2025Update);
      if (upState.fcSubFilter === 'ref2026') return Boolean(q._isRef2026);
      return true;
    });

    const nowTs = Date.now();
    const filtered = subFiltered.filter((q) => {
      const entry = getFlashcardEntry(progMap, q._qKey);
      if (upState.fcFilter === 'due') return entry.status !== 'new' && entry.dueAt > 0 && entry.dueAt <= nowTs;
      if (upState.fcFilter === 'todo') return entry.status !== 'mastered';
      if (upState.fcFilter === 'review') return entry.status === 'learning' || entry.status === 'review';
      if (upState.fcFilter === 'mastered') return entry.status === 'mastered';
      return true;
    });
    return { rawItems, subFiltered, filtered, progMap };
  }

  function formatSrsIntervalHint(prevReps) {
    const nextDays = Math.pow(2, Math.min(5, (Number(prevReps) || 0)));
    return nextDays === 1 ? '1 ngày' : `${nextDays} ngày`;
  }

  function renderFlashcardTab(stage) {
    const esc = B().escapeHtml;
    const { rawItems, subFiltered, filtered, progMap } = getFilteredFlashcardItems();
    const nowTs = Date.now();

    const masteredAllCount = rawItems.filter((q) => getFlashcardEntry(progMap, q._qKey).status === 'mastered').length;
    const masteredCount = subFiltered.filter((q) => getFlashcardEntry(progMap, q._qKey).status === 'mastered').length;
    const reviewCount = subFiltered.filter((q) => {
      const st = getFlashcardEntry(progMap, q._qKey).status;
      return st === 'learning' || st === 'review';
    }).length;
    const dueCount = subFiltered.filter((q) => {
      const entry = getFlashcardEntry(progMap, q._qKey);
      return entry.status !== 'new' && entry.dueAt > 0 && entry.dueAt <= nowTs;
    }).length;
    const todoCount = subFiltered.filter((q) => getFlashcardEntry(progMap, q._qKey).status !== 'mastered').length;
    const masterPct = rawItems.length ? Math.round((masteredAllCount / rawItems.length) * 100) : 0;
    const isBca1000 = upState.fcDeck === 'bca2026_1000';

    let cardHtml = '';
    if (!filtered.length) {
      cardHtml = `
        <div class="panel" style="text-align:center;">
          ${rawItems.length === 0 ? 'Bộ thẻ này hiện đang trống. Hãy làm bài hoặc đánh dấu ☆ từ mục Tra cứu để thêm thẻ!' : 'Không có thẻ nào trong bộ lọc hiện tại — bạn đã thuộc hết phần này!'}
        </div>
      `;
    } else {
      if (upState.fcIdx >= filtered.length) upState.fcIdx = 0;
      const q = filtered[upState.fcIdx];
      const letters = ['A', 'B', 'C', 'D'];
      const coreAns =
        q.type === 'short'
          ? q.displayAnswer
          : `${letters[q.answer]}. ${(q.options && q.options[q.answer]) || ''}`;
      const anchors = B().extractMemoryAnchors(q);
      const entry = getFlashcardEntry(progMap, q._qKey);
      const status = entry.status;
      const statusBadge =
        status === 'mastered'
          ? `<span class="badge badge-emerald">Đã thuộc (${entry.reps} lượt)</span>`
          : status === 'review'
          ? '<span class="badge badge-gold">Cần ôn lại</span>'
          : status === 'learning'
          ? '<span class="badge badge-crimson">Chưa nhớ — Ôn sớm</span>'
          : '<span class="badge badge-navy">Thẻ mới</span>';

      const typeLabel = q.type === 'short' ? 'Dạng 3: Trả lời ngắn' : q.type === 'group' ? 'Dạng 2: Ngữ liệu' : 'Dạng 1: 4 lựa chọn';
      const optionsPreviewHtml =
        q.type !== 'short' && Array.isArray(q.options) && upState.fcShowOptions
          ? `<div class="options-list" style="margin:10px 0 4px;gap:6px;">
              ${q.options
                .map(
                  (o, oi) => `<div class="option-item is-readonly" style="padding:7px 10px;font-size:13px;"><span class="option-letter">${letters[oi]}</span><span>${esc(o)}</span></div>`
                )
                .join('')}
            </div>`
          : '';

      cardHtml = `
        <div class="flashcard-wrap">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px;color:var(--ui-text-muted);">
            <span>Thẻ <strong>${upState.fcIdx + 1} / ${filtered.length}</strong> • Bấm vào thẻ hoặc phím <code>Space</code> để lật</span>
            <div style="display:flex;gap:6px;align-items:center;">
              <input type="number" id="fc-jump-input" class="topic-jump-input" min="1" max="${filtered.length}" value="${upState.fcIdx + 1}" style="width:72px;" />
              <button id="btn-fc-jump" class="btn btn-outline btn-sm">Đến</button>
              ${statusBadge}
            </div>
          </div>
          <div class="flashcard-scene">
            <div id="fc-card-el" class="flashcard-card ${upState.fcFlipped ? 'is-flipped' : ''}">
              <div class="flashcard-face is-front">
                <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;">
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <span class="badge badge-navy">${esc(q.topic || 'CA4')} • ${esc(q.level || '')}</span>
                    <span class="badge badge-muted">${esc(typeLabel)}</span>
                  </div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${q._isRef2026 ? '<span class="badge badge-crimson">Đề 6/2026 BCA</span>' : ''}
                    ${q.is2025Update ? '<span class="badge badge-gold">Cập nhật 2025–2026</span>' : ''}
                  </div>
                </div>
                <div>
                  ${q.passage ? `<p style="font-size:12.8px;color:var(--ui-text-muted);margin:8px 0;"><em>Ngữ liệu: ${esc(q.passage.slice(0, 260))}${q.passage.length > 260 ? '...' : ''}</em></p>` : ''}
                  <div class="flashcard-prompt">${esc(q.prompt)}</div>
                  ${optionsPreviewHtml}
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px;color:var(--ui-text-muted);">
                  <div>${anchors.length ? 'Từ khóa neo: ' + anchors.map((a) => `<span class="memory-tag">${esc(a)}</span>`).join(' ') : 'Nhấn để xem đáp án &amp; giải thích pháp lý'}</div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                    <button type="button" id="btn-fc-hint" class="btn btn-outline btn-sm">${upState.fcShowHint ? 'Ẩn gợi ý' : 'Gợi ý'}</button>
                    ${
                      q.type !== 'short'
                        ? `<button type="button" id="btn-fc-toggle-opts" class="btn btn-outline btn-sm">${upState.fcShowOptions ? 'Ẩn A/B/C/D' : '4 phương án'}</button>`
                        : ''
                    }
                  </div>
                </div>
                ${
                  upState.fcShowHint
                    ? `<div class="fc-hint-pill"><strong>Gợi ý nhớ nhanh:</strong> ${esc(buildFcHintText(q, coreAns, anchors))}</div>`
                    : ''
                }
              </div>
              <div class="flashcard-face is-back">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <strong class="ui-emerald-ink">ĐÁP ÁN &amp; CƠ SỞ PHÁP LÝ</strong>
                  <span class="time-hint">Nhấn để lật lại</span>
                </div>
                <div style="margin:10px 0;">
                  <div class="flashcard-answer-box">${esc(coreAns)}</div>
                  <p style="margin:0;font-size:13.8px;line-height:1.6;">${esc(q.explanation || '')}</p>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--ui-text-muted);">
                  <span>Chọn mức độ nhớ (1–3) để Spaced Repetition tự xếp lịch ôn lại.</span>
                  <button type="button" class="btn btn-outline btn-sm" data-star-q="${esc(q._qKey)}">${isStarredQuestion(q._qKey) ? '★ Đã lưu' : '☆ Lưu thẻ'}</button>
                </div>
              </div>
            </div>
          </div>
          <div class="flashcard-controls">
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button id="btn-fc-prev" class="btn btn-outline btn-sm">← Trước</button>
              <button id="btn-fc-flip" class="btn btn-outline btn-sm">Lật thẻ</button>
              <button id="btn-fc-speak" class="btn btn-outline btn-sm" title="Đọc câu hỏi &amp; đáp án bằng giọng nói">Đọc</button>
              <button id="btn-fc-autoplay" class="btn ${upState.fcAutoPlay ? 'btn-danger' : 'btn-outline'} btn-sm" title="Tự động đọc câu hỏi → chờ 2.2s tự nhẩm → lật thẻ đọc đáp án → chuyển thẻ tiếp">${upState.fcAutoPlay ? 'Dừng tự học' : 'Tự học'}</button>
              <button id="btn-fc-next" class="btn btn-outline btn-sm">Sau →</button>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="btn btn-outline-danger btn-sm" data-fc-rate="learning" data-fc-key="${esc(q._qKey)}">1. Chưa nhớ<span class="fc-rate-sub">lặp lại 1 phút</span></button>
              <button class="btn btn-secondary btn-sm" data-fc-rate="review" data-fc-key="${esc(q._qKey)}">2. Cần ôn lại<span class="fc-rate-sub">nhắc sau 10 phút</span></button>
              <button class="btn btn-primary btn-sm" data-fc-rate="mastered" data-fc-key="${esc(q._qKey)}">3. Đã thuộc ✓<span class="fc-rate-sub">hẹn ${formatSrsIntervalHint(entry.reps)}</span></button>
            </div>
          </div>
          <div class="fc-kbd-hint">Phím tắt: <kbd>Space</kbd> Lật thẻ &nbsp;•&nbsp; <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> Đánh giá trí nhớ &nbsp;•&nbsp; <kbd>←</kbd> <kbd>→</kbd> Chuyển thẻ</div>
        </div>
      `;
    }

    const deckMetaText = isBca1000
      ? `Chuẩn cấu trúc <strong>Đề 6/2026 BCA</strong>: <strong>800 câu 4 lựa chọn</strong> (20% Biết • 30% Hiểu • 50% Vận dụng) + <strong>100 câu nhóm ngữ liệu</strong> + <strong>100 câu trả lời ngắn</strong> • Đã thuộc: <strong>${masteredAllCount}/${rawItems.length}</strong> (${masterPct}%)`
      : `Bộ hiện tại: <strong>${masteredAllCount}/${rawItems.length}</strong> thẻ đã thuộc (${masterPct}%).`;

    stage.innerHTML = `
      <div class="panel" style="margin-bottom:16px;">
        <div class="section-heading" style="margin-bottom:12px;">
          <div>
            <h2 style="margin:0 0 4px;">Flashcard Ghi Nhớ Siêu Tốc (Spaced Repetition)</h2>
            <p style="margin:0;">${deckMetaText}</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${dueCount > 0 ? `<button id="btn-fc-study-due" class="btn btn-primary btn-sm">Ôn ngay ${dueCount} thẻ đến hạn</button>` : ''}
            <button id="btn-fc-shuffle" class="btn btn-outline btn-sm">Trộn ngẫu nhiên</button>
            <button id="btn-fc-reset-order" class="btn btn-outline btn-sm" title="Khôi phục thứ tự chuẩn ban đầu">↺ Thứ tự chuẩn</button>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:10px;">
          <div class="mcq-filter-tabs" style="margin:0;">
            <button class="filter-tab ${upState.fcDeck === 'bca2026_1000' ? 'active' : ''}" data-fc-deck="bca2026_1000">1.000 câu Chuẩn 6/2026 BCA</button>
            <button class="filter-tab ${upState.fcDeck === 'docs_key' ? 'active' : ''}" data-fc-deck="docs_key">NQ 27, NQ 66, VBQPPL &amp; ĐH XIV (36)</button>
            <button class="filter-tab ${upState.fcDeck === 'hlu5ch' ? 'active' : ''}" data-fc-deck="hlu5ch">ĐH Luật HN (50 câu mới)</button>
            <button class="filter-tab ${upState.fcDeck === 'hlu_ch4' ? 'active' : ''}" data-fc-deck="hlu_ch4">Ý thức &amp; Văn hóa PL</button>
            <button class="filter-tab ${upState.fcDeck === 'updates2025' ? 'active' : ''}" data-fc-deck="updates2025">Pháp luật 2025–2026</button>
            <button class="filter-tab ${upState.fcDeck === 'short' ? 'active' : ''}" data-fc-deck="short">Trả lời ngắn (55–60)</button>
            <button class="filter-tab ${upState.fcDeck === 'mistakes' ? 'active' : ''}" data-fc-deck="mistakes">Từ Kho câu sai</button>
            <button class="filter-tab ${upState.fcDeck === 'starred' ? 'active' : ''}" data-fc-deck="starred">Đã lưu ☆</button>
            <button class="filter-tab ${upState.fcDeck === 'core' ? 'active' : ''}" data-fc-deck="core">Lý luận cốt lõi (500)</button>
          </div>
          <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            <div class="mcq-filter-tabs" style="margin:0;">
              <button class="filter-tab ${upState.fcSubFilter === 'all' ? 'active' : ''}" data-fc-sub="all">Mọi dạng (${rawItems.length})</button>
              <button class="filter-tab ${upState.fcSubFilter === 'ref2026' ? 'active' : ''}" data-fc-sub="ref2026">Đề gốc 6/2026</button>
              <button class="filter-tab ${upState.fcSubFilter === 'single' ? 'active' : ''}" data-fc-sub="single">Dạng 1 (1–48)</button>
              <button class="filter-tab ${upState.fcSubFilter === 'group' ? 'active' : ''}" data-fc-sub="group">Dạng 2 (49–54)</button>
              <button class="filter-tab ${upState.fcSubFilter === 'short' ? 'active' : ''}" data-fc-sub="short">Dạng 3 (55–60)</button>
              <button class="filter-tab ${upState.fcSubFilter === '2025' ? 'active' : ''}" data-fc-sub="2025">Mốc 2025–2026</button>
            </div>
            <div class="mcq-filter-tabs" style="margin:0;">
              <button class="filter-tab ${upState.fcFilter === 'all' ? 'active' : ''}" data-fc-filter="all">Tất cả (${subFiltered.length})</button>
              <button class="filter-tab ${upState.fcFilter === 'due' ? 'active' : ''}" data-fc-filter="due">Đến hạn (${dueCount})</button>
              <button class="filter-tab ${upState.fcFilter === 'todo' ? 'active' : ''}" data-fc-filter="todo">Chưa thuộc (${todoCount})</button>
              <button class="filter-tab ${upState.fcFilter === 'review' ? 'active' : ''}" data-fc-filter="review">Cần ôn (${reviewCount})</button>
              <button class="filter-tab ${upState.fcFilter === 'mastered' ? 'active' : ''}" data-fc-filter="mastered">Đã thuộc (${masteredCount})</button>
            </div>
          </div>
          <div class="fc-progress-wrap" title="Tiến độ ghi nhớ bộ thẻ hiện tại (${masterPct}%)">
            <div class="fc-progress-fill" style="width:${masterPct}%;"></div>
          </div>
        </div>
      </div>
      ${cardHtml}
    `;
    const jumpInp = $('fc-jump-input');
    if (jumpInp) {
      jumpInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const btn = $('btn-fc-jump');
          if (btn) btn.click();
        }
      });
    }
  }

  // ==================== GLOBAL QUESTION SEARCH (3.031+ QUESTIONS) ====================
  function highlightSearchMatch(rawText, queryNorm) {
    const esc = B().escapeHtml;
    const str = String(rawText || '');
    if (!queryNorm || queryNorm.length < 2) return esc(str);
    // Accent-insensitive span highlight while preserving original characters
    const stripped = B().stripVietnameseAccents(str.toLowerCase());
    if (stripped.length !== str.length) return esc(str);
    const qLen = queryNorm.length;
    let out = '';
    let pos = 0;
    let idx = stripped.indexOf(queryNorm, pos);
    let hits = 0;
    while (idx >= 0 && hits < 12) {
      out += esc(str.slice(pos, idx));
      out += `<mark class="search-hl">${esc(str.slice(idx, idx + qLen))}</mark>`;
      pos = idx + qLen;
      idx = stripped.indexOf(queryNorm, pos);
      hits++;
    }
    out += esc(str.slice(pos));
    return out;
  }

  function getFilteredSearchEntries() {
    const idxList = getSearchIndex();
    const qNorm = B().stripVietnameseAccents(upState.searchQuery.trim().toLowerCase());
    const filtered = idxList.filter((entry) => {
      const q = entry.q;
      if (upState.searchTopic !== 'all' && q.topic !== upState.searchTopic) return false;
      if (upState.searchType !== 'all' && q.type !== upState.searchType) return false;
      if (upState.searchLevel !== 'all' && q.level !== upState.searchLevel) return false;
      if (upState.searchOnly2025 && !q.is2025Update) return false;
      if (qNorm && !entry.hayNoAccent.includes(qNorm)) return false;
      return true;
    });
    return { idxList, qNorm, filtered };
  }

  function updateSearchResultsDom(stage) {
    const esc = B().escapeHtml;
    const { idxList, qNorm, filtered } = getFilteredSearchEntries();

    const perPage = 12;
    const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    if (upState.searchPage > totalPages) upState.searchPage = totalPages;
    if (upState.searchPage < 1) upState.searchPage = 1;

    const start = (upState.searchPage - 1) * perPage;
    const pageItems = filtered.slice(start, start + perPage);
    const letters = ['A', 'B', 'C', 'D'];

    const cardsHtml = pageItems.length
      ? pageItems
          .map((entry) => {
            const q = entry.q;
            const typeLabel =
              q.type === 'short' ? 'Trả lời ngắn' : q.type === 'group' ? 'Nhóm ngữ liệu' : '4 lựa chọn';
            let ansBlock = '';
            if (q.type === 'short') {
              const acc = q.acceptedAnswers || [];
              ansBlock = `
                <div class="memory-core-answer" style="margin:8px 0;">
                  <strong>Đáp án chuẩn:</strong> ${esc(q.displayAnswer)}
                  ${acc.length > 1 ? ` <span class="time-hint">(Chấp nhận: ${esc(acc.join(' / '))})</span>` : ''}
                </div>
              `;
            } else {
              ansBlock = `<div class="options-list" style="margin:8px 0;gap:5px;">
                ${(q.options || [])
                  .map(
                    (o, oi) => `
                  <div class="option-item is-readonly ${oi === q.answer ? 'correct' : ''}" style="padding:8px 12px;">
                    <span class="option-letter">${letters[oi]}</span>
                    <span>${esc(o)}</span>
                  </div>`
                  )
                  .join('')}
              </div>`;
            }
            return `
              <div class="review-question-item is-correct">
                <div class="question-meta-row">
                  <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                    <span class="q-number">${esc(q.topic || 'CA4')} • ${esc(typeLabel)} • ${esc(q.level || '')}</span>
                    ${q.is2025Update ? '<span class="badge badge-gold">Cập nhật 2025–2026</span>' : ''}
                  </div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-outline btn-sm" data-speak-qkey="${esc(q._qKey)}">Đọc câu &amp; đáp án</button>
                    <button class="btn btn-outline btn-sm" data-star-q="${esc(q._qKey)}">
                      ${isStarredQuestion(q._qKey) ? '★ Đã lưu Flashcard' : '☆ Lưu Flashcard'}
                    </button>
                  </div>
                </div>
                ${q.passage ? `<div class="review-passage-inline"><strong>${esc(q.groupTitle || 'Ngữ liệu')}:</strong> ${highlightSearchMatch(q.passage, qNorm)}</div>` : ''}
                <p style="margin:6px 0;font-weight:600;">${highlightSearchMatch(q.prompt, qNorm)}</p>
                ${ansBlock}
                <div class="explanation-box"><strong>Giải thích:</strong> ${highlightSearchMatch(q.explanation || '', qNorm)}</div>
              </div>
            `;
          })
          .join('')
      : '<div class="panel" style="text-align:center;">Không tìm thấy câu hỏi nào phù hợp từ khóa.</div>';

    let pagHtml = '';
    if (totalPages > 1) {
      pagHtml = `
        <div class="pagination-bar">
          <button class="page-btn" data-search-page="${upState.searchPage - 1}" ${upState.searchPage === 1 ? 'disabled' : ''}>←</button>
          <span style="font-size:13px;font-weight:600;padding:0 8px;">Trang ${upState.searchPage} / ${totalPages}</span>
          <button class="page-btn" data-search-page="${upState.searchPage + 1}" ${upState.searchPage === totalPages ? 'disabled' : ''}>→</button>
        </div>
      `;
    }

    const metaEl = $('hub-search-meta');
    if (metaEl) metaEl.innerHTML = `Tìm thấy <strong>${filtered.length}</strong> / ${idxList.length} câu hỏi`;
    const resEl = $('hub-search-results');
    if (resEl) resEl.innerHTML = cardsHtml + pagHtml;
  }

  function renderSearchTab(stage) {
    const esc = B().escapeHtml;
    const hasShell = Boolean($('hub-search-input') && $('hub-search-results'));
    if (!hasShell) {
      stage.innerHTML = `
        <div class="exam-toolbar-500">
          <div class="search-code-group" style="width:100%;">
            <input type="text" id="hub-search-input" class="exam-search-input" value="${esc(upState.searchQuery)}" placeholder="Tra cứu nhanh từ khóa, số hiệu văn bản (vd: 203/2025, NQ 66, giả định, 34 tỉnh)..." />
            <select id="hub-search-topic" class="exam-search-input" style="max-width:170px;flex:0 0 auto;">
              <option value="all" ${upState.searchTopic === 'all' ? 'selected' : ''}>Mọi chuyên đề</option>
              <option value="Nhà nước học" ${upState.searchTopic === 'Nhà nước học' ? 'selected' : ''}>Nhà nước học</option>
              <option value="Pháp luật học" ${upState.searchTopic === 'Pháp luật học' ? 'selected' : ''}>Pháp luật học</option>
            </select>
            <select id="hub-search-type" class="exam-search-input" style="max-width:165px;flex:0 0 auto;">
              <option value="all" ${upState.searchType === 'all' ? 'selected' : ''}>Mọi dạng câu</option>
              <option value="single" ${upState.searchType === 'single' ? 'selected' : ''}>4 lựa chọn</option>
              <option value="group" ${upState.searchType === 'group' ? 'selected' : ''}>Nhóm ngữ liệu</option>
              <option value="short" ${upState.searchType === 'short' ? 'selected' : ''}>Trả lời ngắn</option>
            </select>
            <select id="hub-search-level" class="exam-search-input" style="max-width:155px;flex:0 0 auto;">
              <option value="all" ${upState.searchLevel === 'all' ? 'selected' : ''}>Mọi mức độ</option>
              <option value="Nhận biết" ${upState.searchLevel === 'Nhận biết' ? 'selected' : ''}>Nhận biết</option>
              <option value="Thông hiểu" ${upState.searchLevel === 'Thông hiểu' ? 'selected' : ''}>Thông hiểu</option>
              <option value="Vận dụng" ${upState.searchLevel === 'Vận dụng' ? 'selected' : ''}>Vận dụng</option>
            </select>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;width:100%;gap:10px;flex-wrap:wrap;">
            <label style="display:flex;align-items:center;gap:6px;font-size:13.5px;font-weight:600;cursor:pointer;">
              <input type="checkbox" id="hub-search-2025" ${upState.searchOnly2025 ? 'checked' : ''} />
              Chỉ lọc câu cập nhật pháp luật 2025–2026
            </label>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <button type="button" id="btn-search-reset-filters" class="btn btn-outline btn-sm">↺ Xóa bộ lọc</button>
              <button type="button" id="btn-search-print" class="btn btn-outline btn-sm no-print">In phiếu ôn</button>
              <button type="button" id="btn-search-launch-quiz" class="btn btn-secondary btn-sm">Luyện nhanh kết quả (≤30 câu)</button>
              <span id="hub-search-meta" class="exam-filter-meta"></span>
            </div>
          </div>
        </div>
        <div id="hub-search-results"></div>
      `;

      const inp = $('hub-search-input');
      if (inp) {
        let t = null;
        inp.addEventListener('input', (e) => {
          upState.searchQuery = e.target.value;
          upState.searchPage = 1;
          if (t) clearTimeout(t);
          t = setTimeout(() => {
            updateSearchResultsDom(stage);
          }, 70);
        });
      }
      const bindSel = (id, key) => {
        const el = $(id);
        if (el) {
          el.addEventListener('change', (e) => {
            upState[key] = key === 'searchOnly2025' ? e.target.checked : e.target.value;
            upState.searchPage = 1;
            updateSearchResultsDom(stage);
          });
        }
      };
      bindSel('hub-search-topic', 'searchTopic');
      bindSel('hub-search-type', 'searchType');
      bindSel('hub-search-level', 'searchLevel');
      bindSel('hub-search-2025', 'searchOnly2025');
    }

    updateSearchResultsDom(stage);
  }

  // ==================== ANALYTICS DASHBOARD (INLINE SVG + MASTERY) ====================
  function buildScoreSvgChart(historyList) {
    const recent = historyList.slice(0, 14).reverse();
    if (!recent.length) {
      return '<p style="color:var(--ui-text-muted);font-size:13.5px;margin:10px 0;">Hãy hoàn thành ít nhất 1 bài thi (đầy đủ hoặc thi nhanh) để hệ thống vẽ biểu đồ tiến bộ điểm số.</p>';
    }
    const w = 560;
    const h = 210;
    const padL = 38;
    const padR = 18;
    const padT = 18;
    const padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const pts = recent.map((item, idx) => {
      const score = Math.max(0, Math.min(70, Number(item.mcqScore) || 0));
      const x = recent.length === 1 ? padL + plotW / 2 : padL + (idx / (recent.length - 1)) * plotW;
      const y = padT + plotH - (score / 70) * plotH;
      return { x, y, score, label: item.examCode || '#' + (idx + 1) };
    });

    const polyPoints = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaPoints = `${pts[0].x.toFixed(1)},${padT + plotH} ${polyPoints} ${pts[pts.length - 1].x.toFixed(1)},${padT + plotH}`;

    const gridLines = [0, 35, 50, 70]
      .map((val) => {
        const y = padT + plotH - (val / 70) * plotH;
        return `
          <line class="ca4-svg-grid" x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke-dasharray="3,3" stroke-width="1"/>
          <text class="ca4-svg-axis-label" x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10.5">${val}đ</text>
        `;
      })
      .join('');

    const dots = pts
      .map(
        (p) => `
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="#dc2626" stroke="#fff" stroke-width="1.8"/>
      <text class="ca4-svg-val" x="${p.x.toFixed(1)}" y="${(p.y - 9).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700">${p.score.toFixed(1)}</text>
      <text class="ca4-svg-axis-label" x="${p.x.toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="9.5">${B().escapeHtml(p.label.slice(0, 8))}</text>
    `
      )
      .join('');

    return `
      <div class="svg-chart-wrap">
        <svg viewBox="0 0 ${w} ${h}" style="width:100%;max-width:${w}px;height:auto;display:block;">
          <defs>
            <linearGradient id="ca4AreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.28"/>
              <stop offset="100%" stop-color="#3b82f6" stop-opacity="0.02"/>
            </linearGradient>
          </defs>
          ${gridLines}
          ${pts.length > 1 ? `<polygon points="${areaPoints}" fill="url(#ca4AreaGrad)"/><polyline class="ca4-svg-line" fill="none" stroke-width="2.5" points="${polyPoints}"/>` : ''}
          ${dots}
        </svg>
      </div>
    `;
  }

  function renderAnalyticsTab(stage) {
    const history = B().getHistory();
    const byType = {
      single: { label: 'Dạng 1: 4 lựa chọn (1–48)', correct: 0, total: 0 },
      group: { label: 'Dạng 2: Nhóm ngữ liệu (49–54)', correct: 0, total: 0 },
      short: { label: 'Dạng 3: Trả lời ngắn (55–60)', correct: 0, total: 0 }
    };
    const byLevel = {
      'Nhận biết': { label: 'Nhận biết (20%)', correct: 0, total: 0 },
      'Thông hiểu': { label: 'Thông hiểu (30%)', correct: 0, total: 0 },
      'Vận dụng': { label: 'Vận dụng (50%)', correct: 0, total: 0 }
    };
    const byTopic = {};

    history.forEach((h) => {
      if (h.byType) {
        Object.keys(byType).forEach((k) => {
          if (h.byType[k]) {
            byType[k].correct += h.byType[k].correct || 0;
            byType[k].total += h.byType[k].total || 0;
          }
        });
      }
      if (h.byLevel) {
        Object.keys(byLevel).forEach((k) => {
          if (h.byLevel[k]) {
            byLevel[k].correct += h.byLevel[k].correct || 0;
            byLevel[k].total += h.byLevel[k].total || 0;
          }
        });
      }
      if (h.byTopic && typeof h.byTopic === 'object') {
        Object.keys(h.byTopic).forEach((tk) => {
          const stat = h.byTopic[tk];
          if (!stat) return;
          if (!byTopic[tk]) byTopic[tk] = { label: tk, correct: 0, total: 0 };
          byTopic[tk].correct += stat.correct || 0;
          byTopic[tk].total += stat.total || 0;
        });
      }
    });

    const renderBars = (obj) =>
      Object.values(obj)
        .map((r) => {
          const pct = r.total ? Math.round((r.correct / r.total) * 100) : 0;
          const color = pct >= 80 ? '#059669' : pct >= 60 ? '#f59e0b' : '#dc2626';
          return `
            <div class="mastery-row">
              <div class="mastery-row-head">
                <span>${r.label}</span>
                <span>${r.total ? `${r.correct}/${r.total} (${pct}%)` : 'Chưa có dữ liệu'}</span>
              </div>
              <div class="mastery-track">
                <div class="mastery-fill" style="width:${pct}%;background:${color};"></div>
              </div>
            </div>
          `;
        })
        .join('');

    // Weak-area recommendation
    const candidates = Object.values(byType)
      .concat(Object.values(byLevel))
      .filter((r) => r.total > 0)
      .map((r) => ({ label: r.label, pct: Math.round((r.correct / r.total) * 100), total: r.total }))
      .sort((a, b) => a.pct - b.pct);

    const mistakeCnt = getMistakeStats().unresolvedCount;
    let recHtml = '<p style="margin:0;">Hãy làm 1 đề thi thử hoặc luyện chuyên đề để hệ thống chẩn đoán điểm yếu chi tiết cho bạn.</p>';
    if (candidates.length) {
      const weakest = candidates[0];
      recHtml = `
        <p style="margin:0 0 10px;">
          Phần có tỷ lệ chính xác thấp nhất hiện tại là <strong>${weakest.label}</strong> (<strong>${weakest.pct}%</strong>).
          ${mistakeCnt > 0 ? ` Bạn đang có <strong>${mistakeCnt} câu sai</strong> chưa khắc phục trong Kho câu sai.` : ''}
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${mistakeCnt > 0 ? '<button class="btn btn-primary btn-sm" id="btn-ana-drill-mistakes">Luyện lại câu sai ngay</button>' : ''}
          <button class="btn btn-outline btn-sm" data-view="topic-practice">Vào luyện theo Chuyên đề</button>
          <button class="btn btn-outline btn-sm" id="btn-ana-quick-exam">Thi nhanh cải thiện tốc độ</button>
        </div>
      `;
    }

    const fcProgMap = getFlashcardProgressMap();
    const totalFcMastered = Object.keys(fcProgMap).filter((k) => getFlashcardEntry(fcProgMap, k).status === 'mastered').length;
    const savedEssays = B().getSavedEssaysList();
    const qualifiedEssays = savedEssays.filter((e) => e.wordCount >= 500).length;
    const bestMcqScore = history.length ? history.reduce((mx, h) => Math.max(mx, Number(h.mcqScore) || 0), 0) : 0;
    const avgAllMcq = history.length ? history.reduce((s, h) => s + (Number(h.mcqScore) || 0), 0) / history.length : 0;
    const totalStudyMin = history.reduce((s, h) => s + (Number(h.elapsedMinutes) || 0), 0);
    const scoreDelta = history.length >= 2 ? (Number(history[0].mcqScore) || 0) - (Number(history[1].mcqScore) || 0) : null;
    const deltaText = scoreDelta === null ? '' : ` • So với lần trước: ${scoreDelta >= 0 ? '+' : ''}${scoreDelta.toFixed(2)}đ`;
    const starredCount = Object.keys(getStarredMap()).length;
    const seenSet = getSeenQuestionPromptsSet();
    const repDj = window.CA4_UNIQUENESS_REPORT || {};
    const totalUniqueBank = repDj.uniqueGlobalQuestions || (allQuestionsCache ? allQuestionsCache.length : 3116);
    const seenBankCnt = Math.min(totalUniqueBank, seenSet.size);
    const seenPct = totalUniqueBank ? Math.round((seenBankCnt / totalUniqueBank) * 100) : 0;
    const djExamsCnt = repDj.disjointExamCount || 0;

    // Projected ĐXT (thang 30) & Readiness Calculation — prefer actual self-graded essay scores if present
    const recentAvgMcq = history.length
      ? history.slice(0, 5).reduce((s, h) => s + (Number(h.mcqScore) || 0), 0) / Math.min(5, history.length)
      : 0;
    const rubricEntries = history.filter((h) => !h.mcqOnly && h.essayRubric && typeof h.essayRubric.total === 'number');
    const estEssay = rubricEntries.length
      ? rubricEntries.slice(0, 5).reduce((s, h) => s + Number(h.essayRubric.total), 0) / Math.min(5, rubricEntries.length)
      : qualifiedEssays > 0 ? 22.5 : savedEssays.length > 0 ? 17.5 : 18.0;
    const estEssayNote = rubricEntries.length ? `TB ${Math.min(5, rubricEntries.length)} bài tự chấm: ${estEssay.toFixed(1)}đ` : `Ước tính TL: ${estEssay.toFixed(1)}đ`;
    const projectedDxt = history.length ? ((recentAvgMcq + estEssay) * 3) / 10 : 0;
    const readinessPct = Math.min(
      100,
      Math.round(
        (recentAvgMcq / 70) * 55 +
          Math.min(1, totalFcMastered / 150) * 20 +
          Math.min(1, qualifiedEssays / 5) * 15 +
          Math.min(1, history.length / 5) * 10
      )
    );

    // 30-Day Activity Heatmap
    const dailyMap = getDailyMap();
    const heatmapCells = [];
    for (let offset = 29; offset >= 0; offset--) {
      const dt = new Date();
      dt.setDate(dt.getDate() - offset);
      const dk =
        dt.getFullYear() +
        '-' +
        String(dt.getMonth() + 1).padStart(2, '0') +
        '-' +
        String(dt.getDate()).padStart(2, '0');
      const rec = dailyMap[dk];
      const pts = rec ? (rec.mcq || 0) + (rec.flashcard || 0) + (rec.essay || 0) * 5 : 0;
      const lvl = pts >= 40 ? 4 : pts >= 20 ? 3 : pts >= 8 ? 2 : pts > 0 ? 1 : 0;
      heatmapCells.push(`<div class="heat-cell lvl-${lvl}" title="${dk}: ${pts} hoạt động"></div>`);
    }

    stage.innerHTML = `
      <div class="study-stats-strip">
        <div class="study-stat-card">
          <span>Tổng lượt thi đã nộp</span>
          <strong>${history.length} lượt</strong>
          <small>Tính cả thi chuẩn &amp; thi nhanh</small>
        </div>
        <div class="study-stat-card is-crimson">
          <span>Câu sai chưa khắc phục</span>
          <strong>${mistakeCnt} câu</strong>
          <small>Tổng hợp toàn hệ thống</small>
        </div>
        <div class="study-stat-card is-emerald">
          <span>Flashcard đã thuộc</span>
          <strong>${totalFcMastered} thẻ</strong>
          <small>Ôn tập ngắt quãng</small>
        </div>
        <div class="study-stat-card is-gold">
          <span>Dự báo ĐXT (thang 30)</span>
          <strong>${history.length ? projectedDxt.toFixed(2) + 'đ' : '—'}</strong>
          <small>${estEssayNote} • Sẵn sàng: ${readinessPct}% • TL ≥500 chữ: ${qualifiedEssays}/${savedEssays.length}</small>
        </div>
      </div>

      <div class="analytics-grid">
        <div class="panel">
          <h3 style="margin-top:0;">Biểu đồ điểm Trắc nghiệm (Thang 70đ)</h3>
          ${buildScoreSvgChart(history)}
          <div style="margin-top:14px;padding-top:12px;border-top:1px dashed var(--slate-200);">
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;margin-bottom:8px;">
              <strong>Tần suất ôn luyện 30 ngày gần nhất</strong>
              <span class="time-hint">Ít → Nhiều</span>
            </div>
            <div class="heatmap-grid">${heatmapCells.join('')}</div>
          </div>
        </div>
        <div class="panel">
          <h3 style="margin-top:0;">Tỷ lệ đúng theo Dạng thức &amp; Mức độ</h3>
          ${renderBars(byType)}
          <hr style="border:none;border-top:1px solid var(--slate-200);margin:14px 0;"/>
          ${renderBars(byLevel)}
          ${Object.keys(byTopic).length ? `<hr style="border:none;border-top:1px solid var(--slate-200);margin:14px 0;"/><h4 style="margin:0 0 8px;">Theo Chuyên đề</h4><div class="topic-mastery-grid">${renderBars(byTopic)}</div>` : ''}
        </div>
      </div>

      <div class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
          <h3 style="margin:0;">Đề xuất lộ trình ôn tập ưu tiên</h3>
          <button type="button" class="btn btn-outline btn-sm no-print" id="btn-ana-print">In báo cáo phân tích</button>
        </div>
        <p style="margin:0 0 10px;font-size:13px;color:var(--ui-text-secondary);">
          <strong>Điểm TN cao nhất:</strong> ${history.length ? bestMcqScore.toFixed(2) + '/70' : '—'} •
          <strong>TB toàn bộ:</strong> ${history.length ? avgAllMcq.toFixed(2) + '/70' : '—'} •
          <strong>Tổng thời gian thi:</strong> ${totalStudyMin} phút •
          <strong>Thẻ đã lưu:</strong> ${starredCount} câu${deltaText}
        </p>
        <div class="info-notice-box" style="margin:0 0 12px;font-size:13px;">
          <strong>Kiểm chứng chống trùng lặp:</strong>
          <strong>${(window.CA4_OFFICIAL_REF_2026 ? 1 : 0) + djExamsCnt} đề chuẩn 0% trùng</strong> (Đề 6/2026 + ${djExamsCnt} đề CA4-NT = ${((window.CA4_OFFICIAL_REF_2026 ? 1 : 0) + djExamsCnt) * 60} câu — <strong>0 câu trùng</strong>) •
          <strong>3 Dạng thức TN</strong> (${totalUniqueBank} câu — <strong>0 câu trùng</strong>) •
          <strong>800 đề Tự luận</strong> riêng biệt •
          Bạn đã gặp <strong>${seenBankCnt}/${totalUniqueBank}</strong> câu duy nhất (${seenPct}% ngân hàng).
        </div>
        ${recHtml}
      </div>
    `;
  }

  // ==================== FAST-MEMORY CHEAT SHEET & ACTIVE RECALL (v20261231-3) ====================
  const STORAGE_CHEATSHEET_MASTERED_KEY = 'ca4_cheatsheet_mastered_v1';

  const FAST_MEMORY_ITEMS = [
    // --- Mốc số & Tuổi pháp lý ---
    { id: 'n1', cat: 'numbers', tag: 'Hiến pháp Đ.27', q: 'Tuổi bầu cử / ứng cử ĐBQH, HĐND?', a: 'Đủ 18 tuổi bầu cử • Đủ 21 tuổi ứng cử', tip: 'Mẹo: 18 cầm phiếu – 21 tranh cử' },
    { id: 'n2', cat: 'numbers', tag: 'Hiến pháp Đ.71, 87', q: 'Nhiệm kỳ Quốc hội, Chủ tịch nước, Chánh án TANDTC, Viện trưởng VKSNDTC?', a: '5 năm (theo nhiệm kỳ Quốc hội)', tip: 'Đồng bộ trọn chu kỳ 5 năm' },
    { id: 'n3', cat: 'numbers', tag: 'BLHS Đ.12', q: 'Độ tuổi chịu trách nhiệm hình sự (TNHS)?', a: 'Đủ 16 tuổi: mọi tội • Đủ 14 đến dưới 16: tội rất/đặc biệt nghiêm trọng thuộc danh mục K2 Đ.12', tip: 'Nhớ: Trộm cắp 85tr (K2 Đ.173) = nghiêm trọng → 15t chưa chịu TNHS!' },
    { id: 'n4', cat: 'numbers', tag: 'XLVPHC Đ.5', q: 'Độ tuổi bị xử phạt vi phạm hành chính?', a: 'Đủ 16 tuổi: mọi VPHC • Đủ 14 đến dưới 16: VPHC do cố ý', tip: 'Mức phạt tiền 14–18t ≤ 1/2 người lớn' },
    { id: 'n5', cat: 'numbers', tag: 'NQ 202/2025/QH15', q: 'Số đơn vị hành chính cấp tỉnh sau sắp xếp 2025?', a: '34 đơn vị (28 tỉnh + 6 TP trực thuộc TW)', tip: '52 tỉnh cũ sáp nhập thành 23 mới + 11 giữ nguyên = 34' },
    { id: 'n6', cat: 'numbers', tag: 'CQĐP 72/2025', q: 'Mô hình chính quyền địa phương từ 01/7/2025?', a: '2 cấp: Cấp tỉnh & Cấp xã (bỏ cấp huyện)', tip: 'Hiệu lực 01/7/2025 cùng NQ 203/2025/QH15' },
    { id: 'n7', cat: 'numbers', tag: 'CAND & TAND 2025', q: 'Số cấp tổ chức của CAND (từ 01/3/2025) và TAND (từ 01/7/2025)?', a: 'Đều 3 cấp: CAND (Bộ – Tỉnh – Xã) • TAND (Tối cao – Tỉnh – Khu vực)', tip: '355 TAND khu vực thay TAND cấp huyện; bỏ TAND cấp cao' },
    { id: 'n8', cat: 'numbers', tag: 'Chính phủ 2025', q: 'Cơ cấu Chính phủ sau tinh gọn đầu năm 2025?', a: '14 Bộ + 3 cơ quan ngang Bộ (= 17 đầu mối)', tip: 'Giảm từ 22 đầu mối xuống còn 17' },
    { id: 'n9', cat: 'numbers', tag: 'VBQPPL 64/2025', q: 'Các điều luật vàng trong Luật Ban hành VBQPPL 64/2025/QH15?', a: 'Đ.4: Hệ thống VBQPPL • Đ.5: Nguyên tắc • Đ.53: 45 ngày • Đ.55: Hồi tố • Đ.58: Áp dụng', tip: 'Luật 2025 KHÔNG còn điều "hành vi bị nghiêm cấm" riêng!' },
    { id: 'n10', cat: 'numbers', tag: 'Luật Cư trú 2020', q: 'Khi nào phải đăng ký tạm trú & thời hạn tối đa?', a: 'Ở ngoài xã thường trú ≥ 30 ngày • Tối đa 2 năm/lần', tip: 'Dưới 30 ngày chỉ thông báo lưu trú (Đ.30)' },
    { id: 'n11', cat: 'numbers', tag: 'Luật Căn cước 2023', q: 'Các mốc tuổi bắt buộc cấp đổi Thẻ Căn cước?', a: 'Đủ 14 – 25 – 40 – 60 tuổi', tip: 'Cấp trước hạn 2 năm có giá trị suốt đời sau 60 tuổi' },
    { id: 'n12', cat: 'numbers', tag: 'Luật XNC & TTATGT', q: 'Thời hạn hộ chiếu phổ thông & điểm GPLX mỗi năm?', a: 'Hộ chiếu: 10 năm (≥14t), 5 năm (<14t) • GPLX: 12 điểm/năm', tip: 'Hết 12 điểm chờ ≥ 6 tháng thi phục hồi' },
    { id: 'n13', cat: 'numbers', tag: 'BLTTHS & Khiếu nại', q: 'Thời hạn kháng cáo HS sơ thẩm & khiếu nại lần đầu?', a: 'Kháng cáo HS: 15 ngày • Khiếu nại hành chính: 90 ngày', tip: 'Ngắn hạn Tòa (15) – dài hạn Hành chính (90)' },
    { id: 'n14', cat: 'numbers', tag: 'NQ 27 & NQ 66', q: 'Số đặc trưng NQ 27-NQ/TW (2022) & yêu cầu NQ 66-NQ/TW (30/4/2025)?', a: 'NQ 27: 8 đặc trưng • NQ 66: 7 yêu cầu (DC-CB-ĐB-TN-CK-MB-KT)', tip: 'Dân chủ, công bằng, đồng bộ, thống nhất, công khai, minh bạch, khả thi' },
    { id: 'n15', cat: 'numbers', tag: 'ĐH XIV', q: 'Mục tiêu 2030 và tầm nhìn 2045 của Việt Nam?', a: '2030: đang phát triển, thu nhập TB cao • 2045: phát triển, thu nhập cao', tip: '2030 = 100 năm Đảng • 2045 = 100 năm nước' },
    { id: 'n16', cat: 'numbers', tag: 'BLDS Đ.292 & BMNN', q: 'Số biện pháp bảo đảm nghĩa vụ & số độ mật bí mật nhà nước?', a: 'BLDS: 9 biện pháp bảo đảm • BMNN: 3 độ mật (Tuyệt – Tối – Mật)', tip: '3 độ mật xếp từ cao xuống thấp' },
    // --- Cặp khái niệm dễ nhầm ---
    { id: 'c1', cat: 'compare', tag: 'Thực hiện PL', q: 'Tuân thủ vs Thi hành vs Sử dụng vs Áp dụng pháp luật?', a: 'Tuân = KHÔNG làm điều cấm • Thi = LÀM nghĩa vụ bắt buộc • Sử = QUYỀN tự chọn • Áp = Cơ quan có thẩm quyền ra quyết định cá biệt', tip: 'Mẹo: Không – Bắt – Chọn – Quyền lực' },
    { id: 'c2', cat: 'compare', tag: 'Lỗi cố ý (BLHS Đ.10)', q: 'Cố ý trực tiếp vs Cố ý gián tiếp?', a: 'Trực tiếp: MONG MUỐN hậu quả xảy ra • Gián tiếp: không mong muốn nhưng CÓ Ý THỨC ĐỂ MẶC', tip: 'Bắn thẳng = trực tiếp • Giăng bẫy điện = gián tiếp' },
    { id: 'c3', cat: 'compare', tag: 'Lỗi vô ý (BLHS Đ.11)', q: 'Vô ý vì quá tự tin vs Vô ý do cẩu thả?', a: 'Quá tự tin: THẤY TRƯỚC nhưng tin tránh được • Cẩu thả: KHÔNG THẤY TRƯỚC dù phải thấy trước', tip: 'Tài xế phóng nhanh (thấy) vs Y tá không đọc nhãn (quên)' },
    { id: 'c4', cat: 'compare', tag: 'BLHS Đ.22 & 23', q: 'Phòng vệ chính đáng vs Tình thế cấp thiết?', a: 'PVCD: gây thiệt hại cho CHÍNH kẻ tấn công • TTCT: gây thiệt hại NHỎ HƠN cho bên thứ ba để cứu lợi ích lớn hơn', tip: 'PVCD đánh kẻ cướp • TTCT phá tường cứu cháy' },
    { id: 'c5', cat: 'compare', tag: 'Hiến pháp Đ.70, 88', q: 'Đại xá vs Đặc xá?', a: 'Đại xá: Quốc hội quyết định (miễn TNHS/xóa án diện rộng) • Đặc xá: Chủ tịch nước quyết định (tha tù trước hạn cá biệt)', tip: 'Đại = Quốc hội (lớn) • Đặc = Chủ tịch nước' },
    { id: 'c6', cat: 'compare', tag: 'Hiến pháp Đ.69, 94', q: 'Quốc hội vs Chính phủ?', a: 'Quốc hội: quyền lực NN cao nhất (lập hiến/lập pháp) • Chính phủ: hành chính NN cao nhất (hành pháp)', tip: 'Đừng nhầm chữ "quyền lực" với "hành chính"!' },
    { id: 'c7', cat: 'compare', tag: 'CQĐP', q: 'HĐND vs UBND?', a: 'HĐND: cơ quan QUYỀN LỰC ở địa phương (dân bầu) • UBND: cơ quan CHẤP HÀNH & hành chính ở địa phương (HĐND bầu)', tip: 'Hội = quyền lực quyết nghị • Ủy = hành chính thực thi' },
    { id: 'c8', cat: 'compare', tag: 'Chủ thể QHPL', q: 'Năng lực pháp luật vs Năng lực hành vi cá nhân?', a: 'NLPL: có TỪ KHI SINH RA đến khi chết • NLHV: tự mình thực hiện quyền/nghĩa vụ (đầy đủ từ đủ 18t)', tip: 'Trẻ sơ sinh có NLPL nhưng chưa có NLHV' },
    { id: 'c9', cat: 'compare', tag: 'Hệ thống hóa PL', q: 'Tập hợp hóa vs Pháp điển hóa?', a: 'Tập hợp hóa: gom sắp xếp, KHÔNG đổi nội dung/hiệu lực • Pháp điển hóa: cơ quan NN tạo VB mới/Bộ pháp điển', tip: 'Sách tuyển tập = tập hợp • Bộ luật mới = pháp điển' },
    { id: 'c10', cat: 'compare', tag: 'Cơ cấu PL', q: 'Quy phạm PL vs Điều luật?', a: 'QPPL = NỘI DUNG (tế bào) • Điều luật = HÌNH THỨC thể hiện (1 điều chứa nhiều QPPL hoặc ngược lại)', tip: 'Không bao giờ đồng nhất 1 điều = 1 QPPL' },
    { id: 'c11', cat: 'compare', tag: 'Ý thức PL', q: 'Tâm lý PL vs Hệ tư tưởng PL?', a: 'Tâm lý PL: cảm xúc, thói quen, tự phát, chưa hệ thống • Hệ tư tưởng PL: học thuyết, khoa học, hệ thống sâu sắc', tip: 'Cảm tính (tâm lý) ↔ Lý tính (tư tưởng)' },
    { id: 'c12', cat: 'compare', tag: 'Quyền hiến định', q: 'Khiếu nại vs Tố cáo?', a: 'Khiếu nại: bảo vệ quyền lợi CỦA CHÍNH MÌNH • Tố cáo: báo vi phạm vì lợi ích NN/cộng đồng/người khác', tip: 'Bị phạt sai → khiếu nại • Thấy tham nhũng → tố cáo' },
    // --- Câu thần chú & Mẹo khoanh nhanh 3 giây ---
    { id: 'm1', cat: 'mnemonics', tag: 'Mẹo 3 giây', q: 'Thứ tự ưu tiên nguồn trong tranh chấp dân sự (BLDS Đ.5, 6)?', a: 'Thỏa thuận → Pháp luật → Tập quán → Tương tự PL → Nguyên tắc cơ bản, Án lệ, Lẽ công bằng', tip: 'Thần chú: "Thỏa – Luật – Tập – Tương – Án/Lẽ"' },
    { id: 'm2', cat: 'mnemonics', tag: 'Mẹo 3 giây', q: 'Thứ bậc VBQPPL & xử lý xung đột (Luật 64/2025 Đ.58)?', a: 'Hiến pháp > Luật/NQ QH > Pháp lệnh/NQ UBTVQH > Nghị định/NQ CP > Thông tư | Cùng cấp cùng cơ quan → dùng văn bản SAU', tip: 'Khác cấp → CAO hơn • Cùng cấp → BAN HÀNH SAU' },
    { id: 'm3', cat: 'mnemonics', tag: 'Mẹo 3 giây', q: '3 yếu tố cấu thành Hình thức Nhà nước?', a: 'Hình thức chính thể + Hình thức cấu trúc + Chế độ chính trị', tip: 'Thần chú: "Thể – Trúc – Chế"' },
    { id: 'm4', cat: 'mnemonics', tag: 'Mẹo 3 giây', q: '4 kiểu nhà nước lịch sử (Mác – Lênin)?', a: 'Chủ nô → Phong kiến → Tư sản → Xã hội chủ nghĩa', tip: 'Xã hội nguyên thủy CHƯA có nhà nước!' },
    { id: 'm5', cat: 'mnemonics', tag: 'Mẹo 3 giây', q: '5 dấu hiệu đặc trưng của Nhà nước?', a: 'Quyền lực công đặc biệt • Lãnh thổ • Chủ quyền • Pháp luật • Thu thuế bắt buộc', tip: 'Thần chú: "Quyền – Thổ – Chủ – Luật – Thuế"' },
    { id: 'm6', cat: 'mnemonics', tag: 'Mẹo 3 giây', q: 'Cấu thành 4 mặt của Vi phạm pháp luật?', a: 'Khách quan (hành vi, hậu quả, nhân quả) • Chủ quan (lỗi, động cơ, mục đích) • Chủ thể • Khách thể', tip: 'Lỗi nằm ở CHỦ QUAN — đừng nhầm sang khách quan!' },
    { id: 'm7', cat: 'mnemonics', tag: 'Mẹo 3 giây', q: 'Loại trừ đáp án nhiễu kinh điển trong đề CA4?', a: 'Gặp từ cực đoan: "tam quyền phân lập", "phân chia đối trọng", "hoàn toàn tùy nghi", "công văn là VBQPPL" → THƯỜNG SAI', tip: 'VN là quyền lực THỐNG NHẤT (phân công, phối hợp, kiểm soát)' },
    { id: 'm8', cat: 'mnemonics', tag: 'Mẹo 3 giây', q: 'Công thức tính Điểm xét tuyển VB2 CAND (CA4)?', a: 'ĐXT = (BTBCA × 3 / 10) + Điểm cộng (ưu tiên KV/ĐT + thưởng)', tip: 'BTBCA thang 100 = 30đ Tự luận (≥500 từ) + 70đ TN (60 câu)' }
  ];

  function getCheatMasteredMap() {
    return readJsonStorage(STORAGE_CHEATSHEET_MASTERED_KEY, {}) || {};
  }

  function buildFcHintText(q, coreAns, anchors) {
    if (q.type === 'short') {
      const words = String(coreAns || '').trim().split(/\s+/).filter(Boolean);
      const clue = words.length > 1
        ? `Bắt đầu bằng "${words[0]}..." (gồm ${words.length} từ)`
        : `Độ dài ${String(coreAns || '').length} ký tự, bắt đầu bằng "${String(coreAns || '').charAt(0)}"`;
      return anchors.length ? `${clue} • Neo: ${anchors.slice(0, 2).join(', ')}` : clue;
    }
    if (anchors.length) return `Từ khóa neo: ${anchors.slice(0, 3).join(' • ')}`;
    const txt = String(q.explanation || '').trim();
    return txt ? txt.split(/[.;]/)[0].slice(0, 110) + '…' : 'Hãy nhớ lại khái niệm cốt lõi trước khi lật thẻ.';
  }

  function updateCheatSheetDom(stage) {
    if (!stage) return;
    const esc = B().escapeHtml;
    const masteredMap = getCheatMasteredMap();
    const totalAll = FAST_MEMORY_ITEMS.length;
    const masteredTotal = FAST_MEMORY_ITEMS.filter((it) => Boolean(masteredMap[it.id])).length;
    const pct = totalAll ? Math.round((masteredTotal / totalAll) * 100) : 0;

    const qNorm = B().stripVietnameseAccents((upState.csQuery || '').trim().toLowerCase());
    const filtered = FAST_MEMORY_ITEMS.filter((it) => {
      if (upState.csCat === 'unlearned' && masteredMap[it.id]) return false;
      if (upState.csCat !== 'all' && upState.csCat !== 'unlearned' && it.cat !== upState.csCat) return false;
      if (!qNorm) return true;
      return B().stripVietnameseAccents(`${it.tag} ${it.q} ${it.a} ${it.tip}`.toLowerCase()).includes(qNorm);
    });

    const catCounts = {
      all: totalAll,
      numbers: FAST_MEMORY_ITEMS.filter((i) => i.cat === 'numbers').length,
      compare: FAST_MEMORY_ITEMS.filter((i) => i.cat === 'compare').length,
      mnemonics: FAST_MEMORY_ITEMS.filter((i) => i.cat === 'mnemonics').length,
      unlearned: totalAll - masteredTotal
    };

    const summaryEl = $('cs-summary-line');
    if (summaryEl) {
      summaryEl.innerHTML = `Tổng hợp cô đọng <strong>${totalAll} kiến thức vàng</strong> hay ra nhất trong đề CA4 • Đã thuộc: <strong>${masteredTotal}/${totalAll}</strong> (${pct}%).`;
    }

    const blindBtn = $('btn-cs-blind-toggle');
    if (blindBtn) {
      blindBtn.textContent = upState.csBlind ? 'Hiện lại tất cả đáp án' : 'Che đáp án (Tự nhẩm)';
      blindBtn.classList.toggle('btn-primary', Boolean(upState.csBlind));
      blindBtn.classList.toggle('btn-outline', !upState.csBlind);
    }

    const catLabels = {
      all: `Tất cả (${catCounts.all})`,
      numbers: `Mốc số (${catCounts.numbers})`,
      compare: `So sánh dễ nhầm (${catCounts.compare})`,
      mnemonics: `Thần chú (${catCounts.mnemonics})`,
      unlearned: `Chưa thuộc (${catCounts.unlearned})`
    };
    stage.querySelectorAll('[data-cs-cat]').forEach((btn) => {
      const cat = btn.dataset.csCat || 'all';
      btn.classList.toggle('active', upState.csCat === cat);
      if (catLabels[cat]) btn.textContent = catLabels[cat];
    });

    const progWrap = $('cs-progress-wrap');
    if (progWrap) progWrap.title = `Tiến độ thuộc lòng (${pct}%)`;
    const progFill = $('cs-progress-fill');
    if (progFill) progFill.style.width = `${pct}%`;

    const gridEl = $('cs-grid');
    if (!gridEl) return;
    gridEl.innerHTML = filtered.length
      ? filtered
          .map((it) => {
            const isMastered = Boolean(masteredMap[it.id]);
            const isMasked = upState.csBlind && !upState.csRevealed[it.id];
            return `
              <article class="cs-card ${isMastered ? 'is-mastered' : ''}">
                <div class="cs-card-head">
                  <span class="badge ${it.cat === 'numbers' ? 'badge-gold' : it.cat === 'compare' ? 'badge-navy' : 'badge-crimson'}">${esc(it.tag)}</span>
                  <button type="button" class="cs-master-btn ${isMastered ? 'is-on' : ''}" data-cs-toggle-master="${esc(it.id)}" aria-label="Đánh dấu đã thuộc">${isMastered ? '✓ Đã thuộc' : '○ Đánh dấu'}</button>
                </div>
                <h3 class="cs-q">${esc(it.q)}</h3>
                <div class="cs-answer-wrap ${isMasked ? 'is-blind' : ''}" data-cs-reveal="${esc(it.id)}" role="button" tabindex="0" title="${isMasked ? 'Chạm để mở đáp án' : ''}">
                  <div class="cs-a">${esc(it.a)}</div>
                  <div class="cs-tip"><strong>Ghi nhớ:</strong> ${esc(it.tip)}</div>
                  ${isMasked ? '<span class="cs-blind-overlay">Chạm để kiểm tra trí nhớ</span>' : ''}
                </div>
              </article>
            `;
          })
          .join('')
      : `<div class="panel" style="grid-column:1/-1;text-align:center;">
          <p style="margin:0 0 10px;">Không có mẹo nhớ nào khớp bộ lọc.</p>
          <button type="button" class="btn btn-outline btn-sm" data-cs-reset-filter="1">Xóa bộ lọc</button>
        </div>`;
  }

  function toggleCheatSheetRevealEl(el) {
    if (!el || !upState.csBlind) return;
    const id = el.dataset.csReveal;
    upState.csRevealed[id] = !upState.csRevealed[id];
    const isMasked = !upState.csRevealed[id];
    el.classList.toggle('is-blind', isMasked);
    el.title = isMasked ? 'Chạm để mở đáp án' : '';
    const existing = el.querySelector('.cs-blind-overlay');
    if (isMasked && !existing) {
      const span = document.createElement('span');
      span.className = 'cs-blind-overlay';
      span.textContent = 'Chạm để kiểm tra trí nhớ';
      el.appendChild(span);
    } else if (!isMasked && existing) {
      existing.remove();
    }
  }

  function renderCheatSheetTab(stage) {
    if (!stage) return;
    const esc = B().escapeHtml;
    const hasShell = Boolean($('cs-search-input') && $('cs-grid'));
    if (!hasShell) {
      stage.innerHTML = `
        <div class="panel" style="margin-bottom:16px;">
          <div class="section-heading" style="margin-bottom:12px;">
            <div>
              <h2 style="margin:0 0 4px;">Bảng Mẹo Nhớ Nhanh &amp; Tự Kiểm Tra (Active Recall)</h2>
              <p id="cs-summary-line" style="margin:0;"></p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" id="btn-cs-blind-toggle" class="btn btn-outline btn-sm"></button>
              <button type="button" id="btn-cs-quick-drill" class="btn btn-secondary btn-sm">Test nhanh 10 câu mốc số</button>
            </div>
          </div>
          <div class="cs-toolbar">
            <input type="search" id="cs-search-input" class="exam-search-input" value="${esc(upState.csQuery)}" placeholder="Tìm nhanh: tuổi, 34 tỉnh, 45 ngày, lỗi, đại xá, NQ 66..." autocomplete="off" />
            <div class="mcq-filter-tabs" style="margin:0;">
              <button type="button" class="filter-tab" data-cs-cat="all"></button>
              <button type="button" class="filter-tab" data-cs-cat="numbers"></button>
              <button type="button" class="filter-tab" data-cs-cat="compare"></button>
              <button type="button" class="filter-tab" data-cs-cat="mnemonics"></button>
              <button type="button" class="filter-tab" data-cs-cat="unlearned"></button>
            </div>
          </div>
          <div id="cs-progress-wrap" class="fc-progress-wrap" style="margin-top:10px;">
            <div id="cs-progress-fill" class="fc-progress-fill" style="width:0%;"></div>
          </div>
        </div>
        <div id="cs-grid" class="cs-grid"></div>
      `;

      const sInp = $('cs-search-input');
      if (sInp) {
        let csTimer = null;
        sInp.addEventListener('input', () => {
          upState.csQuery = sInp.value;
          clearTimeout(csTimer);
          csTimer = setTimeout(() => {
            updateCheatSheetDom(stage);
          }, 90);
        });
      }
    }

    updateCheatSheetDom(stage);
  }

  let fcAutoPlayTimer = null;
  function stopFcAutoPlay() {
    upState.fcAutoPlay = false;
    if (fcAutoPlayTimer) {
      clearTimeout(fcAutoPlayTimer);
      fcAutoPlayTimer = null;
    }
    const btn = $('btn-fc-autoplay');
    if (btn) {
      btn.textContent = 'Tự học';
      btn.classList.remove('btn-danger');
      btn.classList.add('btn-outline');
    }
  }

  function runFcAutoPlayStep() {
    if (!upState.fcAutoPlay) return;
    if (B().state.currentView !== 'smart-hub' || upState.hubTab !== 'flashcards') {
      stopFcAutoPlay();
      return;
    }
    const { filtered } = getFilteredFlashcardItems();
    if (!filtered.length) {
      stopFcAutoPlay();
      return;
    }
    if (upState.fcIdx >= filtered.length) upState.fcIdx = 0;
    const q = filtered[upState.fcIdx];
    upState.fcFlipped = false;
    const cardEl = $('fc-card-el');
    if (cardEl) cardEl.classList.remove('is-flipped');

    // Step 1: speak Question
    speakVietnameseText(buildQuestionSpeechText(q, 'question'), 'Đang tự học — Câu hỏi ' + (upState.fcIdx + 1));
    const waitForSpeechDone = (cb) => {
      const poll = () => {
        if (!upState.fcAutoPlay) return;
        if (!ttsState.active) {
          fcAutoPlayTimer = setTimeout(cb, 2200);
          return;
        }
        fcAutoPlayTimer = setTimeout(poll, 350);
      };
      fcAutoPlayTimer = setTimeout(poll, 500);
    };
    waitForSpeechDone(() => {
      if (!upState.fcAutoPlay) return;
      // Step 2: flip card & speak Answer
      upState.fcFlipped = true;
      const el = $('fc-card-el');
      if (el) el.classList.add('is-flipped');
      speakVietnameseText(buildQuestionSpeechText(q, 'answer'), 'Đáp án — Thẻ ' + (upState.fcIdx + 1));
      const waitAns = () => {
        if (!upState.fcAutoPlay) return;
        if (!ttsState.active) {
          fcAutoPlayTimer = setTimeout(() => {
            if (!upState.fcAutoPlay) return;
            upState.fcIdx = (upState.fcIdx + 1) % filtered.length;
            upState.fcFlipped = false;
            upState.fcShowHint = false;
            renderSmartHub();
            runFcAutoPlayStep();
          }, 1100);
          return;
        }
        fcAutoPlayTimer = setTimeout(waitAns, 350);
      };
      fcAutoPlayTimer = setTimeout(waitAns, 500);
    });
  }

  function renderSmartHub() {
    const tabs = document.querySelectorAll('#smart-hub-tabs [data-hub-tab]');
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.hubTab === upState.hubTab));
    updateMistakeBadges();
    const stage = $('smart-hub-stage');
    if (!stage) return;

    if (upState.hubTab !== 'flashcards' && upState.fcAutoPlay) stopFcAutoPlay();

    if (upState.hubTab === 'mistakes') renderMistakeBankTab(stage);
    else if (upState.hubTab === 'flashcards') renderFlashcardTab(stage);
    else if (upState.hubTab === 'cheatsheet') renderCheatSheetTab(stage);
    else if (upState.hubTab === 'search') renderSearchTab(stage);
    else if (upState.hubTab === 'analytics') renderAnalyticsTab(stage);
  }

  // ==================== SMART ESSAY ANALYZER & SNAPSHOTS ====================
  function extractEssayTopicKeywords(essay) {
    if (!essay) return [];
    const src = [essay.title || '', essay.question || '', (essay.outline || []).join(' ')].join(' ');
    const words = src
      .toLowerCase()
      .replace(/[.,;:!?()"'“”–—/\[\]]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    const freq = new Map();
    for (let i = 0; i < words.length - 1; i++) {
      const w1 = words[i];
      const w2 = words[i + 1];
      const n1 = B().stripVietnameseAccents(w1);
      const n2 = B().stripVietnameseAccents(w2);
      if (VI_STOPWORDS.has(n1) || VI_STOPWORDS.has(n2)) continue;
      if (/^\d+$/.test(n1) || /^\d+$/.test(n2)) continue;
      const bigram = w1 + ' ' + w2;
      freq.set(bigram, (freq.get(bigram) || 0) + 1);
    }
    return Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map((e) => e[0]);
  }

  function analyzeEssayText(text, essay) {
    const clean = String(text || '').trim();
    const words = B().countVietnameseWords(clean);
    const paras = B().countParagraphs(clean);
    const minW = (essay && essay.minWords) || 500;
    const lowerNoAccent = B().stripVietnameseAccents(clean.toLowerCase());

    const hasIntro = paras >= 1 && words >= 40;
    const hasBody = paras >= 2 && words >= 200;
    const nonEmptyLines = clean.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const lastLine = nonEmptyLines.length ? nonEmptyLines[nonEmptyLines.length - 1] : '';
    const hasConclusion =
      paras >= 3 &&
      (/(tom lai|ket luan|nhu vay|tu do|moi chung ta|moi cong dan|khang dinh)/.test(lowerNoAccent) ||
        lastLine.length >= 40);

    const topicKws = extractEssayTopicKeywords(essay);
    const allSuggested = Array.from(new Set(topicKws.concat(CORE_CAND_KEYWORDS))).slice(0, 12);
    const matchedKws = [];
    const missingKws = [];
    allSuggested.forEach((kw) => {
      const kwNoAccent = B().stripVietnameseAccents(kw.toLowerCase());
      if (lowerNoAccent.includes(kwNoAccent)) matchedKws.push(kw);
      else missingKws.push(kw);
    });

    // Repetition detection for content words (length >= 4)
    const tokenCounts = new Map();
    const rawTokens = lowerNoAccent.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
    rawTokens.forEach((tk) => {
      if (tk.length < 3 || VI_STOPWORDS.has(tk)) return;
      tokenCounts.set(tk, (tokenCounts.get(tk) || 0) + 1);
    });
    const repeated = [];
    if (words >= 80) {
      tokenCounts.forEach((cnt, tk) => {
        if (cnt >= 8 && cnt / words > 0.045) {
          repeated.push(`${tk} (${cnt} lần)`);
        }
      });
    }

    // Heuristic score suggestion (clearly informational)
    const lenRatio = Math.min(1, words / minW);
    const structScore = (hasIntro ? 0.5 : 0) + (hasBody ? 0.5 : 0) + (hasConclusion ? 0.5 : 0);
    const estForm = Math.min(5, Math.round((lenRatio * 3.5 + structScore) * 4) / 4);
    const kwRatio = allSuggested.length ? matchedKws.length / allSuggested.length : 0;
    const estContent = Math.min(15, Math.round((lenRatio * 9 + kwRatio * 6) * 4) / 4);
    const candMatches = CORE_CAND_KEYWORDS.filter((k) => lowerNoAccent.includes(B().stripVietnameseAccents(k))).length;
    const estPractice = Math.min(10, Math.round((lenRatio * 5 + Math.min(1, candMatches / 5) * 5) * 4) / 4);

    return {
      words,
      minW,
      paras,
      hasIntro,
      hasBody,
      hasConclusion,
      matchedKws,
      missingKws,
      repeated: repeated.slice(0, 3),
      estForm,
      estContent,
      estPractice,
      estTotal: estForm + estContent + estPractice
    };
  }

  function renderEssayAnalyzer(targetEl, text, essay) {
    if (!targetEl) return;
    const esc = B().escapeHtml;
    const res = analyzeEssayText(text, essay);

    targetEl.innerHTML = `
      <div class="analyzer-row">
        <div class="analyzer-badges">
          <span class="ana-chip ${res.hasIntro ? 'is-ok' : 'is-miss'}">${res.hasIntro ? '✓' : '○'} Mở bài</span>
          <span class="ana-chip ${res.hasBody ? 'is-ok' : 'is-miss'}">${res.hasBody ? '✓' : '○'} Thân bài</span>
          <span class="ana-chip ${res.hasConclusion ? 'is-ok' : 'is-miss'}">${res.hasConclusion ? '✓' : '○'} Kết bài</span>
          <span class="ana-chip ${res.paras >= 3 ? 'is-ok' : 'is-warn'}">${res.paras} đoạn văn</span>
          ${res.repeated.length ? `<span class="ana-chip is-warn">Lặp từ: ${esc(res.repeated.join(', '))}</span>` : ''}
        </div>
        <span class="badge badge-gold" title="Điểm gợi ý tự động dựa trên dung lượng, bố cục và từ khóa chuyên ngành">
          Gợi ý sơ bộ: ~${res.estTotal.toFixed(1)}/30đ
        </span>
      </div>
      <div class="analyzer-keywords-line">
        <strong style="color:var(--ui-text-secondary);">Từ khóa chuyên ngành &amp; CAND (${res.matchedKws.length}/${res.matchedKws.length + res.missingKws.length}):</strong>
        ${res.matchedKws.slice(0, 6).map((k) => `<span class="ana-chip is-ok">✓ ${esc(k)}</span>`).join('')}
        ${res.missingKws.slice(0, 5).map((k) => `<span class="ana-chip is-miss">+ ${esc(k)}</span>`).join('')}
      </div>
    `;
  }

  function getSnapshotsKey() {
    const active = B().state.activeExam;
    return active ? String(active.id || 'default') : 'default';
  }

  function getEssaySnapshots(examKey) {
    const all = readJsonStorage(STORAGE_SNAPSHOTS_KEY, {});
    return Array.isArray(all[examKey]) ? all[examKey] : [];
  }

  function saveEssaySnapshot(examKey, text, isManual) {
    const clean = String(text || '').trim();
    if (clean.length < 20) return false;
    const all = readJsonStorage(STORAGE_SNAPSHOTS_KEY, {});
    const list = Array.isArray(all[examKey]) ? all[examKey].slice() : [];
    const words = B().countVietnameseWords(clean);
    if (list.length > 0 && list[0].text === clean) return false;
    if (!isManual && list.length > 0 && Date.now() - list[0].ts < 120000) return false;

    list.unshift({ ts: Date.now(), words: words, text: clean });
    if (list.length > 8) list.length = 8;
    all[examKey] = list;
    writeJsonStorage(STORAGE_SNAPSHOTS_KEY, all);
    updateSnapshotBadge();
    return true;
  }

  function updateSnapshotBadge() {
    const badge = $('snapshot-count-badge');
    if (badge) badge.textContent = String(getEssaySnapshots(getSnapshotsKey()).length);
  }

  function openSnapshotsModal() {
    const key = getSnapshotsKey();
    const curText = ($('essay-textarea') && $('essay-textarea').value) || '';
    if (curText.trim().length >= 20) saveEssaySnapshot(key, curText, true);
    const list = getEssaySnapshots(key);
    const esc = B().escapeHtml;

    const bodyHtml = list.length
      ? `<div style="display:grid;gap:10px;">
          ${list
            .map(
              (s, idx) => `
            <div class="essay-solution-section" style="margin:0;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                <strong>Phiên bản #${list.length - idx} • ${new Date(s.ts).toLocaleString('vi-VN')}</strong>
                <div style="display:flex;gap:8px;align-items:center;">
                  <span class="badge badge-navy">${s.words} từ</span>
                  <button class="btn btn-primary btn-sm" data-restore-snapshot="${idx}">Khôi phục bản này</button>
                </div>
              </div>
              <div style="font-size:12.8px;color:var(--ui-text-secondary);white-space:pre-wrap;">${esc(s.text.slice(0, 240))}${s.text.length > 240 ? '...' : ''}</div>
            </div>`
            )
            .join('')}
        </div>`
      : '<p>Chưa có phiên bản nháp nào được lưu (cần ít nhất 20 ký tự).</p>';

    B().showModal('Lịch sử phiên bản nháp Tự luận', bodyHtml, [{ label: 'Đóng', className: 'btn btn-outline' }], true);

    const modalBody = $('modal-body');
    if (modalBody) {
      modalBody.querySelectorAll('[data-restore-snapshot]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = parseInt(btn.dataset.restoreSnapshot, 10);
          const snap = list[idx];
          const area = $('essay-textarea');
          if (snap && area && !B().state.essayLocked) {
            area.value = snap.text;
            B().updateWordCounterUI();
            B().scheduleSaveDraft();
            B().hideModal();
            B().showToast(`Đã khôi phục phiên bản ${snap.words} từ.`);
          }
        });
      });
    }
  }

  // ==================== CITATIONS DRAWER & VIETNAMESE TTS ====================
  const CAND_CITATIONS = [
    {
      tag: 'Tư tưởng Hồ Chí Minh & CAND',
      title: 'Sáu điều Bác Hồ dạy Công an nhân dân (11/3/1948)',
      text: 'Đối với tự mình, phải cần, kiệm, liêm, chính. Đối với đồng sự, phải thân ái giúp đỡ. Đối với Chính phủ, phải tuyệt đối trung thành. Đối với Nhân dân, phải kính trọng, lễ phép. Đối với công việc, phải tận tụy. Đối với địch, phải cương quyết, khôn khéo.'
    },
    {
      tag: 'Phương châm hành động',
      title: 'Phương châm rèn luyện & phụng sự của lực lượng CAND',
      text: 'Khắc sâu lời dạy "Danh dự là điều thiêng liêng, cao quý nhất" và tinh thần "vì nước quên thân, vì dân phục vụ", "lúc dân cần, lúc dân khó, có Công an", mỗi cán bộ, chiến sĩ giữ vững bản lĩnh chính trị, liêm chính và thượng tôn pháp luật.'
    },
    {
      tag: 'Đột phá thể chế 2025',
      title: 'Nghị quyết số 66-NQ/TW (30/4/2025) của Bộ Chính trị',
      text: 'Thực hiện Nghị quyết số 66-NQ/TW ngày 30/4/2025 của Bộ Chính trị, đổi mới công tác xây dựng và thi hành pháp luật được xác định là "đột phá của đột phá" trong hoàn thiện thể chế phát triển đất nước trong kỷ nguyên mới.'
    },
    {
      tag: 'Hiến pháp & CQĐP 2 cấp',
      title: 'Nghị quyết 203/2025/QH15 & Luật Tổ chức CQĐP 72/2025/QH15',
      text: 'Theo Nghị quyết 203/2025/QH15 sửa đổi Hiến pháp 2013 và Luật Tổ chức chính quyền địa phương số 72/2025/QH15, bộ máy hành chính được tinh gọn theo mô hình chính quyền 2 cấp (34 đơn vị cấp tỉnh và cấp xã), lực lượng Công an nhân dân tổ chức theo 3 cấp (Bộ – Tỉnh – Xã) nhằm gần dân, sát cơ sở và phục vụ nhân dân hiệu quả hơn.'
    },
    {
      tag: 'An ninh mạng & Dữ liệu 2025–2026',
      title: 'Luật Bảo vệ Dữ liệu cá nhân 91/2025 & Luật An ninh mạng 116/2025',
      text: 'Trong kỷ nguyên chuyển đổi số, Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 và Luật An ninh mạng số 116/2025/QH15 (có hiệu lực từ 01/7/2026) đặt ra yêu cầu cao về bảo vệ chủ quyền số, phòng chống tội phạm công nghệ cao và nâng cao ý thức thượng tôn pháp luật trên không gian mạng của mỗi công dân.'
    },
    {
      tag: 'VBQPPL 2025',
      title: 'Luật Ban hành VBQPPL số 64/2025/QH15 & số 87/2025/QH15',
      text: 'Theo Luật Ban hành văn bản quy phạm pháp luật năm 2025 (sửa đổi, bổ sung tại Luật số 87/2025/QH15), hệ thống VBQPPL gồm 15 khoản tại Điều 4, tăng cường thẩm quyền ban hành và kiểm soát pháp chế ở cả cấp tỉnh và cấp xã gắn với kỷ luật, kỷ cương hành chính.'
    },
    {
      tag: 'Chuyển đổi số & Đề án 06',
      title: 'Vai trò tiên phong của CAND trong Đề án 06/CP',
      text: 'Lực lượng Công an nhân dân giữ vai trò nòng cốt triển khai Đề án 06 của Chính phủ về phát triển ứng dụng dữ liệu dân cư, định danh và xác thực điện tử (VNeID), góp phần xây dựng Chính phủ số, công dân số và cắt giảm thủ tục hành chính phục vụ nhân dân.'
    },
    {
      tag: 'Phòng chống tội phạm số',
      title: 'Bảo vệ an ninh mạng & đấu tranh tội phạm công nghệ cao',
      text: 'Trước sự gia tăng của lừa đảo trực tuyến và tấn công mạng xuyên biên giới, mỗi cán bộ chiến sĩ và công dân cần nâng cao "sức đề kháng số", chấp hành nghiêm quy định về bảo vệ dữ liệu cá nhân và chủ động tố giác hành vi vi phạm pháp luật trên không gian mạng.'
    },
    {
      tag: 'Văn hóa ứng xử & Liêm chính',
      title: 'Thượng tôn pháp luật & liêm chính công vụ',
      text: 'Sức mạnh của lực lượng Công an nhân dân bắt nguồn từ niềm tin của nhân dân. Tinh thần liêm chính, công tâm, khách quan, "không có vùng cấm, không có ngoại lệ" trong thực thi pháp luật chính là thước đo bản lĩnh và đạo đức công vụ.'
    }
  ];

  function insertTextAtCursor(textarea, snippet) {
    if (!textarea || textarea.disabled) return false;
    const start = textarea.selectionStart || 0;
    const end = textarea.selectionEnd || 0;
    const val = textarea.value || '';
    const prefix = start > 0 && !/\s$/.test(val.slice(0, start)) ? ' ' : '';
    const nextVal = val.slice(0, start) + prefix + snippet + val.slice(end);
    textarea.value = nextVal;
    const newPos = start + prefix.length + snippet.length;
    textarea.setSelectionRange && textarea.setSelectionRange(newPos, newPos);
    textarea.focus && textarea.focus();
    B().updateWordCounterUI();
    B().scheduleSaveDraft();
    return true;
  }

  function openEssayCitationsModal() {
    const esc = B().escapeHtml;
    const locked = Boolean(B().state.essayLocked);
    const html = `
      <p style="margin-top:0;font-size:13.5px;color:var(--ui-text-secondary);">Chọn dẫn chứng hoặc văn bản pháp lý chuẩn 2025–2026 để chèn trực tiếp vào vị trí con trỏ trong bài viết Tự luận (hoặc sao chép làm tư liệu ôn tập).</p>
      <div style="display:grid;gap:10px;">
        ${CAND_CITATIONS.map(
          (c, i) => `
          <div class="essay-solution-section" style="margin:0;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
              <div>
                <span class="badge badge-gold" style="margin-right:6px;">${esc(c.tag)}</span>
                <strong>${esc(c.title)}</strong>
              </div>
              <div style="display:flex;gap:6px;">
                ${!locked ? `<button type="button" class="btn btn-primary btn-sm" data-insert-citation="${i}">+ Chèn vào bài</button>` : ''}
                <button type="button" class="btn btn-outline btn-sm" data-copy-citation="${i}">Chép</button>
              </div>
            </div>
            <p style="margin:0;font-size:13.5px;line-height:1.6;">${esc(c.text)}</p>
          </div>
        `
        ).join('')}
      </div>
    `;
    B().showModal('Kho dẫn chứng & Mốc pháp luật 2025–2026 (Tự luận CA4)', html, [{ label: 'Đóng', className: 'btn btn-outline' }], true);

    const mb = $('modal-body');
    if (mb) {
      mb.querySelectorAll('[data-insert-citation]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = CAND_CITATIONS[parseInt(btn.dataset.insertCitation, 10)];
          const area = $('essay-textarea');
          if (item && insertTextAtCursor(area, item.text)) {
            B().hideModal();
            B().showToast('Đã chèn dẫn chứng vào bài Tự luận.');
          }
        });
      });
      mb.querySelectorAll('[data-copy-citation]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = CAND_CITATIONS[parseInt(btn.dataset.copyCitation, 10)];
          if (!item) return;
          if (B().copyTextSafe) {
            B().copyTextSafe(item.text, 'Đã sao chép dẫn chứng.');
          } else if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(item.text).then(() => B().showToast('Đã sao chép dẫn chứng.')).catch(() => {});
          }
        });
      });
    }
  }

  const ttsState = {
    active: false,
    paused: false,
    rate: 1,
    queue: [],
    prefetchCache: new Map(),
    playerEl: null,
    currentAudio: null,
    currentObjectUrl: null,
    currentUtter: null,
    cachedVoices: [],
    runId: 0
  };

  function getTtsApiBase() {
    if (typeof window.CA4_API_BASE === 'string') return window.CA4_API_BASE;
    return location.hostname.endsWith('.vercel.app') ? '' : PROD_TTS_ORIGIN;
  }

  function buildAiTtsUrl(chunk) {
    return `${getTtsApiBase()}/api/tts?q=${encodeURIComponent(chunk)}`;
  }

  function ensureSharedAudioPlayer() {
    if (!ttsState.playerEl && typeof Audio !== 'undefined') {
      const el = new Audio();
      el.preload = 'auto';
      ttsState.playerEl = el;
    }
    return ttsState.playerEl;
  }

  function normalizeVietnameseForSpeech(text) {
    let s = String(text || '');
    // Strip markdown artifacts and expand fill-in-the-blank runs cleanly
    s = s.replace(/[*`#]/g, '');
    s = s.replace(/_{2,}|\.{3,}|…+/g, ', chỗ trống, ');
    // Expand law numbers first before date/month patterns so 64/2025/QH15 is never parsed as month/year
    s = s.replace(/\b(\d+)\/(\d{4})\/QH(\d+)\b/gi, 'số $1 năm $2 Quốc hội khóa $3');
    s = s.replace(/\b(\d+)-NQ\/TW\b/gi, 'số $1 Nghị quyết Trung ương');
    // Expand dates like 30/4/2025 or 01/7/2026 (without duplicating leading "ngày")
    s = s.replace(/(?:\bngày\s+)?\b0?([12]?\d|3[01])\/0?(1[0-2]|[1-9])\/(\d{4})\b/gi, 'ngày $1 tháng $2 năm $3');
    // Expand month/year like 6/2026 or 12/2026 (months 1-12 only, without duplicating leading "tháng")
    s = s.replace(/(?:\btháng\s+)?\b0?(1[0-2]|[1-9])\/(\d{4})(?!\/)\b/gi, 'tháng $1 năm $2');
    // Expand percentages, scores, ranges, and word slashes
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*%/g, '$1 phần trăm');
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*đ\b/gi, '$1 điểm');
    s = s.replace(/(\d+)\s*[–—-]\s*(\d+)/g, '$1 đến $2');
    s = s.replace(/\s*&\s*/g, ' và ');
    s = s.replace(/([A-Za-zÀ-ỹ]+)\/([A-Za-zÀ-ỹ]+)/g, '$1 hoặc $2');
    // Expand common Vietnamese legal & exam abbreviations
    const abbrs = [
      [/\bVBQPPL\b/g, 'văn bản quy phạm pháp luật'],
      [/\bCQĐP\b/g, 'chính quyền địa phương'],
      [/\bCHXHCN\b/g, 'Cộng hòa xã hội chủ nghĩa'],
      [/\bXHCN\b/g, 'xã hội chủ nghĩa'],
      [/\bCAND\b/g, 'Công an nhân dân'],
      [/\bANND\b/g, 'An ninh nhân dân'],
      [/\bCSND\b/g, 'Cảnh sát nhân dân'],
      [/\bTAND\b/g, 'Tòa án nhân dân'],
      [/\bVKSND\b/g, 'Viện kiểm sát nhân dân'],
      [/\bUBND\b/g, 'Ủy ban nhân dân'],
      [/\bHĐND\b/g, 'Hội đồng nhân dân'],
      [/\bBLTTHS\b/g, 'Bộ luật Tố tụng hình sự'],
      [/\bBLHS\b/g, 'Bộ luật Hình sự'],
      [/\bBLDS\b/g, 'Bộ luật Dân sự'],
      [/\bQH(\d+)\b/g, 'Quốc hội khóa $1'],
      [/\bDLCN\b/g, 'dữ liệu cá nhân'],
      [/\bANM\b/g, 'an ninh mạng'],
      [/\bPCCC\b/g, 'phòng cháy chữa cháy'],
      [/\bVB2\b/g, 'văn bằng 2'],
      [/\bBCA\b/g, 'Bộ Công an'],
      [/\bĐXT\b/g, 'điểm xét tuyển'],
      [/\bSBD\b/g, 'số báo danh'],
      [/\bNQ\b/g, 'Nghị quyết'],
      [/\bTW\b/g, 'Trung ương'],
      [/\bTP\b/g, 'thành phố'],
      [/\bCA4\b/g, 'C A 4'],
      [/[–—]/g, ', '],
      [/→/g, ' đến '],
      [/≥/g, 'từ '],
      [/•/g, ', ']
    ];
    abbrs.forEach(([rx, rep]) => {
      s = s.replace(rx, rep);
    });
    return s.replace(/\s+/g, ' ').trim();
  }

  function setTtsBarVisible(visible, label) {
    const bar = $('tts-floating-bar');
    const lbl = $('tts-status-label');
    const pauseBtn = $('btn-tts-pause');
    if (lbl && label) lbl.textContent = label;
    if (pauseBtn) pauseBtn.textContent = ttsState.paused ? '▶ Tiếp tục' : '⏸ Tạm dừng';
    if (bar) bar.classList.toggle('hidden', !visible);
    if (document.body) document.body.classList.toggle('has-tts', Boolean(visible));
  }

  function cleanupCurrentAudio() {
    if (ttsState.currentAudio) {
      try {
        ttsState.currentAudio.onended = null;
        ttsState.currentAudio.onerror = null;
        ttsState.currentAudio.pause();
        ttsState.currentAudio.removeAttribute('src');
        ttsState.currentAudio.load();
      } catch {
        // Ignore
      }
      ttsState.currentAudio = null;
    }
    if (ttsState.currentObjectUrl) {
      try {
        URL.revokeObjectURL(ttsState.currentObjectUrl);
      } catch {
        // Ignore
      }
      ttsState.currentObjectUrl = null;
    }
    ttsState.currentUtter = null;
  }

  function stopVietnameseSpeech() {
    ttsState.runId++;
    ttsState.active = false;
    ttsState.paused = false;
    ttsState.queue = [];
    ttsState.prefetchCache.clear();
    cleanupCurrentAudio();
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    setTtsBarVisible(false);
  }

  function togglePauseVietnameseSpeech() {
    if (!ttsState.active) return;
    if (ttsState.currentAudio) {
      if (ttsState.paused) {
        ttsState.paused = false;
        ttsState.currentAudio.play().catch(() => {});
      } else {
        ttsState.paused = true;
        ttsState.currentAudio.pause();
      }
      setTtsBarVisible(true);
      return;
    }
    if ('speechSynthesis' in window) {
      if (ttsState.paused) {
        ttsState.paused = false;
        window.speechSynthesis.resume && window.speechSynthesis.resume();
      } else {
        ttsState.paused = true;
        window.speechSynthesis.pause && window.speechSynthesis.pause();
      }
      setTtsBarVisible(true);
    }
  }

  function splitSpeechChunks(text, maxLen) {
    const limit = Math.min(175, maxLen || 170);
    const clean = normalizeVietnameseForSpeech(text);
    if (!clean) return [];
    const sentences = clean.split(/(?<=[.!?;\n])\s+/);
    const rawChunks = [];
    let buf = '';
    for (let i = 0; i < sentences.length; i++) {
      const s = sentences[i].trim();
      if (!s) continue;
      if ((buf + ' ' + s).trim().length <= limit) {
        buf = (buf ? buf + ' ' : '') + s;
      } else {
        if (buf) rawChunks.push(buf);
        if (s.length <= limit) {
          buf = s;
        } else {
          // Split on commas first, then words
          const clauses = s.split(/(?<=,)\s+/);
          let cBuf = '';
          for (let k = 0; k < clauses.length; k++) {
            const cl = clauses[k].trim();
            if (!cl) continue;
            if ((cBuf + ' ' + cl).trim().length <= limit) {
              cBuf = (cBuf ? cBuf + ' ' : '') + cl;
            } else {
              if (cBuf) rawChunks.push(cBuf);
              if (cl.length <= limit) {
                cBuf = cl;
              } else {
                const words = cl.split(' ');
                let wBuf = '';
                for (let j = 0; j < words.length; j++) {
                  if ((wBuf + ' ' + words[j]).trim().length <= limit - 10) {
                    wBuf = (wBuf ? wBuf + ' ' : '') + words[j];
                  } else {
                    if (wBuf) rawChunks.push(wBuf);
                    wBuf = words[j];
                  }
                }
                cBuf = wBuf;
              }
            }
          }
          buf = cBuf;
        }
      }
    }
    if (buf) rawChunks.push(buf);
    // Hard-cap every chunk at <= limit characters even for unbroken tokens
    const chunks = [];
    for (let i = 0; i < rawChunks.length; i++) {
      let c = rawChunks[i].trim();
      while (c.length > limit) {
        chunks.push(c.slice(0, limit));
        c = c.slice(limit).trim();
      }
      if (c) chunks.push(c);
    }
    return chunks;
  }

  function refreshCachedVoices() {
    if ('speechSynthesis' in window && window.speechSynthesis.getVoices) {
      const list = window.speechSynthesis.getVoices() || [];
      if (list.length) ttsState.cachedVoices = list;
      return list;
    }
    return [];
  }

  function pickBestVietnameseVoice() {
    const voices = refreshCachedVoices();
    const pool = voices.length ? voices : ttsState.cachedVoices;
    const viVoices = pool.filter((v) => v.lang && v.lang.toLowerCase().startsWith('vi'));
    if (!viVoices.length) return null;
    const priority = [/hoaimy/i, /namminh/i, /natural/i, /online/i, /google/i, /an\b/i];
    for (let i = 0; i < priority.length; i++) {
      const found = viVoices.find((v) => priority[i].test(v.name || ''));
      if (found) return found;
    }
    return viVoices[0];
  }

  function fetchAiTtsBlob(chunk) {
    if (ttsState.prefetchCache.has(chunk)) {
      return ttsState.prefetchCache.get(chunk);
    }
    // Keep cache bounded to 24 chunks for low RAM usage on mobile
    if (ttsState.prefetchCache.size >= 24) {
      const oldestKey = ttsState.prefetchCache.keys().next().value;
      if (oldestKey !== undefined) ttsState.prefetchCache.delete(oldestKey);
    }
    const url = buildAiTtsUrl(chunk);
    const p = fetch(url, { method: 'GET' })
      .then((res) => {
        if (!res.ok) throw new Error('TTS HTTP ' + res.status);
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('audio') && !ct.includes('octet-stream')) {
          throw new Error('TTS invalid content-type: ' + ct);
        }
        return res.blob().then((blob) => {
          if (!blob || blob.size < 256) throw new Error('TTS empty audio');
          return { blob, settled: true };
        });
      })
      .catch((err) => {
        ttsState.prefetchCache.delete(chunk);
        throw err;
      });
    p._resolvedBlob = null;
    p.then((entry) => {
      p._resolvedBlob = entry.blob;
    }).catch(() => {});
    ttsState.prefetchCache.set(chunk, p);
    return p;
  }

  function speakViaLocalSynthesis(chunks, myRun) {
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      stopVietnameseSpeech();
      B().showToast('Không thể phát Giọng AI Tự nhiên (kiểm tra mạng/âm lượng).');
      return;
    }
    const viVoice = pickBestVietnameseVoice();
    if (!viVoice) {
      stopVietnameseSpeech();
      B().showToast('Không thể phát Giọng AI Tự nhiên (kiểm tra mạng/âm lượng).');
      return;
    }

    const playLocalNext = () => {
      if (ttsState.runId !== myRun || !chunks.length) {
        if (ttsState.runId === myRun) stopVietnameseSpeech();
        return;
      }
      const chunk = chunks.shift();
      try {
        const utter = new SpeechSynthesisUtterance(chunk);
        utter.lang = 'vi-VN';
        utter.rate = ttsState.rate || 1;
        utter.voice = viVoice;
        ttsState.currentUtter = utter;
        utter.onend = () => {
          if (ttsState.runId === myRun) playLocalNext();
        };
        utter.onerror = () => {
          if (ttsState.runId === myRun) stopVietnameseSpeech();
        };
        window.speechSynthesis.speak(utter);
      } catch {
        stopVietnameseSpeech();
      }
    };
    playLocalNext();
  }

  function playAiChunks(chunks, myRun) {
    const audio = ensureSharedAudioPlayer();
    if (!audio) {
      speakViaLocalSynthesis(chunks, myRun, true);
      return;
    }
    ttsState.queue = chunks.slice();

    const playNext = () => {
      if (ttsState.runId !== myRun || !ttsState.queue.length) {
        if (ttsState.runId === myRun) stopVietnameseSpeech();
        return;
      }
      const chunk = ttsState.queue.shift();
      // Prefetch next 2 chunks in background for gapless transitions
      for (let pf = 0; pf < 2 && pf < ttsState.queue.length; pf++) {
        fetchAiTtsBlob(ttsState.queue[pf]).catch(() => {});
      }

      if (ttsState.currentObjectUrl) {
        try {
          URL.revokeObjectURL(ttsState.currentObjectUrl);
        } catch {
          // Ignore
        }
        ttsState.currentObjectUrl = null;
      }

      const cachedPromise = ttsState.prefetchCache.get(chunk);
      let nextSrc = buildAiTtsUrl(chunk);
      let usedBlob = false;
      if (cachedPromise && cachedPromise._resolvedBlob) {
        const objUrl = URL.createObjectURL(cachedPromise._resolvedBlob);
        ttsState.currentObjectUrl = objUrl;
        nextSrc = objUrl;
        usedBlob = true;
      }

      let retriedViaBlob = false;
      const handleAudioFail = () => {
        if (ttsState.runId !== myRun) return;
        if (!usedBlob && !retriedViaBlob) {
          retriedViaBlob = true;
          fetchAiTtsBlob(chunk)
            .then((entry) => {
              if (ttsState.runId !== myRun || !entry || !entry.blob) return;
              if (ttsState.currentObjectUrl) {
                try { URL.revokeObjectURL(ttsState.currentObjectUrl); } catch {}
              }
              const objUrl = URL.createObjectURL(entry.blob);
              ttsState.currentObjectUrl = objUrl;
              audio.src = objUrl;
              audio.playbackRate = ttsState.rate || 1;
              ttsState.currentAudio = audio;
              const p2 = audio.play();
              if (p2 && typeof p2.catch === 'function') {
                p2.catch(() => {
                  if (ttsState.runId !== myRun) return;
                  cleanupCurrentAudio();
                  speakViaLocalSynthesis([chunk].concat(ttsState.queue), myRun, true);
                });
              }
            })
            .catch(() => {
              if (ttsState.runId !== myRun) return;
              cleanupCurrentAudio();
              speakViaLocalSynthesis([chunk].concat(ttsState.queue), myRun, true);
            });
          return;
        }
        cleanupCurrentAudio();
        speakViaLocalSynthesis([chunk].concat(ttsState.queue), myRun, true);
      };

      audio.onended = () => {
        if (ttsState.runId === myRun) playNext();
      };
      audio.onerror = handleAudioFail;

      try {
        audio.pause();
        audio.src = nextSrc;
        audio.playbackRate = ttsState.rate || 1;
        ttsState.currentAudio = audio;
        // Call play() synchronously inside user-click / onended without awaiting fetch first
        const p = audio.play();
        if (p && typeof p.catch === 'function') {
          p.catch(handleAudioFail);
        }
      } catch {
        handleAudioFail();
      }
    };

    playNext();
  }

  function speakVietnameseText(text, label) {
    const chunks = splitSpeechChunks(text, 175);
    if (!chunks.length) return;

    stopVietnameseSpeech();
    const myRun = ttsState.runId;
    ttsState.active = true;
    ttsState.paused = false;
    ttsState.queue = chunks.slice();
    setTtsBarVisible(true, label || 'Đang đọc bằng Giọng AI Tự nhiên...');

    if (typeof Audio === 'undefined') {
      speakViaLocalSynthesis(ttsState.queue, myRun);
      return;
    }

    playAiChunks(ttsState.queue, myRun);
  }

  function buildQuestionSpeechText(q, mode) {
    // mode: 'question' | 'full' | 'answer'
    if (!q) return '';
    const letters = ['A', 'B', 'C', 'D'];
    const parts = [];
    if (mode !== 'answer') {
      if (q.passage) parts.push('Ngữ liệu: ' + q.passage + '.');
      if (q.prompt) parts.push('Câu hỏi: ' + q.prompt + '.');
      if (q.type !== 'short' && Array.isArray(q.options)) {
        q.options.forEach((opt, i) => {
          parts.push(`Phương án ${letters[i]}: ${opt}.`);
        });
      }
    }
    if (mode === 'full' || mode === 'answer') {
      if (q.type === 'short') {
        parts.push('Đáp án chuẩn là: ' + (q.displayAnswer || '') + '.');
      } else if (Array.isArray(q.options) && typeof q.answer === 'number') {
        parts.push(`Đáp án đúng là phương án ${letters[q.answer]}: ${q.options[q.answer] || ''}.`);
      }
      if (q.explanation) {
        parts.push('Giải thích chi tiết: ' + q.explanation);
      }
    }
    return parts.join(' ');
  }

  // ==================== QUICK EXAM & MCQ-ONLY LAUNCHER ====================
  function normPromptLite(s) {
    return B().stripVietnameseAccents(String(s || '').toLowerCase())
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function getSeenQuestionPromptsSet() {
    const seen = new Set();
    const hist = B().getHistory() || [];
    hist.forEach((h) => {
      let qs = Array.isArray(h.customQuestions) ? h.customQuestions : null;
      if (!qs) {
        let ex = null;
        if (typeof B().resolveExamFromHistoryRecord === 'function') {
          ex = B().resolveExamFromHistoryRecord(h);
        } else if (h.isDynamicSlot && h.attemptSeed && typeof window.generateRandomCA4Exam === 'function') {
          ex = window.generateRandomCA4Exam(h.examId, { seed: h.attemptSeed, essayIdx: h.essayIdx, ignoreUnseen: true });
        } else if (h.examId && typeof window.getCA4ExamById === 'function') {
          ex = window.getCA4ExamById(h.examId);
        }
        if (ex && Array.isArray(ex.questions)) qs = ex.questions;
      }
      if (!qs) return;
      qs.forEach((q) => {
        const k = normPromptLite(q && q.prompt);
        if (k) seen.add(k);
      });
    });
    return seen;
  }

  function buildQuickExamObject(cfg) {
    ensureBankIndexes();
    const bank = window.CA4_MASTER_BANK;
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

    if (cfg.mode === 'unseen') {
      const seen = getSeenQuestionPromptsSet();
      const djMods = window.CA4_DISJOINT_MODULES || [];
      const flatPool = djMods.length
        ? djMods.reduce((acc, m) => acc.concat(m.items || []), [])
        : allQuestionsCache || [];
      const unseen = flatPool.filter((q) => {
        const k = normPromptLite(q && q.prompt);
        return k && !seen.has(k);
      });
      if (!unseen.length) return null;
      const targetLen = Math.min(30, unseen.length);
      const chosen = pickRandom(unseen, targetLen).map((q, idx) => Object.assign({}, q, { id: idx + 1, type: q.type || 'single' }));
      return {
        id: 'quick-unseen-' + Date.now(),
        code: `CHƯA GẶP (${chosen.length} câu)`,
        title: `Đề câu hỏi mới chưa từng làm (0% trùng lặp)`,
        mcqOnly: true,
        isQuickExam: true,
        mcqMinutes: Math.max(15, Math.round(chosen.length * 1.5)),
        mcqMaxScore: 70,
        essay: { title: 'Chế độ Chỉ thi Trắc nghiệm — Câu hỏi chưa từng gặp', minWords: 500 },
        questions: chosen
      };
    }

    if (cfg.mode === 'mcq60') {
      let targetId = cfg.examTarget || 'exam-ref-2026';
      if (cfg.customCodeNum) {
        const total = window.CA4_TOTAL_EXAM_CODES || 800;
        const n = Math.max(1, Math.min(total, parseInt(cfg.customCodeNum, 10) || 1));
        targetId = 'exam-' + n;
      } else if (targetId === 'random-disjoint') {
        const djList = window.CA4_DISJOINT_EXAMS || [];
        const djPool = (window.CA4_OFFICIAL_REF_2026 ? ['exam-ref-2026'] : []).concat(djList.map((d) => d.id));
        targetId = djPool.length ? djPool[Math.floor(Math.random() * djPool.length)] : 'exam-ref-2026';
        if (typeof window.generateRandomCA4Exam === 'function') {
          const unseenOpts = typeof B().getRecentUnseenSets === 'function' ? B().getRecentUnseenSets() : undefined;
          const dyn = window.generateRandomCA4Exam(targetId, unseenOpts);
          if (dyn) {
            return Object.assign({}, dyn, {
              code: `${dyn.code} #${dyn.attemptCode} (Chỉ TN)`,
              mcqOnly: true,
              isQuickExam: false
            });
          }
        }
      } else if (targetId === 'random') {
        const total = window.CA4_TOTAL_EXAM_CODES || 800;
        targetId = 'exam-' + (Math.floor(Math.random() * total) + 1);
      }
      const base = window.getCA4ExamById(targetId);
      if (!base) return null;
      return Object.assign({}, base, {
        id: base.id,
        code: base.code + ' (Chỉ TN)',
        mcqOnly: true,
        isQuickExam: false
      });
    }

    if (cfg.mode === 'starred') {
      ensureBankIndexes();
      const starredKeys = Object.keys(getStarredMap());
      const items = [];
      starredKeys.forEach((k) => {
        const q = questionByKeyCache && questionByKeyCache.get(k);
        if (q && items.length < 30) {
          const cloned = Object.assign({}, q);
          cloned.id = items.length + 1;
          if (!cloned.type) cloned.type = 'single';
          items.push(cloned);
        }
      });
      if (!items.length) return null;
      return {
        id: 'quick-starred-' + Date.now(),
        code: 'CÂU ĐÃ LƯU (' + items.length + ' câu)',
        title: 'Đề tổng ôn từ Thẻ / Câu hỏi đã lưu',
        mcqOnly: true,
        isQuickExam: true,
        mcqMinutes: Math.max(10, Math.round(items.length * 1.5)),
        mcqMaxScore: 70,
        essay: { title: 'Chế độ Chỉ thi Trắc nghiệm — Ôn câu đã lưu', minWords: 500 },
        questions: items
      };
    }

    if (cfg.mode === 'mistakes') {
      const items = getMistakeStats().all.filter((m) => !m.isResolved).slice(0, 30).map((m, idx) => {
        const cloned = Object.assign({}, m.question);
        cloned.id = idx + 1;
        if (!cloned.type) cloned.type = 'single';
        return cloned;
      });
      if (!items.length) return null;
      return {
        id: 'quick-mistakes-' + Date.now(),
        code: 'ÔN CÂU SAI (' + items.length + ' câu)',
        title: 'Đề tổng ôn từ Kho câu hay sai',
        mcqOnly: true,
        isQuickExam: true,
        mcqMinutes: Math.max(10, Math.round(items.length * 1.5)),
        mcqMaxScore: 70,
        essay: { title: 'Chế độ Chỉ thi Trắc nghiệm — Ôn câu hay sai', minWords: 500 },
        questions: items
      };
    }

    // Short / custom quick exam (15 or 30 questions)
    const count = cfg.count || 15;
    const mins = count === 30 ? 45 : 20;
    const scope = cfg.scope || 'matrix';
    let picked = [];

    if (scope === '2025') {
      const pool2025 = allQuestionsCache.filter((q) => q.is2025Update);
      picked = pickRandom(pool2025, count);
    } else if (/^format_(single|group|short)$/.test(scope)) {
      const fObj = (window.CA4_FORMAT_TOPICS || []).find((f) => f.id === scope);
      if (scope === 'format_group') {
        const grpCount = Math.max(2, Math.round(count / 3));
        const grps = pickRandom((bank.groupPool || []).filter((g) => g.questions && g.questions.length === 3), grpCount);
        grps.forEach((g, gi) => {
          g.questions.forEach((gq) => {
            picked.push(
              Object.assign({}, gq, {
                type: 'group',
                groupId: 'QG' + (gi + 1),
                groupTitle: g.groupTitle || 'Nhóm ngữ liệu ' + (gi + 1),
                passage: g.passage
              })
            );
          });
        });
        picked = picked.slice(0, count);
      } else {
        picked = pickRandom((fObj && fObj.items) || [], count);
      }
    } else if (/^mod[1-5]$/.test(scope)) {
      const modObj = (window.CA4_DISJOINT_MODULES || []).find((m) => m.id === scope);
      picked = pickRandom((modObj && modObj.items) || [], count);
    } else if (scope === 'state') {
      picked = pickRandom((bank.singlePool || []).filter((q) => q.topic === 'Nhà nước học'), count);
    } else if (scope === 'law') {
      picked = pickRandom((bank.singlePool || []).filter((q) => q.topic === 'Pháp luật học'), count);
    } else if (scope === 'count_short') {
      picked = pickRandom((bank.shortPool || []).filter((q) => /bao nhiêu nhận định|nhận định đúng/i.test(q.prompt || '')), count);
    } else if (scope === 'short') {
      picked = pickRandom(bank.shortPool || [], count);
    } else if (scope === 'group') {
      const grpCount = Math.max(2, Math.round(count / 3));
      const grps = pickRandom((bank.groupPool || []).filter((g) => g.questions && g.questions.length === 3), grpCount);
      grps.forEach((g, gi) => {
        g.questions.forEach((gq) => {
          picked.push(
            Object.assign({}, gq, {
              type: 'group',
              groupId: 'QG' + (gi + 1),
              groupTitle: g.groupTitle || 'Nhóm ngữ liệu ' + (gi + 1),
              passage: g.passage
            })
          );
        });
      });
      picked = picked.slice(0, count);
    } else {
      // Proportional BCA matrix: 80% single (20% NB / 30% TH / 50% VD) + 10% group + 10% short
      const nGroup = count >= 30 ? 3 : 0;
      const nShort = count >= 30 ? 3 : 2;
      const nSingle = count - nGroup - nShort;
      const nb = Math.round(nSingle * 0.2);
      const th = Math.round(nSingle * 0.3);
      const vd = nSingle - nb - th;
      const singles = [].concat(
        pickRandom(bank.singlePool.filter((q) => q.level === 'Nhận biết'), nb),
        pickRandom(bank.singlePool.filter((q) => q.level === 'Thông hiểu'), th),
        pickRandom(bank.singlePool.filter((q) => q.level === 'Vận dụng'), vd)
      );
      picked = singles.map((q) => Object.assign({}, q, { type: 'single' }));
      if (nGroup > 0) {
        const g = pickRandom((bank.groupPool || []).filter((x) => x.questions && x.questions.length === 3), 1)[0];
        if (g) {
          g.questions.forEach((gq) => {
            picked.push(Object.assign({}, gq, { type: 'group', groupId: 'QG1', groupTitle: g.groupTitle, passage: g.passage }));
          });
        }
      }
      picked = picked.concat(pickRandom(bank.shortPool || [], nShort).map((s) => Object.assign({}, s, { type: 'short' })));
    }

    const questions = picked.map((q, idx) => Object.assign({}, q, { id: idx + 1 }));
    return {
      id: 'quick-' + scope + '-' + count + '-' + Date.now(),
      code: `THI NHANH (${questions.length} CÂU)`,
      title: `Đề thi nhanh ${questions.length} câu (${mins} phút)`,
      mcqOnly: true,
      isQuickExam: true,
      mcqMinutes: mins,
      mcqMaxScore: 70,
      essay: { title: `Thi nhanh Trắc nghiệm (${questions.length} câu)`, minWords: 500 },
      questions: questions
    };
  }

  function openQuickExamModal() {
    ensureBankIndexes();
    const mistakeCnt = getMistakeStats().unresolvedCount;
    const starredCnt = Object.keys(getStarredMap()).length;
    const seenSet = getSeenQuestionPromptsSet();
    const djMods = window.CA4_DISJOINT_MODULES || [];
    const totalUniq = djMods.length ? djMods.reduce((s, m) => s + m.count, 0) : (allQuestionsCache || []).length;
    const unseenCnt = Math.max(0, totalUniq - seenSet.size);
    const html = `
      <div style="display:grid;gap:14px;">
        <div class="quick-exam-grid">
          <div class="quick-option-card ${upState.quickMode === 'mcq60' ? 'active' : ''}" data-qmode="mcq60">
            <strong>Chỉ thi Phần II (60 câu • 90p)</strong>
            <p style="margin:6px 0 0;font-size:12.8px;color:var(--ui-text-muted);">Bỏ qua Tự luận, vào thẳng phòng thi 60 câu (mặc định ${(window.CA4_OFFICIAL_REF_2026 ? 1 : 0) + (window.CA4_DISJOINT_EXAMS || []).length} đề 0% trùng).</p>
          </div>
          <div class="quick-option-card ${upState.quickMode === 'unseen' ? 'active' : ''}" data-qmode="unseen">
            <strong>Đề mới chưa gặp (${Math.min(30, unseenCnt)}/${unseenCnt} câu)</strong>
            <p style="margin:6px 0 0;font-size:12.8px;color:var(--ui-text-muted);">Loại bỏ toàn bộ câu đã làm trong lịch sử — 0% lặp lại câu cũ!</p>
          </div>
          <div class="quick-option-card ${upState.quickMode === 'short15' ? 'active' : ''}" data-qmode="short15">
            <strong>Thi nhanh 15 câu (20 phút)</strong>
            <p style="margin:6px 0 0;font-size:12.8px;color:var(--ui-text-muted);">Luyện phản xạ nhanh theo 3 dạng thức BCA hoặc 5 chủ đề độc lập.</p>
          </div>
          <div class="quick-option-card ${upState.quickMode === 'short30' ? 'active' : ''}" data-qmode="short30">
            <strong>Thi rút gọn 30 câu (45 phút)</strong>
            <p style="margin:6px 0 0;font-size:12.8px;color:var(--ui-text-muted);">Đủ cả 3 dạng thức câu hỏi theo tỷ lệ ma trận 20-30-50.</p>
          </div>
          <div class="quick-option-card ${upState.quickMode === 'mistakes' ? 'active' : ''}" data-qmode="mistakes">
            <strong>Đề tổng ôn câu sai (${Math.min(30, mistakeCnt)} câu)</strong>
            <p style="margin:6px 0 0;font-size:12.8px;color:var(--ui-text-muted);">Tạo bài kiểm tra từ những câu bạn từng làm sai.</p>
          </div>
          <div class="quick-option-card ${upState.quickMode === 'starred' ? 'active' : ''}" data-qmode="starred">
            <strong>Đề ôn câu đã lưu (${Math.min(30, starredCnt)} câu)</strong>
            <p style="margin:6px 0 0;font-size:12.8px;color:var(--ui-text-muted);">Thi thử lại các câu bạn đã gắn sao trong phòng thi / luyện tập.</p>
          </div>
        </div>
        <div id="quick-exam-extra-options"></div>
      </div>
    `;

    B().showModal('Thiết lập Thi nhanh / Chỉ thi Trắc nghiệm', html, [
      { label: 'Hủy', className: 'btn btn-outline' },
      {
        label: 'Bắt đầu thi ngay →',
        className: 'btn btn-primary',
        onClick: () => {
          const targetSel = $('qe-target-select') ? $('qe-target-select').value : 'random-disjoint';
          const customCodeRaw = $('qe-custom-code') ? $('qe-custom-code').value.trim() : '';
          const scopeSel = $('qe-scope-select') ? $('qe-scope-select').value : 'matrix';
          const examObj = buildQuickExamObject({
            mode: upState.quickMode,
            examTarget: targetSel,
            customCodeNum: targetSel === 'custom' ? customCodeRaw : '',
            count: upState.quickMode === 'short30' ? 30 : 15,
            scope: scopeSel
          });
          if (!examObj) {
            B().showToast('Hiện chưa có đủ câu hỏi cho chế độ này (vd: Kho câu sai đang trống).');
            return;
          }
          B().startExam(examObj);
        }
      }
    ], true);

    const renderExtra = () => {
      const box = $('quick-exam-extra-options');
      if (!box) return;
      if (upState.quickMode === 'mcq60') {
        const totalCodes = window.CA4_TOTAL_EXAM_CODES || 800;
        box.innerHTML = `
          <div class="form-field">
            <label for="qe-target-select">Chọn mã đề thi 60 câu:</label>
            <select id="qe-target-select">
              <option value="random-disjoint">Tạo ngẫu nhiên mới trong ${(window.CA4_OFFICIAL_REF_2026 ? 1 : 0) + (window.CA4_DISJOINT_EXAMS || []).length} đề cố định (từ toàn kho 5.038 câu)</option>
              <option value="exam-ref-2026">Đề Tham Khảo Chính Thức BCA 6/2026 (60 câu)</option>
              <option value="random">Lưu trữ: Bốc ngẫu nhiên trong ${totalCodes} mã tổng hợp (có giao câu)</option>
              <option value="custom">Lưu trữ: Nhập số mã đề cụ thể (1 – ${totalCodes})</option>
              <option value="exam-1">Mã đề CA4-001</option>
              <option value="exam-2">Mã đề CA4-002</option>
            </select>
            <div id="qe-custom-code-wrap" class="custom-code-inline hidden">
              <label for="qe-custom-code" style="margin:0;font-weight:600;font-size:13px;">Số mã đề (1–${totalCodes}):</label>
              <input type="number" id="qe-custom-code" min="1" max="${totalCodes}" value="1" placeholder="vd: 389" />
            </div>
          </div>
        `;
        const tSel = $('qe-target-select');
        const cWrap = $('qe-custom-code-wrap');
        if (tSel && cWrap) {
          tSel.addEventListener('change', () => {
            cWrap.classList.toggle('hidden', tSel.value !== 'custom');
          });
        }
      } else if (upState.quickMode === 'short15' || upState.quickMode === 'short30') {
        const fmts = window.CA4_FORMAT_TOPICS || [];
        const fmtCnt = (id) => (fmts.find((f) => f.id === id) || {}).count || 0;
        const mods = window.CA4_DISJOINT_MODULES || [];
        const modCnt = (id) => (mods.find((m) => m.id === id) || {}).count || 0;
        box.innerHTML = `
          <div class="form-field">
            <label for="qe-scope-select">Phạm vi câu hỏi:</label>
            <select id="qe-scope-select">
              <option value="matrix">Tổng hợp chuẩn ma trận BCA (20% Biết • 30% Hiểu • 50% Vận dụng)</option>
              <option value="format_single">Dạng thức 1: Trắc nghiệm 4 lựa chọn (${fmtCnt('format_single').toLocaleString('vi-VN')} câu)</option>
              <option value="format_group">Dạng thức 2: Nhóm ngữ liệu tình huống (${fmtCnt('format_group').toLocaleString('vi-VN')} câu)</option>
              <option value="format_short">Dạng thức 3: Trắc nghiệm trả lời ngắn (${fmtCnt('format_short').toLocaleString('vi-VN')} câu)</option>
              <option value="mod1">Chủ đề 1: Nguồn gốc, bản chất, kiểu &amp; hình thức NN (${modCnt('mod1').toLocaleString('vi-VN')} câu)</option>
              <option value="mod2">Chủ đề 2: Bộ máy NN VN &amp; Pháp quyền XHCN (${modCnt('mod2').toLocaleString('vi-VN')} câu)</option>
              <option value="mod3">Chủ đề 3: Bản chất, nguồn PL &amp; Hệ thống VBQPPL (${modCnt('mod3').toLocaleString('vi-VN')} câu)</option>
              <option value="mod4">Chủ đề 4: QPPL, QHPL &amp; Thực hiện – Áp dụng PL (${modCnt('mod4').toLocaleString('vi-VN')} câu)</option>
              <option value="mod5">Chủ đề 5: VPPL, TNPL &amp; Ý thức – Văn hóa PL (${modCnt('mod5').toLocaleString('vi-VN')} câu)</option>
              <option value="2025">Chỉ câu Cập nhật Pháp luật &amp; Bộ máy 2025–2026</option>
              <option value="count_short">Chỉ dạng Đếm số nhận định đúng (mới 6/2026)</option>
              <option value="state">Chỉ chuyên đề Lý luận Nhà nước</option>
              <option value="law">Chỉ chuyên đề Lý luận Pháp luật</option>
            </select>
          </div>
        `;
      } else if (upState.quickMode === 'unseen') {
        box.innerHTML = `<p style="margin:0;font-size:13.5px;color:var(--ui-text-body);">Hệ thống tự loại trừ toàn bộ câu hỏi đã xuất hiện trong <strong>${(B().getHistory() || []).length} lượt thi đã nộp</strong> và bốc tối đa <strong>30 câu hoàn toàn mới</strong> (hiện còn <strong>${unseenCnt}/${totalUniq}</strong> câu chưa gặp).</p>`;
      } else if (upState.quickMode === 'starred') {
        box.innerHTML = `<p style="margin:0;font-size:13.5px;color:var(--ui-text-body);">Hệ thống sẽ tạo đề tối đa 30 câu từ danh sách câu hỏi bạn đã bấm <strong>☆ Lưu thẻ</strong> (trong phòng thi, chuyên đề hoặc Flashcard).</p>`;
      } else {
        box.innerHTML = `<p style="margin:0;font-size:13.5px;color:var(--ui-text-body);">Hệ thống sẽ gom tối đa 30 câu sai chưa khắc phục gần nhất để bạn thi thử lại.</p>`;
      }
    };

    renderExtra();
    const mb = $('modal-body');
    if (mb) {
      mb.querySelectorAll('[data-qmode]').forEach((card) => {
        card.addEventListener('click', () => {
          upState.quickMode = card.dataset.qmode;
          mb.querySelectorAll('[data-qmode]').forEach((c) => c.classList.toggle('active', c === card));
          renderExtra();
        });
      });
    }
  }

  // ==================== SCRATCHPAD & HIGHLIGHTER IN EXAM ROOM ====================
  const STORAGE_SCRATCHPAD_KEY = 'ca4_exam_scratchpad_v1';
  const STORAGE_SCRATCHPAD_META_KEY = 'ca4_exam_scratchpad_meta_v1';

  function openScratchpadModal() {
    const active = B().state.activeExam;
    const examKey = active ? String(active.id || 'default') : 'global';
    const all = readJsonStorage(STORAGE_SCRATCHPAD_KEY, {});
    const meta = readJsonStorage(STORAGE_SCRATCHPAD_META_KEY, {});
    const curText = all[examKey] || '';
    const html = `
      <p style="margin:0 0 8px;font-size:13px;color:var(--ui-text-muted);">Ghi chú nhanh dàn ý Tự luận, từ khóa hoặc nháp phép đếm nhận định (tự động lưu &amp; đồng bộ Google theo mã đề <strong>${B().escapeHtml((active && active.code) || 'CA4')}</strong>).</p>
      <textarea id="ca4-scratchpad-area" class="ca4-scratchpad-area" rows="9" placeholder="Ghi nháp ý tưởng, dẫn chứng hoặc loại trừ phương án...">${B().escapeHtml(curText)}</textarea>
    `;
    let scratchTimer = null;
    const flushScratch = () => {
      if (scratchTimer) {
        clearTimeout(scratchTimer);
        scratchTimer = null;
      }
      const a = $('ca4-scratchpad-area');
      if (a) {
        all[examKey] = a.value;
        meta[examKey] = Date.now();
        writeJsonStorage(STORAGE_SCRATCHPAD_KEY, all);
        writeJsonStorage(STORAGE_SCRATCHPAD_META_KEY, meta);
        B().emitCA4Event && B().emitCA4Event('ca4:study-updated', { source: 'scratchpad' });
      }
    };
    B().showModal('Sổ nháp phòng thi CA4', html, [
      {
        label: 'Xóa nháp',
        className: 'btn btn-outline-danger btn-sm',
        onClick: () => {
          if (scratchTimer) {
            clearTimeout(scratchTimer);
            scratchTimer = null;
          }
          delete all[examKey];
          meta[examKey] = Date.now();
          writeJsonStorage(STORAGE_SCRATCHPAD_KEY, all);
          writeJsonStorage(STORAGE_SCRATCHPAD_META_KEY, meta);
          B().emitCA4Event && B().emitCA4Event('ca4:study-updated', { source: 'scratchpad' });
          B().showToast('Đã xóa sổ nháp.');
        }
      },
      { label: 'Đóng & Lưu', className: 'btn btn-primary', onClick: flushScratch }
    ]);
    const area = $('ca4-scratchpad-area');
    if (area) {
      area.focus();
      area.addEventListener('input', () => {
        if (scratchTimer) clearTimeout(scratchTimer);
        scratchTimer = setTimeout(flushScratch, 280);
      });
      area.addEventListener('blur', flushScratch);
    }
  }

  function updateClearHighlightBtn() {
    const btn = $('btn-clear-highlights');
    if (!btn) return;
    const count = document.querySelectorAll('mark.ca4-highlight').length;
    btn.classList.toggle('hidden', count === 0);
  }

  function clearAllHighlights() {
    const marks = document.querySelectorAll('mark.ca4-highlight');
    marks.forEach((mark) => {
      const parent = mark.parentNode;
      if (!parent) return;
      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
      parent.removeChild(mark);
    });
    updateClearHighlightBtn();
    B().showToast(`Đã xóa ${marks.length} đánh dấu vàng.`);
  }

  function highlightCurrentSelection() {
    const sel = window.getSelection && window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
      B().showToast('Hãy bôi đen đoạn văn bản trong ngữ liệu hoặc đề bài rồi bấm nút 🖍 để đánh dấu vàng.');
      return;
    }
    const range = sel.getRangeAt(0);
    const common = range.commonAncestorContainer;
    const hostEl = common.nodeType === 1 ? common : common.parentElement;
    const allowed = hostEl && hostEl.closest('#essay-stimulus-text, #essay-question-text, .group-passage-card, .q-prompt');
    if (!allowed) {
      B().showToast('Chỉ hỗ trợ bôi vàng trong phần đề bài hoặc đoạn ngữ liệu.');
      return;
    }
    try {
      const mark = document.createElement('mark');
      mark.className = 'ca4-highlight';
      mark.title = 'Nhấn để bỏ đánh dấu';
      mark.appendChild(range.extractContents());
      range.insertNode(mark);
      sel.removeAllRanges();
      updateClearHighlightBtn();
      mark.addEventListener('click', () => {
        const parent = mark.parentNode;
        if (!parent) return;
        while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
        parent.removeChild(mark);
        updateClearHighlightBtn();
      });
    } catch {
      B().showToast('Hãy chọn đoạn chữ nằm trong cùng một đoạn văn để bôi vàng.');
    }
  }

  // ==================== EVENT WIRING ====================
  function bindUpgradeEvents() {
    document.addEventListener('click', (e) => {
      const openHubBtn = e.target.closest('[data-open-hub]');
      if (openHubBtn) {
        upState.hubTab = openHubBtn.dataset.openHub || 'mistakes';
        upState.mistakeDrill = null;
        if (B().state.currentView === 'smart-hub') {
          renderSmartHub();
        } else {
          B().switchView('smart-hub');
        }
        return;
      }

      const hubTabBtn = e.target.closest('#smart-hub-tabs [data-hub-tab]');
      if (hubTabBtn) {
        upState.hubTab = hubTabBtn.dataset.hubTab;
        upState.mistakeDrill = null;
        if (window.history && window.history.replaceState) {
          try {
            window.history.replaceState(null, '', '#' + upState.hubTab);
          } catch (err) {}
        }
        renderSmartHub();
        return;
      }

      if (e.target.closest('#btn-hero-quick-exam') || e.target.closest('#btn-quick-exam-toolbar') || e.target.closest('#btn-ana-quick-exam')) {
        openQuickExamModal();
        return;
      }

      if (e.target.closest('#btn-open-spotlight') || e.target.closest('#btn-open-spotlight-toolbar')) {
        if (typeof window.CA4_OPEN_SPOTLIGHT === 'function') window.CA4_OPEN_SPOTLIGHT();
        return;
      }

      if (e.target.closest('#btn-open-calendar-reminder')) {
        openCalendarReminderModal();
        return;
      }

      if (e.target.closest('#btn-edit-daily-goals')) {
        openGoalSettingsModal();
        return;
      }

      if (e.target.closest('#btn-theme-toggle') || e.target.closest('#btn-exam-theme-toggle')) {
        toggleTheme();
        return;
      }

      if (e.target.closest('#btn-sound-toggle')) {
        applySoundPref(!upState.soundEnabled);
        B().emitCA4Event && B().emitCA4Event('ca4:study-updated', { source: 'sound' });
        B().showToast(upState.soundEnabled ? 'Đã bật âm báo 5 phút cuối.' : 'Đã tắt âm báo cuối giờ.');
        return;
      }

      if (e.target.closest('#btn-shortcut-help')) {
        openShortcutHelpModal();
        return;
      }

      if (e.target.closest('#btn-scratchpad')) {
        openScratchpadModal();
        return;
      }

      if (e.target.closest('#btn-highlight-text')) {
        highlightCurrentSelection();
        return;
      }

      if (e.target.closest('#btn-clear-highlights')) {
        clearAllHighlights();
        return;
      }

      if (e.target.closest('#btn-search-reset-filters')) {
        upState.searchQuery = '';
        upState.searchTopic = 'all';
        upState.searchType = 'all';
        upState.searchLevel = 'all';
        upState.searchOnly2025 = false;
        upState.searchPage = 1;
        const stage = $('smart-hub-stage');
        if (stage) {
          stage.innerHTML = '';
          renderSearchTab(stage);
        }
        return;
      }

      if (e.target.closest('#btn-search-print')) {
        const { filtered } = getFilteredSearchEntries();
        if (!filtered.length) {
          B().showToast('Chưa có câu hỏi nào khớp bộ lọc để in.');
          return;
        }
        window.print();
        return;
      }

      if (e.target.closest('#btn-search-launch-quiz')) {
        const { filtered } = getFilteredSearchEntries();
        if (!filtered.length) {
          B().showToast('Chưa có câu hỏi nào khớp bộ lọc để tạo đề.');
          return;
        }
        const pool = filtered.slice().map((e) => e.q);
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = pool[i];
          pool[i] = pool[j];
          pool[j] = tmp;
        }
        const selected = pool.slice(0, Math.min(30, pool.length)).map((q, idx) => Object.assign({}, q, { id: idx + 1 }));
        B().startExam({
          id: 'quick-search-' + Date.now(),
          code: `LUYỆN LỌC (${selected.length} câu)`,
          title: `Đề luyện từ kết quả tra cứu (${selected.length} câu)`,
          mcqOnly: true,
          isQuickExam: true,
          mcqMinutes: Math.max(10, Math.round(selected.length * 1.5)),
          mcqMaxScore: 70,
          essay: { title: 'Chế độ Chỉ thi Trắc nghiệm — Luyện từ Tra cứu', minWords: 500 },
          questions: selected
        });
        return;
      }

      if (e.target.closest('#btn-essay-snapshots')) {
        openSnapshotsModal();
        return;
      }

      if (e.target.closest('#btn-essay-citations')) {
        openEssayCitationsModal();
        return;
      }

      if (e.target.closest('#btn-tts-pause')) {
        togglePauseVietnameseSpeech();
        return;
      }

      if (e.target.closest('#btn-tts-stop')) {
        stopVietnameseSpeech();
        return;
      }

      if (e.target.closest('#btn-exam-star')) {
        const active = B().state.activeExam;
        const q = active && active.questions && active.questions[B().state.currentQuestionIndex];
        if (q) {
          const key = makeQuestionKey(q);
          toggleStarredQuestion(key);
          const btn = $('btn-exam-star');
          if (btn) {
            const on = isStarredQuestion(key);
            btn.textContent = on ? '★ Đã lưu thẻ' : '☆ Lưu thẻ';
            btn.classList.toggle('btn-secondary', on);
            btn.classList.toggle('btn-outline', !on);
          }
        }
        return;
      }

      if (e.target.closest('#btn-ana-print')) {
        window.print();
        return;
      }

      if (e.target.closest('#btn-exam-speak-q')) {
        const active = B().state.activeExam;
        const q = active && active.questions && active.questions[B().state.currentQuestionIndex];
        if (q) speakVietnameseText(buildQuestionSpeechText(q, 'question'), `Đang đọc Câu ${q.id}...`);
        return;
      }

      if (e.target.closest('#btn-essay-speak-prompt')) {
        const es = B().state.activeExam && B().state.activeExam.essay;
        if (es) {
          const text = `Đề bài tự luận: ${es.title}. Ngữ liệu: ${es.stimulus || ''}. Yêu cầu: ${es.question || ''}`;
          speakVietnameseText(text, 'Đang đọc đề Tự luận...');
        }
        return;
      }

      const speakRevBtn = e.target.closest('[data-speak-review-qid]');
      if (speakRevBtn) {
        const qid = parseInt(speakRevBtn.dataset.speakReviewQid, 10);
        const revExam = upState.lastReviewExam || B().state.activeExam;
        let q = revExam && revExam.questions && revExam.questions.find((x) => x.id === qid);
        if (!q && window.CA4_OFFICIAL_REF_2026) {
          q = (window.CA4_OFFICIAL_REF_2026.questions || []).find((x) => x.id === qid);
        }
        if (q) speakVietnameseText(buildQuestionSpeechText(q, 'full'), `Đang đọc Câu ${q.id} & đáp án...`);
        return;
      }

      const speakKeyBtn = e.target.closest('[data-speak-qkey]');
      if (speakKeyBtn) {
        ensureBankIndexes();
        const key = speakKeyBtn.dataset.speakQkey;
        const q = (questionByKeyCache && questionByKeyCache.get(key)) ||
          (getMistakeStats().all.find((m) => m.qKey === key) || {}).question;
        if (q) speakVietnameseText(buildQuestionSpeechText(q, 'full'), 'Đang đọc câu hỏi & đáp án...');
        return;
      }

      if (e.target.closest('#btn-md-speak') && upState.mistakeDrill) {
        const md = upState.mistakeDrill;
        const q = md.items[md.idx];
        if (q) speakVietnameseText(buildQuestionSpeechText(q, md.passedCurrent ? 'full' : 'question'), 'Đang đọc câu ôn sai...');
        return;
      }

      if (e.target.closest('#btn-fc-speak')) {
        const { filtered } = getFilteredFlashcardItems();
        const q = filtered[upState.fcIdx];
        if (q) {
          const speech = upState.fcFlipped
            ? buildQuestionSpeechText(q, 'full')
            : buildQuestionSpeechText(q, 'question');
          speakVietnameseText(speech, upState.fcFlipped ? 'Đang đọc câu & đáp án...' : 'Đang đọc câu hỏi...');
        }
        return;
      }

      if (e.target.closest('#btn-topic-speak')) {
        const tq = B().state.topicQuiz;
        const q = tq && tq.filteredItems && tq.filteredItems[tq.idx];
        if (q) {
          speakVietnameseText(
            buildQuestionSpeechText(q, tq.passedCurrent ? 'full' : 'question'),
            tq.passedCurrent ? 'Đang đọc câu & đáp án...' : 'Đang đọc câu hỏi...'
          );
        }
        return;
      }

      if (e.target.closest('#btn-topic-star')) {
        const tq = B().state.topicQuiz;
        const q = tq && tq.filteredItems && tq.filteredItems[tq.idx];
        if (q) {
          const key = makeQuestionKey(q);
          toggleStarredQuestion(key);
          const btn = $('btn-topic-star');
          if (btn) btn.textContent = isStarredQuestion(key) ? '★ Đã lưu thẻ' : '☆ Lưu thẻ';
        }
        return;
      }

      if (e.target.closest('#btn-print-essay')) {
        window.print();
        return;
      }

      if (e.target.closest('[data-mistake-reset-filter]')) {
        upState.mistakeQuery = '';
        upState.mistakeTopicFilter = 'all';
        upState.mistakeShowResolved = false;
        upState.mistakeSort = 'count';
        upState.mistakeLimit = 40;
        const inp = $('mistake-search-input');
        if (inp) inp.value = '';
        const sel = $('mistake-sort-select');
        if (sel) sel.value = 'count';
        updateMistakeBankDom($('smart-hub-stage'));
        return;
      }

      // Mistake Bank actions
      const mStatusBtn = e.target.closest('[data-mistake-status]');
      if (mStatusBtn) {
        upState.mistakeShowResolved = mStatusBtn.dataset.mistakeStatus === 'done';
        upState.mistakeLimit = 60;
        updateMistakeBankDom($('smart-hub-stage'));
        return;
      }

      const mTopicBtn = e.target.closest('[data-mistake-topic]');
      if (mTopicBtn) {
        upState.mistakeTopicFilter = mTopicBtn.dataset.mistakeTopic;
        upState.mistakeLimit = 60;
        updateMistakeBankDom($('smart-hub-stage'));
        return;
      }

      if (e.target.closest('#btn-mistake-load-more')) {
        upState.mistakeLimit += 60;
        updateMistakeBankDom($('smart-hub-stage'));
        return;
      }

      const resBtn = e.target.closest('[data-resolve-mistake]');
      if (resBtn) {
        markMistakeResolved(resBtn.dataset.resolveMistake, true);
        renderSmartHub();
        B().showToast('Đã đánh dấu câu hỏi là Đã nắm vững.');
        return;
      }

      const unresBtn = e.target.closest('[data-unresolve-mistake]');
      if (unresBtn) {
        markMistakeResolved(unresBtn.dataset.unresolveMistake, false);
        renderSmartHub();
        return;
      }

      if (e.target.closest('#btn-start-mistake-drill') || e.target.closest('#btn-ana-drill-mistakes')) {
        upState.hubTab = 'mistakes';
        B().switchView('smart-hub');
        startMistakeDrill();
        return;
      }

      if (e.target.closest('#btn-launch-mistake-exam')) {
        const obj = buildQuickExamObject({ mode: 'mistakes' });
        if (obj) B().startExam(obj);
        return;
      }

      // Mistake drill interactions
      if (e.target.closest('#btn-md-exit')) {
        upState.mistakeDrill = null;
        renderSmartHub();
        return;
      }

      if (e.target.closest('#btn-md-prev') && upState.mistakeDrill && upState.mistakeDrill.idx > 0) {
        const md = upState.mistakeDrill;
        md.idx--;
        md.wrongAttempts = [];
        md.shortAttempts = 0;
        md.passedCurrent = false;
        md.revealedAnswer = false;
        md.hadMistake = false;
        md.userVal = null;
        renderSmartHub();
        return;
      }

      if (e.target.closest('#btn-md-retry-remaining')) {
        startMistakeDrill();
        return;
      }

      if (e.target.closest('#btn-md-next') && upState.mistakeDrill) {
        const md = upState.mistakeDrill;
        if (md.passedCurrent) {
          if (md.idx < md.items.length - 1) {
            md.idx++;
            md.wrongAttempts = [];
            md.shortAttempts = 0;
            md.passedCurrent = false;
            md.revealedAnswer = false;
            md.hadMistake = false;
            md.userVal = null;
          } else {
            md.finished = true;
            md.retriedCount = Math.max(0, md.items.length - md.resolvedCount);
          }
          renderSmartHub();
        }
        return;
      }

      const mdOpt = e.target.closest('[data-md-opt]');
      if (mdOpt && upState.mistakeDrill && !upState.mistakeDrill.passedCurrent) {
        if (ttsState.active) stopVietnameseSpeech();
        const md = upState.mistakeDrill;
        const q = md.items[md.idx];
        const oi = parseInt(mdOpt.dataset.mdOpt, 10);
        if (md.wrongAttempts.includes(oi)) return;
        if (oi === q.answer) {
          md.passedCurrent = true;
          recordDailyActivity('mcq', 1);
          if (!md.hadMistake) {
            markMistakeResolved(q._qKey || makeQuestionKey(q), true);
            md.resolvedCount++;
          }
        } else {
          md.wrongAttempts.push(oi);
          md.hadMistake = true;
        }
        renderSmartHub();
        return;
      }

      if (e.target.closest('#btn-md-check-short') && upState.mistakeDrill) {
        if (ttsState.active) stopVietnameseSpeech();
        const md = upState.mistakeDrill;
        const q = md.items[md.idx];
        const val = ($('md-short-input') && $('md-short-input').value) || '';
        md.userVal = val;
        if (B().isShortAnswerCorrect(q, val)) {
          md.passedCurrent = true;
          recordDailyActivity('mcq', 1);
          if (!md.hadMistake) {
            markMistakeResolved(q._qKey || makeQuestionKey(q), true);
            md.resolvedCount++;
          }
        } else {
          md.shortAttempts++;
          md.hadMistake = true;
        }
        renderSmartHub();
        return;
      }

      if (e.target.closest('#btn-md-reveal-short') && upState.mistakeDrill) {
        upState.mistakeDrill.revealedAnswer = true;
        upState.mistakeDrill.hadMistake = true;
        renderSmartHub();
        return;
      }

      // Flashcard actions
      if (e.target.closest('#btn-fc-toggle-opts')) {
        upState.fcShowOptions = !upState.fcShowOptions;
        renderSmartHub();
        return;
      }

      const fcDeckBtn = e.target.closest('[data-fc-deck]');
      if (fcDeckBtn) {
        upState.fcDeck = fcDeckBtn.dataset.fcDeck;
        upState.fcSubFilter = 'all';
        upState.fcFilter = 'all';
        upState.fcSessionQueue = null;
        upState.fcIdx = 0;
        upState.fcFlipped = false;
        upState.fcShowOptions = false;
        renderSmartHub();
        return;
      }

      const fcSubBtn = e.target.closest('[data-fc-sub]');
      if (fcSubBtn) {
        upState.fcSubFilter = fcSubBtn.dataset.fcSub || 'all';
        upState.fcIdx = 0;
        upState.fcFlipped = false;
        renderSmartHub();
        return;
      }

      const fcFilterBtn = e.target.closest('[data-fc-filter]');
      if (fcFilterBtn) {
        upState.fcFilter = fcFilterBtn.dataset.fcFilter;
        upState.fcIdx = 0;
        upState.fcFlipped = false;
        renderSmartHub();
        return;
      }

      if (e.target.closest('#btn-fc-jump')) {
        const inp = $('fc-jump-input');
        const { filtered } = getFilteredFlashcardItems();
        const targetNum = parseInt(inp && inp.value, 10);
        if (!isNaN(targetNum) && targetNum >= 1 && targetNum <= filtered.length) {
          upState.fcIdx = targetNum - 1;
          upState.fcFlipped = false;
          renderSmartHub();
        }
        return;
      }

      if (e.target.closest('#btn-fc-hint')) {
        upState.fcShowHint = !upState.fcShowHint;
        renderSmartHub();
        return;
      }

      if (e.target.closest('#btn-fc-autoplay')) {
        if (upState.fcAutoPlay) {
          stopFcAutoPlay();
          stopVietnameseSpeech();
          B().showToast('Đã dừng chế độ Tự học bằng giọng nói.');
        } else {
          upState.fcAutoPlay = true;
          renderSmartHub();
          B().showToast('Bật chế độ Tự học: Đọc câu hỏi → 2.2s tự nhẩm → Lật đáp án → Chuyển thẻ.');
          runFcAutoPlayStep();
        }
        return;
      }

      if (e.target.closest('#btn-fc-study-due')) {
        upState.fcFilter = 'due';
        upState.fcIdx = 0;
        upState.fcFlipped = false;
        upState.fcShowHint = false;
        renderSmartHub();
        return;
      }

      if (e.target.closest('[data-cs-reset-filter]')) {
        upState.csCat = 'all';
        upState.csQuery = '';
        const inp = $('cs-search-input');
        if (inp) inp.value = '';
        updateCheatSheetDom($('smart-hub-stage'));
        return;
      }

      const csCatBtn = e.target.closest('[data-cs-cat]');
      if (csCatBtn) {
        upState.csCat = csCatBtn.dataset.csCat || 'all';
        updateCheatSheetDom($('smart-hub-stage'));
        return;
      }

      if (e.target.closest('#btn-cs-blind-toggle')) {
        upState.csBlind = !upState.csBlind;
        upState.csRevealed = {};
        updateCheatSheetDom($('smart-hub-stage'));
        return;
      }

      const csRevealEl = e.target.closest('[data-cs-reveal]');
      if (csRevealEl && upState.csBlind) {
        toggleCheatSheetRevealEl(csRevealEl);
        return;
      }

      const csMasterBtn = e.target.closest('[data-cs-toggle-master]');
      if (csMasterBtn) {
        const id = csMasterBtn.dataset.csToggleMaster;
        const m = Object.assign({}, getCheatMasteredMap());
        if (m[id]) delete m[id];
        else m[id] = Date.now();
        writeJsonStorage(STORAGE_CHEATSHEET_MASTERED_KEY, m);
        recordDailyActivity('flashcard', m[id] ? 1 : 0);
        B().emitCA4Event && B().emitCA4Event('ca4:study-updated', { source: 'cheatsheet' });
        updateCheatSheetDom($('smart-hub-stage'));
        return;
      }

      if (e.target.closest('#btn-cs-quick-drill')) {
        const bank = window.CA4_MASTER_BANK || {};
        const numShorts = (bank.shortPool || []).filter((q) => /\d|bao nhiêu|thời hạn|tuổi|nhiệm kỳ|tỉnh|bộ|cấp|điều|nghị quyết/i.test(q.prompt || ''));
        const pool = numShorts.length >= 10 ? numShorts : (bank.shortPool || []);
        const pick = pool.slice().sort(() => Math.random() - 0.5).slice(0, 10).map((q, idx) => Object.assign({}, q, { id: idx + 1, type: 'short' }));
        if (!pick.length) return;
        B().startExam({
          id: 'quick-memory-10-' + Date.now(),
          code: 'NHỚ NHANH (10 câu mốc số)',
          title: 'Kiểm tra thần tốc 10 câu mốc số & pháp luật',
          mcqOnly: true,
          isQuickExam: true,
          mcqMinutes: 8,
          mcqMaxScore: 70,
          essay: { title: 'Test nhanh mốc số', minWords: 500 },
          questions: pick
        });
        return;
      }

      if (e.target.closest('#fc-card-el') || e.target.closest('#btn-fc-flip')) {
        if (e.target.closest('[data-star-q]') || e.target.closest('#btn-fc-toggle-opts') || e.target.closest('#btn-fc-hint')) return;
        upState.fcFlipped = !upState.fcFlipped;
        const cardEl = $('fc-card-el');
        if (cardEl) cardEl.classList.toggle('is-flipped', upState.fcFlipped);
        return;
      }

      if (e.target.closest('#btn-fc-prev')) {
        const { filtered } = getFilteredFlashcardItems();
        if (filtered.length) {
          upState.fcIdx = upState.fcIdx > 0 ? upState.fcIdx - 1 : filtered.length - 1;
          upState.fcFlipped = false;
          renderSmartHub();
        }
        return;
      }

      if (e.target.closest('#btn-fc-next')) {
        const { filtered } = getFilteredFlashcardItems();
        if (filtered.length) {
          upState.fcIdx = (upState.fcIdx + 1) % filtered.length;
          upState.fcFlipped = false;
          renderSmartHub();
        }
        return;
      }

      if (e.target.closest('#btn-fc-shuffle')) {
        const { rawItems } = getFilteredFlashcardItems();
        if (rawItems.length) {
          const keys = rawItems.map((q) => q._qKey);
          for (let i = keys.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = keys[i];
            keys[i] = keys[j];
            keys[j] = tmp;
          }
          upState.fcSessionQueue = { deck: upState.fcDeck, keys: keys };
          upState.fcIdx = 0;
          upState.fcFlipped = false;
          renderSmartHub();
          B().showToast(`Đã xáo trộn ${rawItems.length} thẻ ghi nhớ.`);
        }
        return;
      }

      if (e.target.closest('#btn-fc-reset-order')) {
        upState.fcSessionQueue = null;
        upState.fcIdx = 0;
        upState.fcFlipped = false;
        renderSmartHub();
        B().showToast('Đã khôi phục thứ tự chuẩn Đề 6/2026 BCA.');
        return;
      }

      const fcRateBtn = e.target.closest('[data-fc-rate]');
      if (fcRateBtn) {
        const key = fcRateBtn.dataset.fcKey;
        const rate = fcRateBtn.dataset.fcRate;
        const map = getFlashcardProgressMap();
        const prev = getFlashcardEntry(map, key);
        const now = Date.now();
        let nextEntry;
        if (rate === 'learning') {
          nextEntry = { status: 'learning', reps: 0, dueAt: now + 60 * 1000, updatedAt: now };
        } else if (rate === 'review') {
          nextEntry = { status: 'review', reps: Math.max(1, prev.reps), dueAt: now + 10 * 60 * 1000, updatedAt: now };
        } else {
          const nextReps = prev.reps + 1;
          const days = Math.pow(2, Math.min(5, nextReps - 1));
          nextEntry = { status: 'mastered', reps: nextReps, dueAt: now + days * 24 * 60 * 60 * 1000, updatedAt: now };
        }
        map[key] = nextEntry;
        writeJsonStorage(STORAGE_FLASHCARD_KEY, map);
        recordDailyActivity('flashcard', 1);
        B().emitCA4Event && B().emitCA4Event('ca4:study-updated', { source: 'flashcard' });

        // Spaced repetition session re-queuing for 'learning' and 'review'
        if (rate === 'learning' || rate === 'review') {
          const { rawItems, filtered } = getFilteredFlashcardItems();
          const curKeys =
            upState.fcSessionQueue && upState.fcSessionQueue.deck === upState.fcDeck
              ? upState.fcSessionQueue.keys.slice()
              : rawItems.map((q) => q._qKey);
          const pos = curKeys.indexOf(key);
          if (pos >= 0) {
            curKeys.splice(pos, 1);
            const offset = rate === 'learning' ? 4 : 14;
            const insertAt = Math.min(curKeys.length, pos + offset);
            curKeys.splice(insertAt, 0, key);
            upState.fcSessionQueue = { deck: upState.fcDeck, keys: curKeys };
          }
          if (upState.fcFilter === 'review' || upState.fcIdx >= filtered.length - 1) {
            upState.fcIdx = filtered.length > 1 ? (upState.fcIdx + 1) % filtered.length : 0;
          }
        } else {
          const { filtered } = getFilteredFlashcardItems();
          if (upState.fcFilter !== 'todo' && upState.fcFilter !== 'review' && upState.fcFilter !== 'due') {
            if (filtered.length && upState.fcIdx >= filtered.length - 1) {
              B().showToast('🎉 Bạn đã hoàn thành trọn vẹn 1 lượt duyệt bộ Flashcard!');
              upState.fcIdx = 0;
            } else {
              upState.fcIdx++;
            }
          }
        }
        upState.fcFlipped = false;
        renderSmartHub();
        return;
      }

      // Star & Search Pagination
      const starBtn = e.target.closest('[data-star-q]');
      if (starBtn) {
        toggleStarredQuestion(starBtn.dataset.starQ);
        renderSmartHub();
        return;
      }

      const sPageBtn = e.target.closest('[data-search-page]');
      if (sPageBtn && !sPageBtn.disabled) {
        upState.searchPage = parseInt(sPageBtn.dataset.searchPage, 10);
        renderSmartHub();
      }
    });

    // Global keyboard shortcuts for Flashcard & Shortcut Help (?)
    document.addEventListener('keydown', (e) => {
      const modalOpen = !$('modal-backdrop').classList.contains('hidden');
      if (modalOpen) return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === '?') {
        openShortcutHelpModal();
        return;
      }
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const activeView = document.querySelector('.view.active');
        const searchEl = activeView && activeView.querySelector('input[type="text"].exam-search-input, input[type="search"]');
        if (searchEl) {
          e.preventDefault();
          searchEl.focus();
          return;
        }
      }
      const lowerKey = String(e.key).toLowerCase();
      if (lowerKey === 'r' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const v = B().state.currentView;
        if (v === 'exam-mcq' && $('btn-exam-speak-q')) { $('btn-exam-speak-q').click(); return; }
        if (v === 'topic-practice' && $('btn-topic-speak')) { $('btn-topic-speak').click(); return; }
        if (v === 'smart-hub' && upState.hubTab === 'flashcards' && $('btn-fc-speak')) { $('btn-fc-speak').click(); return; }
      }
      if (lowerKey === 's' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const v = B().state.currentView;
        if (v === 'exam-mcq' && $('btn-exam-star')) { $('btn-exam-star').click(); return; }
        if (v === 'topic-practice' && $('btn-topic-star')) { $('btn-topic-star').click(); return; }
      }

      if (B().state.currentView === 'smart-hub' && upState.hubTab === 'mistakes' && upState.mistakeDrill && !upState.mistakeDrill.finished) {
        const md = upState.mistakeDrill;
        if (e.key === 'ArrowLeft') {
          const prev = $('btn-md-prev');
          if (prev && !prev.disabled) prev.click();
        } else if (e.key === 'ArrowRight') {
          const next = $('btn-md-next');
          if (next && !next.disabled) next.click();
        } else if (!md.passedCurrent) {
          const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
          const oi = keyMap[String(e.key).toLowerCase()];
          if (typeof oi === 'number') {
            const optEl = document.querySelector(`[data-md-opt="${oi}"]`);
            if (optEl) optEl.click();
          }
        }
      } else if (B().state.currentView === 'smart-hub' && upState.hubTab === 'flashcards') {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          const btn = $('btn-fc-flip');
          if (btn) btn.click();
        } else if (e.key === 'ArrowLeft') {
          const prev = $('btn-fc-prev');
          if (prev) prev.click();
        } else if (e.key === 'ArrowRight') {
          const next = $('btn-fc-next');
          if (next) next.click();
        } else if (['1', '2', '3'].includes(e.key)) {
          const idx = parseInt(e.key, 10) - 1;
          const rateBtns = document.querySelectorAll('[data-fc-rate]');
          if (rateBtns[idx]) rateBtns[idx].click();
        }
      }
    });

    // Hook custom events emitted by app.js
    document.addEventListener('change', (e) => {
      if (e.target && e.target.id === 'tts-rate-select') {
        ttsState.rate = parseFloat(e.target.value) || 1;
        writeJsonStorage(STORAGE_TTS_RATE_KEY, ttsState.rate);
        if (ttsState.currentAudio) {
          ttsState.currentAudio.playbackRate = ttsState.rate;
        }
        B().emitCA4Event && B().emitCA4Event('ca4:study-updated', { source: 'tts' });
        B().showToast(`Đã đặt tốc độ đọc: ${ttsState.rate}x`);
      }
    });

    document.addEventListener('ca4:speak-essay-sample', (e) => {
      const es = e.detail && e.detail.essay;
      if (!es) return;
      const sampleNodes = document.querySelectorAll('#modal-body .sample-essay-panel:not(.hidden) .sample-essay-prose p, #modal-body .sample-essay-prose p');
      const activeOnly = document.querySelectorAll('#modal-body .sample-essay-panel:not(.hidden) .sample-essay-prose p');
      const chosenNodes = activeOnly.length ? activeOnly : sampleNodes;
      const sampleBody = Array.from(chosenNodes)
        .map((p) => p.textContent.trim())
        .filter(Boolean)
        .join('. ');
      const parts = [
        `Đề bài tự luận: ${es.title}.`,
        es.stimulus ? `Ngữ liệu: ${es.stimulus}.` : '',
        es.question ? `Yêu cầu: ${es.question}.` : '',
        sampleBody ? `Bài văn mẫu tham khảo: ${sampleBody}` : ''
      ].filter(Boolean);
      speakVietnameseText(parts.join(' '), 'Đang đọc đề & bài mẫu tự luận...');
    });

    document.addEventListener('ca4:view-changed', (e) => {
      const det = e.detail || {};
      if (!det.prevView || det.prevView !== det.viewName) {
        stopVietnameseSpeech();
      }
      const vn = det.viewName;
      if (vn === 'home') {
        renderDailyGoalStrip();
        updateMistakeBadges();
      } else if (vn === 'smart-hub') {
        renderSmartHub();
      } else if (vn === 'exam-essay') {
        const active = B().state.activeExam;
        renderEssayAnalyzer($('essay-smart-analyzer'), B().state.essayText, active && active.essay);
        updateSnapshotBadge();
        upState.chimePlayed300 = false;
        upState.chimePlayed60 = false;
      } else if (vn === 'exam-mcq') {
        upState.chimePlayed300 = false;
        upState.chimePlayed60 = false;
      }
    });

    document.addEventListener('ca4:data-synced', () => {
      mistakeStatsCache = null;
      invalidateUpgradeStorageCache();
      renderDailyGoalStrip();
      updateMistakeBadges();
      if (B().state.currentView === 'smart-hub') {
        const activeEl = document.activeElement;
        const isTypingInSearch = activeEl && activeEl.id === 'hub-search-input';
        const hasOpenDropdown = Boolean(document.querySelector('#view-smart-hub .mobile-tab-dropdown.open'));
        if (!isTypingInSearch && !hasOpenDropdown && !upState.mistakeDrill) {
          renderSmartHub();
        }
      }
    });

    document.addEventListener('ca4:apply-prefs', (e) => {
      const p = e && e.detail;
      if (!p) return;
      if (p.theme === 'dark' || p.theme === 'light') {
        applyTheme(p.theme);
      }
      if (typeof p.soundEnabled === 'boolean') {
        applySoundPref(p.soundEnabled);
      }
      if (typeof p.ttsRate === 'number' && p.ttsRate >= 0.75 && p.ttsRate <= 2) {
        ttsState.rate = p.ttsRate;
        writeJsonStorage(STORAGE_TTS_RATE_KEY, p.ttsRate);
        const sel = $('tts-rate-select');
        if (sel) sel.value = String(p.ttsRate);
      }
    });

    document.addEventListener('ca4:refresh-hub', () => {
      if (B().state.currentView === 'smart-hub') {
        renderSmartHub();
      }
    });

    let essayInputTimer = null;
    document.addEventListener('ca4:essay-input', (e) => {
      const d = e.detail || {};
      if (essayInputTimer) clearTimeout(essayInputTimer);
      essayInputTimer = setTimeout(() => {
        essayInputTimer = null;
        renderEssayAnalyzer($('essay-smart-analyzer'), d.text || '', d.essay);
        if (d.text && d.text.trim().length >= 20) {
          saveEssaySnapshot(getSnapshotsKey(), d.text, false);
        }
      }, 240);
    });

    document.addEventListener('ca4:essay-saved', () => {
      recordDailyActivity('essay', 1);
      saveEssaySnapshot(getSnapshotsKey(), B().state.essayText, true);
    });

    document.addEventListener('ca4:exam-submitted', (e) => {
      mistakeStatsCache = null;
      const rec = e.detail && e.detail.record;
      if (rec) {
        recordDailyActivity('exams', 1);
        recordDailyActivity('mcq', rec.mcqTotal || 0);
        if ((rec.essayWordCount || 0) >= 100) recordDailyActivity('essay', 1);
      }
      updateMistakeBadges();
    });

    document.addEventListener('ca4:answer-selected', () => {
      if (ttsState.active) stopVietnameseSpeech();
    });

    document.addEventListener('ca4:topic-answered', () => {
      if (ttsState.active) stopVietnameseSpeech();
      mistakeStatsCache = null;
      recordDailyActivity('mcq', 1);
      updateMistakeBadges();
    });

    document.addEventListener('ca4:topic-stage-rendered', (e) => {
      const q = e.detail && e.detail.question;
      const btn = $('btn-topic-star');
      if (btn && q) {
        const key = makeQuestionKey(q);
        btn.textContent = isStarredQuestion(key) ? '★ Đã lưu thẻ' : '☆ Lưu thẻ';
      }
    });

    document.addEventListener('ca4:result-rendered', (e) => {
      const d = e.detail || {};
      upState.lastReviewExam = d.exam || null;
      if (!d.isMcqOnly && d.essayText && $('result-essay-diagnostic')) {
        renderEssayAnalyzer($('result-essay-diagnostic'), d.essayText, d.exam && d.exam.essay);
      }
    });

    document.addEventListener('ca4:collect-export', (e) => {
      const box = e.detail && e.detail.extraData;
      if (!box) return;
      box.flashcardProgress = readJsonStorage(STORAGE_FLASHCARD_KEY, {});
      box.resolvedMistakes = readJsonStorage(STORAGE_RESOLVED_MISTAKES_KEY, {});
      box.starredFlashcards = readJsonStorage(STORAGE_STARRED_KEY, {});
      box.cheatsheetMastered = readJsonStorage(STORAGE_CHEATSHEET_MASTERED_KEY, {});
      box.examScratchpad = readJsonStorage(STORAGE_SCRATCHPAD_KEY, {});
      box.examScratchpadMeta = readJsonStorage(STORAGE_SCRATCHPAD_META_KEY, {});
      box.dailyActivity = readJsonStorage(STORAGE_DAILY_KEY, {});
      box.studyGoals = readJsonStorage(STORAGE_GOALS_KEY, null);
      box.essaySnapshots = readJsonStorage(STORAGE_SNAPSHOTS_KEY, {});
      box.soundEnabled = Boolean(upState.soundEnabled);
      box.ttsRate = Number(ttsState.rate) || 1;
    });

    document.addEventListener('ca4:restore-import', (e) => {
      const ex = e.detail && e.detail.extraData;
      if (!ex || typeof ex !== 'object') return;
      if (ex.flashcardProgress) writeJsonStorage(STORAGE_FLASHCARD_KEY, Object.assign({}, readJsonStorage(STORAGE_FLASHCARD_KEY, {}), ex.flashcardProgress));
      if (ex.resolvedMistakes) writeJsonStorage(STORAGE_RESOLVED_MISTAKES_KEY, Object.assign({}, readJsonStorage(STORAGE_RESOLVED_MISTAKES_KEY, {}), ex.resolvedMistakes));
      if (ex.starredFlashcards) writeJsonStorage(STORAGE_STARRED_KEY, Object.assign({}, readJsonStorage(STORAGE_STARRED_KEY, {}), ex.starredFlashcards));
      if (ex.cheatsheetMastered) writeJsonStorage(STORAGE_CHEATSHEET_MASTERED_KEY, Object.assign({}, readJsonStorage(STORAGE_CHEATSHEET_MASTERED_KEY, {}), ex.cheatsheetMastered));
      if (ex.examScratchpad && typeof ex.examScratchpad === 'object') writeJsonStorage(STORAGE_SCRATCHPAD_KEY, ex.examScratchpad);
      if (ex.examScratchpadMeta && typeof ex.examScratchpadMeta === 'object') writeJsonStorage(STORAGE_SCRATCHPAD_META_KEY, ex.examScratchpadMeta);
      if (ex.dailyActivity) writeJsonStorage(STORAGE_DAILY_KEY, Object.assign({}, readJsonStorage(STORAGE_DAILY_KEY, {}), ex.dailyActivity));
      if (ex.studyGoals) writeJsonStorage(STORAGE_GOALS_KEY, ex.studyGoals);
      if (ex.essaySnapshots) writeJsonStorage(STORAGE_SNAPSHOTS_KEY, Object.assign({}, readJsonStorage(STORAGE_SNAPSHOTS_KEY, {}), ex.essaySnapshots));
      mistakeStatsCache = null;
      renderDailyGoalStrip();
      updateMistakeBadges();
      if (B().state.currentView === 'smart-hub' && !upState.mistakeDrill) {
        const stage = $('smart-hub-stage');
        if (stage) {
          if (upState.hubTab === 'mistakes' && $('mistake-list-container')) updateMistakeBankDom(stage);
          else if (upState.hubTab === 'cheatsheet' && $('cs-grid')) updateCheatSheetDom(stage);
          else if (upState.hubTab === 'analytics') renderAnalyticsTab(stage);
        }
      }
    });

    document.addEventListener('ca4:star-batch', (e) => {
      const list = (e.detail && Array.isArray(e.detail.questions)) ? e.detail.questions : [];
      if (!list.length) return;
      const map = getStarredMap();
      let added = 0;
      const now = Date.now();
      list.forEach((q) => {
        const k = q._qKey || makeQuestionKey(q);
        if (!map[k]) {
          map[k] = now;
          added++;
        }
      });
      writeJsonStorage(STORAGE_STARRED_KEY, map);
      B().emitCA4Event && B().emitCA4Event('ca4:study-updated', { source: 'starred' });
      B().showToast(added ? `Đã lưu thêm ${added} câu sai vào bộ Flashcard cá nhân!` : 'Tất cả câu sai này đã có sẵn trong Flashcard đã lưu.');
    });

    document.addEventListener('ca4:mcq-rendered', (e) => {
      const q = e && e.detail && e.detail.question;
      const btn = $('btn-exam-star');
      if (!q || !btn) return;
      const on = isStarredQuestion(makeQuestionKey(q));
      btn.textContent = on ? '★ Đã lưu thẻ' : '☆ Lưu thẻ';
      btn.classList.toggle('btn-secondary', on);
      btn.classList.toggle('btn-outline', !on);
    });

    document.addEventListener('ca4:topic-stage-rendered', (e) => {
      const q = e && e.detail && e.detail.question;
      const btn = $('btn-topic-star');
      if (!q || !btn) return;
      const on = isStarredQuestion(makeQuestionKey(q));
      btn.textContent = on ? '★ Đã lưu thẻ' : '☆ Lưu thẻ';
      btn.classList.toggle('btn-secondary', on);
      btn.classList.toggle('btn-outline', !on);
    });

    document.addEventListener('ca4:study-updated', (e) => {
      const src = e && e.detail && e.detail.source;
      if (src === 'history' || src === 'mistakes') {
        mistakeStatsCache = null;
        updateMistakeBadges();
      }
    });

    // Adaptive multi-device controller: mobile bottom nav, MCQ slide-up drawer, collapsible exam tools, live progress bar & keyboard detection
    (function initAdaptiveUI() {
      const root = document.documentElement;
      const body = document.body;
      const bottomNav = $('mobile-bottom-nav');
      const mobileMistakeBadge = $('mobile-mistake-badge');
      const navMistakeBadge = $('mistake-nav-badge');
      const mcqSidebar = $('mcq-sidebar-drawer') || document.querySelector('#view-exam-mcq .mcq-sidebar');
      const mcqBackdrop = $('mcq-drawer-backdrop');
      const mcqCloseBtn = $('btn-close-mcq-drawer');
      const mobileGridBtnEl = $('btn-mobile-jump-grid');
      const examHeader = $('exam-header');
      const toolsToggleBtn = $('btn-exam-tools-toggle');
      const examProgressFill = $('exam-progress-fill');

      const syncDeviceAttr = () => {
        const w = window.innerWidth || 1280;
        root.dataset.device = w <= 600 ? 'phone' : w <= 1024 ? 'tablet' : 'desktop';
        if (w > 960) closeMcqDrawer();
        if (w > 720 && examHeader) {
          examHeader.classList.remove('tools-open');
          if (toolsToggleBtn) toolsToggleBtn.setAttribute('aria-expanded', 'false');
        }
      };

      const openMcqDrawer = () => {
        if (!mcqSidebar || !mcqBackdrop) return;
        mcqBackdrop.classList.remove('hidden');
        mcqSidebar.classList.add('drawer-open');
        body.style.overflow = 'hidden';
        if (typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(() => mcqBackdrop.classList.add('open'));
        } else {
          mcqBackdrop.classList.add('open');
        }
      };

      const closeMcqDrawer = () => {
        if (!mcqSidebar || !mcqBackdrop) return;
        mcqSidebar.classList.remove('drawer-open');
        mcqBackdrop.classList.remove('open');
        body.style.overflow = '';
        setTimeout(() => {
          if (!mcqBackdrop.classList.contains('open')) {
            mcqBackdrop.classList.add('hidden');
          }
        }, 260);
      };

      if (mobileGridBtnEl && mcqSidebar && mcqBackdrop) {
        mobileGridBtnEl.addEventListener(
          'click',
          (ev) => {
            if (window.innerWidth <= 960) {
              ev.stopImmediatePropagation();
              if (mcqSidebar.classList.contains('drawer-open')) closeMcqDrawer();
              else openMcqDrawer();
            }
          },
          true
        );
      }

      if (mcqCloseBtn) mcqCloseBtn.addEventListener('click', closeMcqDrawer);
      if (mcqBackdrop) mcqBackdrop.addEventListener('click', closeMcqDrawer);
      if (mcqSidebar) {
        mcqSidebar.addEventListener('click', (ev) => {
          if (window.innerWidth <= 960 && ev.target && ev.target.closest && ev.target.closest('.q-nav-btn, #btn-submit-exam')) {
            closeMcqDrawer();
          }
        });
      }

      if (toolsToggleBtn && examHeader) {
        toolsToggleBtn.addEventListener('click', () => {
          const opened = examHeader.classList.toggle('tools-open');
          toolsToggleBtn.setAttribute('aria-expanded', opened ? 'true' : 'false');
        });
      }

      document.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && mcqSidebar && mcqSidebar.classList.contains('drawer-open')) {
          closeMcqDrawer();
        }
      });

      const syncBottomNavActive = (viewName) => {
        const isExam = viewName === 'exam-essay' || viewName === 'exam-mcq';
        body.classList.toggle('in-exam-mode', isExam);
        if (bottomNav) {
          bottomNav.querySelectorAll('.mbn-item').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.view === viewName);
          });
        }
        if (examHeader && !isExam) {
          examHeader.classList.remove('tools-open');
          if (toolsToggleBtn) toolsToggleBtn.setAttribute('aria-expanded', 'false');
        }
        if (viewName !== 'exam-mcq') closeMcqDrawer();
        syncExamProgressBar(viewName);
      };

      if (bottomNav) {
        bottomNav.addEventListener('click', (ev) => {
          const btn = ev.target && ev.target.closest ? ev.target.closest('.mbn-item') : null;
          if (!btn || !btn.dataset.view) return;
          B().switchView(btn.dataset.view);
        });
      }

      const syncMistakeMirror = () => {
        if (!mobileMistakeBadge || !navMistakeBadge) return;
        mobileMistakeBadge.textContent = navMistakeBadge.textContent || '0';
        mobileMistakeBadge.classList.toggle('hidden', navMistakeBadge.classList.contains('hidden'));
      };

      const syncExamProgressBar = (viewName) => {
        if (!examProgressFill) return;
        const activeView = viewName || (B().state && B().state.currentView) || '';
        if (activeView === 'exam-essay') {
          const wf = $('word-progress-fill');
          examProgressFill.style.width = (wf && wf.style.width) || '0%';
        } else if (activeView === 'exam-mcq') {
          const ans = parseInt(($('mcq-answered-count') && $('mcq-answered-count').textContent) || '0', 10) || 0;
          const tot = parseInt(($('mcq-total-count') && $('mcq-total-count').textContent) || '60', 10) || 60;
          const pct = Math.max(0, Math.min(100, Math.round((ans / Math.max(1, tot)) * 100)));
          examProgressFill.style.width = pct + '%';
          if (mobileGridBtnEl) {
            mobileGridBtnEl.textContent = `Lưới ${ans}/${tot}`;
          }
        } else {
          examProgressFill.style.width = '0%';
        }
      };

      document.addEventListener('ca4:view-changed', (ev) => {
        syncBottomNavActive((ev && ev.detail && ev.detail.viewName) || '');
      });

      if (typeof MutationObserver !== 'undefined') {
        const wordFill = $('word-progress-fill');
        if (wordFill) {
          new MutationObserver(() => syncExamProgressBar('exam-essay')).observe(wordFill, { attributes: true, attributeFilter: ['style'] });
        }
        const ansEl = $('mcq-answered-count');
        const totEl = $('mcq-total-count');
        if (ansEl) {
          new MutationObserver(() => syncExamProgressBar('exam-mcq')).observe(ansEl, { childList: true, characterData: true, subtree: true });
        }
        if (totEl) {
          new MutationObserver(() => syncExamProgressBar('exam-mcq')).observe(totEl, { childList: true, characterData: true, subtree: true });
        }
        if (navMistakeBadge) {
          new MutationObserver(syncMistakeMirror).observe(navMistakeBadge, { attributes: true, childList: true, subtree: true, attributeFilter: ['class'] });
        }
      }

      // Detect mobile virtual keyboard open via visualViewport so bottom bar never blocks inputs
      if (window.visualViewport) {
        let baseH = window.visualViewport.height;
        window.addEventListener('orientationchange', () => {
          setTimeout(() => {
            baseH = window.visualViewport ? window.visualViewport.height : window.innerHeight;
          }, 250);
        });
        let vvTick = false;
        const onVvResize = () => {
          vvTick = false;
          const curH = window.visualViewport.height;
          if (curH > baseH) baseH = curH;
          const isPhoneOrTablet = window.innerWidth <= 960;
          const shrunk = baseH - curH > 140;
          const el = document.activeElement;
          const typing = el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
          body.classList.toggle('keyboard-open', Boolean(isPhoneOrTablet && shrunk && typing));
        };
        const scheduleVvResize = () => {
          if (vvTick) return;
          vvTick = true;
          if (window.requestAnimationFrame) window.requestAnimationFrame(onVvResize);
          else onVvResize();
        };
        window.visualViewport.addEventListener('resize', scheduleVvResize, { passive: true });
        document.addEventListener('focusout', () => setTimeout(scheduleVvResize, 120), { passive: true });
      }

      let rzTimer = null;
      window.addEventListener('resize', () => {
        clearTimeout(rzTimer);
        rzTimer = setTimeout(syncDeviceAttr, 120);
      }, { passive: true });

      syncDeviceAttr();
      syncMistakeMirror();
      syncBottomNavActive((B().state && B().state.currentView) || 'home');

      // Mobile Top Navbar Dropdown Toggle (<= 960px)
      const siteHeader = $('main-header');
      const mobileNavToggle = $('btn-mobile-nav-toggle');
      const mainNavMenu = $('main-nav-menu');
      const closeMobileNav = () => {
        if (!siteHeader) return;
        siteHeader.classList.remove('nav-open');
        if (mobileNavToggle) {
          mobileNavToggle.setAttribute('aria-expanded', 'false');
          const ico = mobileNavToggle.querySelector('.mnt-ico');
          if (ico) ico.textContent = '☰';
        }
      };
      if (mobileNavToggle && siteHeader && mainNavMenu) {
        mobileNavToggle.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const open = siteHeader.classList.toggle('nav-open');
          mobileNavToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
          const ico = mobileNavToggle.querySelector('.mnt-ico');
          if (ico) ico.textContent = open ? '✕' : '☰';
        });
        mainNavMenu.addEventListener('click', (ev) => {
          if (ev.target && ev.target.closest && ev.target.closest('button')) {
            closeMobileNav();
          }
        });
        document.addEventListener('click', (ev) => {
          if (siteHeader.classList.contains('nav-open') && ev.target && ev.target.closest && !ev.target.closest('#main-header')) {
            closeMobileNav();
          }
        });
        document.addEventListener('keydown', (ev) => {
          if (ev.key === 'Escape') closeMobileNav();
        });
        let navRzTimer = null;
        window.addEventListener('resize', () => {
          clearTimeout(navRzTimer);
          navRzTimer = setTimeout(() => {
            if (window.innerWidth > 960) closeMobileNav();
          }, 120);
        }, { passive: true });
      }

      // Exam phase steps collapsible dropdown on phones (<= 720px)
      const phaseSteps = document.querySelector('#exam-header .exam-phase-steps');
      if (phaseSteps) {
        phaseSteps.addEventListener('click', () => {
          if (window.innerWidth <= 720) {
            phaseSteps.classList.toggle('steps-open');
          }
        });
      }

      // Auto-convert long horizontal tab bars (.mcq-filter-tabs / .smart-hub-tabs) into sleek mobile dropdowns
      const closeAllTabDropdowns = (exceptEl) => {
        document.querySelectorAll('.mobile-tab-dropdown.open').forEach((dd) => {
          if (dd !== exceptEl) {
            dd.classList.remove('open');
            const tr = dd.querySelector('.mtd-trigger');
            if (tr) tr.setAttribute('aria-expanded', 'false');
          }
        });
      };

      const tabBarObservers = new Map();

      const cleanupDetachedTabObservers = () => {
        tabBarObservers.forEach((mo, el) => {
          if (!el || !el.isConnected) {
            try { mo.disconnect(); } catch {}
            tabBarObservers.delete(el);
          }
        });
      };

      const syncTabDropdown = (tabBar, dd) => {
        if (!tabBar || !dd || !tabBar.isConnected || !dd.isConnected) return;
        const mo = tabBarObservers.get(tabBar);
        if (mo) mo.disconnect();
        try {
          const btns = Array.from(tabBar.querySelectorAll('.filter-tab')).filter((b) => !b.classList.contains('hidden'));
          const shouldHave = btns.length >= 3;
          if (tabBar.classList.contains('has-mobile-dropdown') !== shouldHave) {
            tabBar.classList.toggle('has-mobile-dropdown', shouldHave);
          }
          const targetDisplay = shouldHave ? '' : 'none';
          if (dd.style.display !== targetDisplay) dd.style.display = targetDisplay;
          if (!shouldHave) {
            dd.dataset.sig = '';
            return;
          }
          const currentEl = dd.querySelector('.mtd-current');
          const menuEl = dd.querySelector('.mtd-menu');
          if (!currentEl || !menuEl) return;
          const activeBtn = btns.find((b) => b.classList.contains('active')) || btns[0];
          const cleanLabel = (el) => String((el && el.textContent) || '').replace(/\s+/g, ' ').trim();
          const labels = btns.map((b) => cleanLabel(b));
          const activeIdx = btns.indexOf(activeBtn);
          const nextSig = `${activeIdx}||${labels.join('||')}`;
          if (dd.dataset.sig === nextSig) return;
          dd.dataset.sig = nextSig;

          const activeLabel = labels[activeIdx] || '';
          if (currentEl.textContent !== activeLabel) currentEl.textContent = activeLabel;

          const frag = document.createDocumentFragment();
          btns.forEach((origBtn, i) => {
            const opt = document.createElement('button');
            opt.type = 'button';
            opt.className = 'mtd-option' + (i === activeIdx ? ' active' : '');
            opt.textContent = labels[i];
            opt.addEventListener('click', (ev) => {
              ev.stopPropagation();
              dd.classList.remove('open');
              const tr = dd.querySelector('.mtd-trigger');
              if (tr) tr.setAttribute('aria-expanded', 'false');
              if (origBtn !== activeBtn) origBtn.click();
            });
            frag.appendChild(opt);
          });
          menuEl.textContent = '';
          menuEl.appendChild(frag);
        } finally {
          if (mo && tabBar.isConnected) {
            mo.observe(tabBar, {
              childList: true,
              subtree: true,
              characterData: true,
              attributes: true,
              attributeFilter: ['class']
            });
          }
        }
      };

      const enhanceTabBar = (tabBar) => {
        if (!tabBar || !tabBar.isConnected || tabBar.dataset.mobileDropdownBound === '1') return;
        if (tabBar.closest('#main-header')) return;
        tabBar.dataset.mobileDropdownBound = '1';

        const dd = document.createElement('div');
        dd.className = 'mobile-tab-dropdown';
        dd.innerHTML =
          '<button type="button" class="mtd-trigger" aria-expanded="false">' +
          '<span class="mtd-current"></span>' +
          '<span class="mtd-caret" aria-hidden="true">▾</span>' +
          '</button>' +
          '<div class="mtd-menu" role="listbox"></div>';

        const trigger = dd.querySelector('.mtd-trigger');
        trigger.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const willOpen = !dd.classList.contains('open');
          closeAllTabDropdowns(dd);
          if (willOpen) syncTabDropdown(tabBar, dd);
          dd.classList.toggle('open', willOpen);
          trigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        });

        tabBar.insertAdjacentElement('afterend', dd);
        if (tabBar.style && tabBar.style.marginBottom) {
          dd.style.marginBottom = tabBar.style.marginBottom;
        }

        if (typeof MutationObserver !== 'undefined') {
          let pending = false;
          const mo = new MutationObserver(() => {
            if (!tabBar.isConnected || !dd.isConnected) {
              mo.disconnect();
              tabBarObservers.delete(tabBar);
              return;
            }
            if (pending) return;
            pending = true;
            requestAnimationFrame(() => {
              pending = false;
              syncTabDropdown(tabBar, dd);
            });
          });
          tabBarObservers.set(tabBar, mo);
        }
        syncTabDropdown(tabBar, dd);
      };

      let scanScheduled = false;
      const scanAllTabBars = () => {
        cleanupDetachedTabObservers();
        document.querySelectorAll('.mcq-filter-tabs, .smart-hub-tabs').forEach(enhanceTabBar);
      };
      scanAllTabBars();

      // Catch dynamically rendered tab bars without feedback loops
      if (typeof MutationObserver !== 'undefined') {
        const docMo = new MutationObserver((mutations) => {
          if (scanScheduled) return;
          let needsScan = false;
          for (let i = 0; i < mutations.length; i++) {
            const m = mutations[i];
            if (!m.addedNodes || !m.addedNodes.length) continue;
            const t = m.target;
            if (t && t.closest && (t.closest('.mobile-tab-dropdown') || t.closest('.toast-container') || t.closest('#exam-header'))) continue;
            for (let j = 0; j < m.addedNodes.length; j++) {
              const n = m.addedNodes[j];
              if (n && n.nodeType === 1) {
                if (
                  (n.matches && n.matches('.mcq-filter-tabs, .smart-hub-tabs')) ||
                  (n.querySelector && n.querySelector('.mcq-filter-tabs, .smart-hub-tabs'))
                ) {
                  needsScan = true;
                  break;
                }
              }
            }
            if (needsScan) break;
          }
          if (!needsScan) return;
          scanScheduled = true;
          requestAnimationFrame(() => {
            scanScheduled = false;
            scanAllTabBars();
          });
        });
        const mainRoot = document.getElementById('main-content');
        if (mainRoot) docMo.observe(mainRoot, { childList: true, subtree: true });
      }

      document.addEventListener('click', () => closeAllTabDropdowns(null));
      document.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') closeAllTabDropdowns(null);
      });
    })();

    // Smooth Back-to-Top floating button & Mobile jump-to-question-grid
    const mobileGridBtn = $('btn-mobile-jump-grid');
    if (mobileGridBtn) {
      mobileGridBtn.addEventListener('click', () => {
        const sb = document.querySelector('#view-exam-mcq .mcq-sidebar');
        if (sb && typeof sb.scrollIntoView === 'function') {
          sb.scrollIntoView({ behavior: 'smooth', block: 'start' });
          sb.classList.remove('flash-focus');
          requestAnimationFrame(() => {
            sb.classList.add('flash-focus');
            setTimeout(() => sb.classList.remove('flash-focus'), 1200);
          });
        }
      });
    }

    // Live Apple-style touch swipe with damped finger tracking & iOS edge-swipe safety
    (function bindSwipeGestures() {
      let startX = 0;
      let startY = 0;
      let startTime = 0;
      let activeZone = null;
      let activeEl = null;
      let draggingH = false;

      const resetSwipeEl = () => {
        if (!activeEl) return;
        const el = activeEl;
        el.classList.remove('is-swipe-tracking');
        el.style.transform = '';
        activeEl = null;
        draggingH = false;
      };

      document.addEventListener(
        'touchstart',
        (ev) => {
          if (!ev.touches || ev.touches.length !== 1) {
            resetSwipeEl();
            activeZone = null;
            return;
          }
          const touchX = ev.touches[0].clientX;
          // Preserve iPhone Safari native edge-swipe back/forward navigation
          if (touchX < 22 || touchX > window.innerWidth - 22) {
            resetSwipeEl();
            activeZone = null;
            return;
          }
          const t = ev.target;
          if (!t || !t.closest) {
            activeZone = null;
            return;
          }
          if (t.closest('input, textarea, select, .table-wrap, .admin-table-wrap, .mcq-filter-tabs, .main-nav, .svg-chart-wrap')) {
            activeZone = null;
            return;
          }
          if (t.closest('#fc-card-el')) {
            activeZone = 'fc';
            activeEl = t.closest('#fc-card-el');
          } else if (t.closest('#mcq-question-stage')) {
            activeZone = 'mcq';
            activeEl = t.closest('#mcq-question-stage').querySelector('.question-card');
          } else if (t.closest('#topic-quiz-container')) {
            activeZone = 'topic';
            activeEl = t.closest('#topic-quiz-container').querySelector('.question-card');
          } else {
            activeZone = null;
            activeEl = null;
            return;
          }
          startX = touchX;
          startY = ev.touches[0].clientY;
          startTime = Date.now();
          draggingH = false;
        },
        { passive: true }
      );

      document.addEventListener(
        'touchmove',
        (ev) => {
          if (!activeZone || !activeEl || !ev.touches || ev.touches.length !== 1) return;
          const dx = ev.touches[0].clientX - startX;
          const dy = ev.touches[0].clientY - startY;
          if (!draggingH) {
            if (Math.abs(dy) > Math.abs(dx) + 8) {
              resetSwipeEl();
              activeZone = null;
              return;
            }
            if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.4) {
              draggingH = true;
              activeEl.classList.add('is-swipe-tracking');
            }
          }
          if (draggingH) {
            // Damped Apple rubber-band resistance
            const clamped = Math.max(-72, Math.min(72, dx * 0.36));
            activeEl.style.transform = `translate3d(${clamped.toFixed(1)}px, 0, 0)`;
          }
        },
        { passive: true }
      );

      document.addEventListener('touchcancel', () => {
        resetSwipeEl();
        activeZone = null;
      }, { passive: true });

      document.addEventListener(
        'touchend',
        (ev) => {
          if (!activeZone || !ev.changedTouches || !ev.changedTouches.length) {
            resetSwipeEl();
            return;
          }
          const zone = activeZone;
          const elapsed = Date.now() - startTime;
          const dx = ev.changedTouches[0].clientX - startX;
          const dy = ev.changedTouches[0].clientY - startY;
          activeZone = null;
          resetSwipeEl();

          if (elapsed > 600) return;
          const sel = window.getSelection && window.getSelection();
          if (sel && String(sel.toString()).trim().length > 0) return;
          if (Math.abs(dx) < 62 || Math.abs(dx) < Math.abs(dy) * 1.7) return;

          const goNext = dx < 0;
          if (zone === 'fc') {
            const btn = $(goNext ? 'btn-fc-next' : 'btn-fc-prev');
            if (btn && !btn.disabled) btn.click();
          } else if (zone === 'mcq') {
            const btn = $(goNext ? 'btn-next-q' : 'btn-prev-q');
            if (btn && !btn.disabled) btn.click();
          } else if (zone === 'topic') {
            const btn = $(goNext ? 'btn-topic-next' : 'btn-topic-prev');
            if (btn && !btn.disabled) btn.click();
          }
        },
        { passive: true }
      );
    })();

    const topBtn = $('btn-back-to-top');
    const mainHeaderEl = $('main-header');
    if (topBtn || mainHeaderEl) {
      let ticking = false;
      const syncScrollChrome = () => {
        ticking = false;
        const y = window.scrollY || document.documentElement.scrollTop || 0;
        if (topBtn) topBtn.classList.toggle('hidden', y < 420);
        if (mainHeaderEl) mainHeaderEl.classList.toggle('is-scrolled', y > 24);
      };
      window.addEventListener('scroll', () => {
        if (!ticking) {
          ticking = true;
          window.requestAnimationFrame ? window.requestAnimationFrame(syncScrollChrome) : syncScrollChrome();
        }
      }, { passive: true });
      if (topBtn) {
        topBtn.addEventListener('click', () => {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });
      }
      syncScrollChrome();
    }

    document.addEventListener('ca4:timer-tick', (e) => {
      const sec = e.detail && e.detail.remainingSeconds;
      if (sec === 300 && !upState.chimePlayed300) {
        upState.chimePlayed300 = true;
        playAlertTone(false);
        B().showToast('⏰ Chỉ còn 5 phút cuối! Hãy kiểm tra lại các câu đánh dấu.');
      } else if (sec === 60 && !upState.chimePlayed60) {
        upState.chimePlayed60 = true;
        playAlertTone(true);
        B().showToast('🚨 Chỉ còn 1 phút cuối trước khi tự động thu bài!');
      }
    });
  }

  function bootUpgrades() {
    if (!B()) return;
    const savedThemePref = readJsonStorage(STORAGE_THEME_KEY, null);
    const initialTheme = savedThemePref
      ? savedThemePref
      : (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    applyTheme(initialTheme);
    applySoundPref(readJsonStorage(STORAGE_SOUND_KEY, true));
    const savedRate = parseFloat(readJsonStorage(STORAGE_TTS_RATE_KEY, 1));
    ttsState.rate = [0.9, 1, 1.15, 1.3].includes(savedRate) ? savedRate : 1;
    const rateEl = $('tts-rate-select');
    if (rateEl) rateEl.value = String(ttsState.rate);
    refreshCachedVoices();
    if ('speechSynthesis' in window && typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', refreshCachedVoices);
    }
    bindUpgradeEvents();
    const paintStats = () => {
      updateMistakeBadges();
      renderDailyGoalStrip();
    };
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(paintStats);
    } else {
      paintStats();
    }
    // Pre-warm search & flashcard index during idle time for instant 0ms tab switching
    const warmIdle = () => {
      try {
        ensureBankIndexes();
        const warmSearch = () => {
          try { getSearchIndex(); } catch {}
        };
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(warmSearch, { timeout: 2200 });
        } else {
          setTimeout(warmSearch, 240);
        }
      } catch {
        // Ignore
      }
    };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(warmIdle, { timeout: 1200 });
    } else {
      setTimeout(warmIdle, 150);
    }

    // Apple Spotlight Quick Jump (Cmd/Ctrl + K)
    const openSpotlightPalette = () => {
      const esc = B().escapeHtml;
      const djCount = (window.CA4_DISJOINT_EXAMS || []).length;
      const quickItems = [
        { icon: '01', label: `Trang chủ — ${(window.CA4_OFFICIAL_REF_2026 ? 1 : 0) + djCount} đề cố định`, sub: 'Mỗi lượt vào thi tạo ngẫu nhiên mới từ 5.038 câu TN & 800 Tự luận', act: 'view:home' },
        { icon: '02', label: 'Ôn Trắc nghiệm — 3 Dạng thức (48 / 2×3 / 6)', sub: '5.038 câu duy nhất, 0% trùng lặp', act: 'view:topic-practice' },
        { icon: '03', label: 'Kho 800 đề Tự luận', sub: 'Đếm từ thời gian thực & 2 bài văn mẫu chuẩn BCA', act: 'view:essay-bank' },
        { icon: '04', label: 'Kho câu hay sai', sub: `${getMistakeStats().unresolvedCount} câu chưa khắc phục`, act: 'hub:mistakes' },
        { icon: '05', label: 'Flashcard ghi nhớ (Spaced Repetition)', sub: '1.000 câu BCA • gợi ý & đọc giọng AI', act: 'hub:flashcards' },
        { icon: '06', label: 'Bảng Mẹo nhớ nhanh & Che đáp án', sub: '36 mốc số, cặp dễ nhầm & câu thần chú', act: 'hub:cheatsheet' },
        { icon: '07', label: 'Tra cứu nhanh 5.038 câu hỏi', sub: 'Tìm theo từ khóa, số hiệu điều luật', act: 'hub:search' },
        { icon: '08', label: 'Phân tích năng lực & Biểu đồ', sub: 'Dự báo ĐXT, tỷ lệ đúng & tiến độ', act: 'hub:analytics' },
        { icon: '09', label: 'Lịch sử bài thi & Tự luận đã lưu', sub: 'Đồng bộ với Google Drive', act: 'view:history' },
        { icon: '10', label: 'Thi nhanh / Đề chưa gặp / Tùy chỉnh', sub: '15–30 câu hoặc trọn đề 60 câu', act: 'quick-exam' },
        { icon: '11', label: 'Nhắc nhở giờ học vào Google Calendar', sub: 'Mở Lịch Google hoặc tải file .ics', act: 'calendar' },
        { icon: '12', label: 'Chuyển chế độ Sáng / Tối', sub: 'Giao diện dịu mắt, tương phản rõ', act: 'theme' }
      ];

      const renderListHtml = (query) => {
        const q = B().stripVietnameseAccents(String(query || '').trim().toLowerCase());
        const rows = [];
        // Direct jump to exam code CA4-xxx / NT-xx / essay #xxx
        const numMatch = String(query || '').trim().match(/^(?:ca4[- ]?)?(nt[- ]?)?(\d{1,3})$/i);
        if (numMatch) {
          const isNt = Boolean(numMatch[1]);
          const n = parseInt(numMatch[2], 10);
          if (isNt && n >= 1 && n <= djCount) {
            rows.push({
              icon: 'NT',
              label: `Vào thi CA4-NT-${String(n).padStart(2, '0')} (tạo ngẫu nhiên)`,
              sub: 'Đề 60 câu TN + 1 Tự luận chuẩn BCA',
              act: `exam:disjoint-${n}`
            });
          } else if (!isNt && n >= 1 && n <= 800) {
            rows.push({
              icon: 'ĐỀ',
              label: `Vào thi Mã đề CA4-${String(n).padStart(3, '0')}`,
              sub: '150 phút • Tự luận + 60 câu TN',
              act: `exam:exam-${n}`
            });
            rows.push({
              icon: 'TL',
              label: `Luyện Tự luận Đề #${String(n).padStart(3, '0')}`,
              sub: 'Phòng viết đếm từ real-time',
              act: `essay:${n - 1}`
            });
          }
        }
        // Direct jump to Đề tham khảo BCA 6/2026
        if (q && (q.includes('6/2026') || q.includes('2026') || q.includes('tham khao') || q.includes('de 6'))) {
          rows.push({
            icon: '26',
            label: 'Vào thi Đề Tham Khảo Chính Thức BCA 6/2026',
            sub: 'Đề số 01/60 • Tự luận + 60 câu nguyên văn',
            act: 'exam:exam-ref-2026'
          });
        }
        // Live search inside 800 essays when query has >= 2 chars and isn't purely numeric
        if (q.length >= 2 && !numMatch) {
          const eBank = window.CA4_ESSAY_BANK || [];
          let eHits = 0;
          for (let ei = 0; ei < eBank.length && eHits < 3; ei++) {
            const t = eBank[ei] && eBank[ei].title;
            if (t && B().stripVietnameseAccents(t.toLowerCase()).includes(q)) {
              rows.push({
                icon: 'TL',
                label: `Tự luận #${String(ei + 1).padStart(3, '0')}: ${t}`,
                sub: 'Mở phòng viết đếm từ real-time & 2 bài văn mẫu',
                act: `essay:${ei}`
              });
              eHits++;
            }
          }
        }
        quickItems.forEach((it) => {
          if (!q || B().stripVietnameseAccents((it.label + ' ' + it.sub).toLowerCase()).includes(q)) {
            rows.push(it);
          }
        });
        if (!rows.length) {
          return '<div style="padding:18px;text-align:center;color:var(--ui-text-muted);font-size:13.5px;">Không tìm thấy lệnh phù hợp. Thử gõ số mã đề (vd: <code>389</code>, <code>nt-12</code>) hoặc từ khóa.</div>';
        }
        return rows
          .slice(0, 12)
          .map(
            (r, idx) => `
          <button type="button" class="spotlight-item ${idx === 0 ? 'is-active' : ''}" data-spot-act="${esc(r.act)}">
            <span class="spot-ico">${r.icon}</span>
            <span class="spot-text"><strong>${esc(r.label)}</strong><small>${esc(r.sub)}</small></span>
            <span class="spot-enter">↵</span>
          </button>`
          )
          .join('');
      };

      B().showModal(
        'Tìm nhanh — Điều hướng toàn hệ thống',
        `<div class="spotlight-wrap">
          <input type="text" id="spotlight-search-inp" class="spotlight-inp" placeholder="Gõ tên chức năng hoặc số mã đề (vd: 120, nt-5, flashcard)..." autocomplete="off" />
          <div id="spotlight-results" class="spotlight-results">${renderListHtml('')}</div>
        </div>`,
        [{ label: 'Đóng (Esc)', className: 'btn btn-outline' }]
      );

      const inp = $('spotlight-search-inp');
      const resEl = $('spotlight-results');
      const runAct = (act) => {
        B().hideModal();
        if (act.startsWith('view:')) B().switchView(act.slice(5));
        else if (act.startsWith('hub:')) {
          upState.hubTab = act.slice(4);
          upState.mistakeDrill = null;
          if (B().state.currentView === 'smart-hub') renderSmartHub();
          else B().switchView('smart-hub');
        } else if (act.startsWith('exam:')) B().openExamCheckin(act.slice(5));
        else if (act.startsWith('essay:')) B().startStandaloneEssayPractice(parseInt(act.slice(6), 10));
        else if (act === 'quick-exam') openQuickExamModal();
        else if (act === 'calendar') openCalendarReminderModal();
        else if (act === 'theme') toggleTheme();
      };

      if (resEl) {
        resEl.addEventListener('click', (ev) => {
          const btn = ev.target.closest('[data-spot-act]');
          if (btn) runAct(btn.dataset.spotAct);
        });
      }
      if (inp && resEl) {
        setTimeout(() => inp.focus(), 40);
        inp.addEventListener('input', () => {
          resEl.innerHTML = renderListHtml(inp.value);
        });
        inp.addEventListener('keydown', (ev) => {
          const items = Array.from(resEl.querySelectorAll('.spotlight-item'));
          if (!items.length) return;
          let cur = items.findIndex((el) => el.classList.contains('is-active'));
          if (cur < 0) cur = 0;
          if (ev.key === 'ArrowDown') {
            ev.preventDefault();
            items[cur].classList.remove('is-active');
            items[(cur + 1) % items.length].classList.add('is-active');
            items[(cur + 1) % items.length].scrollIntoView({ block: 'nearest' });
          } else if (ev.key === 'ArrowUp') {
            ev.preventDefault();
            items[cur].classList.remove('is-active');
            items[(cur - 1 + items.length) % items.length].classList.add('is-active');
            items[(cur - 1 + items.length) % items.length].scrollIntoView({ block: 'nearest' });
          } else if (ev.key === 'Enter') {
            ev.preventDefault();
            runAct(items[cur].dataset.spotAct);
          }
        });
      }
    };

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && upState.fcAutoPlay) {
        stopFcAutoPlay();
        stopVietnameseSpeech();
      }
    });

    document.addEventListener('keydown', (ev) => {
      if ((ev.key === 'Enter' || ev.key === ' ') && upState.csBlind && ev.target && ev.target.closest && ev.target.closest('[data-cs-reveal]')) {
        ev.preventDefault();
        toggleCheatSheetRevealEl(ev.target.closest('[data-cs-reveal]'));
        return;
      }
      if ((ev.metaKey || ev.ctrlKey) && String(ev.key).toLowerCase() === 'k') {
        ev.preventDefault();
        if ($('spotlight-search-inp')) B().hideModal();
        else openSpotlightPalette();
        return;
      }
      if (ev.key === '/' && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
        const tag = (ev.target && ev.target.tagName) ? ev.target.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || (ev.target && ev.target.isContentEditable)) return;
        const curView = (B().state && B().state.currentView) || '';
        let targetId = '';
        if (curView === 'home') targetId = 'exam-search-input';
        else if (curView === 'essay-bank') targetId = 'essay-bank-search';
        else if (curView === 'exam-result') targetId = 'review-search-input';
        else if (curView === 'smart-hub') {
          if (upState.hubTab === 'search') targetId = 'hub-search-input';
          else if (upState.hubTab === 'cheatsheet') targetId = 'cs-search-input';
          else if (upState.hubTab === 'mistakes' && !upState.mistakeDrill) targetId = 'mistake-search-input';
        }
        const searchEl = targetId ? $(targetId) : null;
        if (searchEl) {
          ev.preventDefault();
          searchEl.focus();
          try { searchEl.select(); } catch (err) {}
        }
      }
    });
    window.CA4_OPEN_SPOTLIGHT = openSpotlightPalette;

    // Deep-link hash routing (#home, #essay-bank, #topic-practice, #smart-hub, #flashcards, #cheatsheet, #search, #analytics, #history, #structure)
    const applyHashRoute = () => {
      const h = String(window.location.hash || '').replace(/^#/, '').toLowerCase();
      if (!h) return;
      if (document.body.classList.contains('in-exam-mode')) return;
      const hubTabs = ['mistakes', 'flashcards', 'cheatsheet', 'search', 'analytics'];
      const views = ['home', 'structure', 'essay-bank', 'topic-practice', 'smart-hub', 'history'];
      if (hubTabs.includes(h)) {
        upState.hubTab = h;
        upState.mistakeDrill = null;
        if (B().state.currentView === 'smart-hub') renderSmartHub();
        else B().switchView('smart-hub');
      } else if (views.includes(h)) {
        B().switchView(h);
      }
    };
    applyHashRoute();
    window.addEventListener('hashchange', applyHashRoute);
    document.addEventListener('ca4:view-changed', (ev) => {
      const v = ev.detail && (ev.detail.viewName || ev.detail.view);
      if (!v || v.startsWith('exam-') || v === 'admin') return;
      const targetHash = v === 'smart-hub' ? '#' + upState.hubTab : '#' + v;
      if (window.location.hash !== targetHash && window.history && window.history.replaceState) {
        try {
          window.history.replaceState(null, '', targetHash);
        } catch (e) {}
      }
    });
  }

  if (window.CA4_BRIDGE) {
    bootUpgrades();
  } else {
    document.addEventListener('ca4:ready', bootUpgrades, { once: true });
  }
})();
