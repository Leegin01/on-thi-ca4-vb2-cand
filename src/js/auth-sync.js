(function () {
  'use strict';

  const PROD_API_ORIGIN = 'https://on-thi-ca4-vb2-cand.vercel.app';
  const LEGACY_KEYS = [
    'ca4_auth_token_v1',
    'ca4_auth_user_v1',
    'ca4_auth_sid_v1',
    'ca4_last_sync_ts_v1',
    'ca4_sync_dirty_v1',
    'ca4_sync_version_v1',
    'ca4_last_auth_username_v1'
  ];
  const TAB_ID = 'tab_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);

  const apiBase = location.hostname.endsWith('.vercel.app') ? '' : PROD_API_ORIGIN;
  window.CA4_API_BASE = apiBase;

  let bc = null;

  function B() {
    return window.CA4_BRIDGE;
  }

  function $(id) {
    return document.getElementById(id);
  }

  function cleanupLegacySyncStorage() {
    try {
      LEGACY_KEYS.forEach((k) => localStorage.removeItem(k));
    } catch {
      // Ignore storage errors
    }
  }

  function refreshVisibleViews() {
    if (!B()) return;
    if (typeof B().invalidateCaches === 'function') B().invalidateCaches();
    if (typeof B().loadCandidateProfile === 'function') B().loadCandidateProfile();
    if (typeof B().updateHistoryCountBadge === 'function') B().updateHistoryCountBadge();
    const v = B().state && B().state.currentView;
    if (v === 'home' && typeof B().renderExamDirectory === 'function') B().renderExamDirectory();
    else if (v === 'history' && typeof B().renderHistoryView === 'function') B().renderHistoryView();
    else if (v === 'essay-bank' && typeof B().renderEssayBankView === 'function') B().renderEssayBankView();
    else if (v === 'topic-practice' && typeof B().renderTopicCards === 'function') B().renderTopicCards();
    else if (v === 'smart-hub' && B().emitCA4Event) B().emitCA4Event('ca4:refresh-hub', {});
  }

  // Zero-cost local multi-tab refresh (no network/server calls)
  function initLocalBroadcast() {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      bc = new BroadcastChannel('ca4_session_sync_v1');
      bc.onmessage = (ev) => {
        const msg = ev && ev.data;
        if (!msg || msg.senderTabId === TAB_ID) return;
        if (msg.type === 'local_updated' || msg.type === 'google_synced') {
          refreshVisibleViews();
        }
      };
    } catch {
      // Ignore older browsers
    }
  }

  function broadcastLocal(type) {
    if (!bc) return;
    try {
      bc.postMessage({ type, senderTabId: TAB_ID, ts: Date.now() });
    } catch {
      // Ignore
    }
  }

  const GOOGLE_G_SVG =
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">' +
    '<path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/>' +
    '<path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/>' +
    '<path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/>' +
    '<path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/>' +
    '</svg>';

  function googleButtonHtml(id, label, extraCls) {
    return (
      `<button type="button" id="${id}" class="gsi-blue-btn ${extraCls || ''}">` +
      `<span class="gsi-icon-tile" aria-hidden="true">${GOOGLE_G_SVG}</span>` +
      `<span class="gsi-btn-label">${label}</span>` +
      `</button>`
    );
  }
  window.CA4_GOOGLE_BTN_HTML = googleButtonHtml;
  window.CA4_GOOGLE_G_SVG = GOOGLE_G_SVG;

  function renderGoogleOnlyUI() {
    const esc = (B() && B().escapeHtml) || ((s) => String(s || ''));
    const adminNav = $('nav-btn-admin');
    if (adminNav) adminNav.classList.add('hidden');

    const gs =
      window.CA4_GOOGLE_SYNC && typeof window.CA4_GOOGLE_SYNC.getState === 'function'
        ? window.CA4_GOOGLE_SYNC.getState()
        : null;

    const btn = $('btn-account-portal');
    if (btn) {
      if (gs && gs.connected && gs.profile) {
        btn.classList.remove('gsi-header-btn');
        btn.classList.add('is-google');
        btn.classList.toggle('needs-reconnect', gs.status === 'needs_reconnect');
        const shortName = String(gs.profile.name || gs.profile.email || 'Google').trim().split(/\s+/).slice(-1)[0];
        const tagText = gs.status === 'needs_reconnect' ? 'NỐI LẠI' : gs.status === 'syncing' ? '...' : 'DRIVE';
        btn.innerHTML = `<span class="gsi-icon-tile is-sm" aria-hidden="true">${GOOGLE_G_SVG}</span><span>${esc(shortName)}</span><span class="account-role-tag ${gs.status === 'needs_reconnect' ? 'is-warn-tag' : 'is-google-tag'}">${tagText}</span>`;
      } else {
        btn.classList.remove('is-google', 'needs-reconnect');
        btn.classList.add('gsi-header-btn');
        btn.innerHTML = `<span class="gsi-icon-tile is-sm" aria-hidden="true">${GOOGLE_G_SVG}</span><span class="gsi-btn-label">Sign in with Google</span>`;
      }
    }

    const bar = $('sync-status-bar');
    if (!bar) return;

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
          <span class="badge badge-emerald" style="font-size:11px;">⚡ Google Drive</span> •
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
      <div class="sync-bar-copy">
        <span class="sync-dot is-offline"></span>
        <strong>Đồng bộ tự động bằng Google Drive</strong>
        <span class="sync-bar-sub">Lưu trữ trực tiếp trên Drive riêng • Nhẹ hệ thống • Đủ 100% lịch sử, bài viết, flashcard &amp; cài đặt.</span>
      </div>
      <div class="sync-bar-actions">
        ${googleButtonHtml('btn-bar-google-sync', 'Sign in with Google', 'is-compact')}
      </div>
    `;
  }

  function updateNetworkBanner() {
    const banner = $('network-status-banner');
    if (banner) banner.classList.toggle('hidden', navigator.onLine !== false);
  }

  function bindEvents() {
    document.addEventListener('click', (e) => {
      if (
        e.target.closest('#btn-account-portal') ||
        e.target.closest('#btn-bar-google-sync') ||
        e.target.closest('#btn-bar-google-manage')
      ) {
        if (window.CA4_GOOGLE_SYNC) window.CA4_GOOGLE_SYNC.openModal();
        return;
      }
      if (e.target.closest('#btn-bar-google-sync-now')) {
        if (window.CA4_GOOGLE_SYNC) window.CA4_GOOGLE_SYNC.syncNow({ silent: false, interactive: true });
      }
    });

    document.addEventListener('ca4:google-sync-changed', renderGoogleOnlyUI);
    document.addEventListener('ca4:data-synced', (e) => {
      if (e.detail && e.detail.source === 'google-drive') {
        refreshVisibleViews();
        broadcastLocal('google_synced');
      }
    });
    document.addEventListener('ca4:view-changed', (e) => {
      if (e.detail && e.detail.viewName === 'home') renderGoogleOnlyUI();
    });

    ['ca4:draft-saved', 'ca4:draft-cleared', 'ca4:exam-submitted', 'ca4:essay-saved', 'ca4:study-updated'].forEach(
      (evtName) => {
        document.addEventListener(evtName, () => broadcastLocal('local_updated'));
      }
    );

    window.addEventListener('storage', (e) => {
      if (!e.key) return;
      if (e.key.startsWith('ca4_') && !e.key.startsWith('ca4_gdrive_')) {
        refreshVisibleViews();
      }
    });

    window.addEventListener('online', updateNetworkBanner);
    window.addEventListener('offline', updateNetworkBanner);
  }

  async function detectLocalApiBase() {
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
      try {
        const res = await fetch('/api/health', { method: 'GET' });
        if (res.ok) {
          const j = await res.json().catch(() => null);
          if (j && j.ok) {
            window.CA4_API_BASE = '';
            return;
          }
        }
      } catch {
        // Fallback to Vercel prod origin
      }
      window.CA4_API_BASE = PROD_API_ORIGIN;
    }
  }

  function boot() {
    cleanupLegacySyncStorage();
    initLocalBroadcast();
    updateNetworkBanner();
    bindEvents();
    renderGoogleOnlyUI();
    detectLocalApiBase();
  }

  if (window.CA4_BRIDGE) boot();
  else document.addEventListener('ca4:ready', boot, { once: true });
})();
