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
        btn.classList.add('is-google');
        btn.classList.toggle('needs-reconnect', gs.status === 'needs_reconnect');
        const shortName = String(gs.profile.name || gs.profile.email || 'Google').trim().split(/\s+/).slice(-1)[0];
        const tagText = gs.status === 'needs_reconnect' ? 'NỐI LẠI' : gs.status === 'syncing' ? '...' : 'DRIVE';
        btn.innerHTML = `<span class="g-dot-logo" aria-hidden="true">G</span> ${esc(shortName)} <span class="account-role-tag ${gs.status === 'needs_reconnect' ? 'is-warn-tag' : 'is-google-tag'}">${tagText}</span>`;
      } else {
        btn.classList.remove('is-google', 'needs-reconnect');
        btn.innerHTML = '<span class="g-dot-logo" aria-hidden="true">G</span> Đồng bộ Google';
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
      <div>
        <span class="sync-dot is-offline"></span>
        <strong>Lưu cục bộ trên trình duyệt</strong> — Đăng nhập bằng <strong>Tài khoản Google</strong> để đồng bộ trực tiếp qua Google Drive cá nhân (siêu nhẹ, không tốn tải server).
      </div>
      <div class="sync-bar-actions">
        <button type="button" class="btn btn-google-sync btn-sm" id="btn-bar-google-sync"><span class="g-dot-logo" aria-hidden="true">G</span> Đăng nhập &amp; Đồng bộ Google</button>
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
