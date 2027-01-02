/* Shared API Client & Calm UI Helpers */
(function () {
  const defaultApiBase =
    window.AQUA_API_URL ||
    `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`;

  const LEVELS = ['مبتدئ 1', 'مبتدئ 2', 'مبتدئ 3', 'مبتدئ 4', 'متقدم 1', 'متقدم 2', 'متقدم 3'];
  const THEMES = [
    { id: 'sapphire', label: 'الزفير الملكي' },
    { id: 'azure', label: 'الأزرق الصافي' },
    { id: 'cerulean', label: 'أزرق البحر' },
    { id: 'cobalt', label: 'الكوبالت الفاخر' },
    { id: 'deep', label: 'أعماق المحيط' },
    { id: 'mist', label: 'ضباب الماء' }
  ];

  function esc(val) {
    return String(val ?? '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function applyTheme(theme) {
    const allowed = THEMES.map(t => t.id);
    const chosen = allowed.includes(theme) ? theme : 'azure';
    document.documentElement.setAttribute('data-theme', chosen);
    return chosen;
  }

  function toast(message, type = 'ok') {
    let stack = document.querySelector('.toast-stack');
    if (!stack) {
      stack = document.createElement('div');
      stack.className = 'toast-stack';
      document.body.appendChild(stack);
    }
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity .3s, transform .3s';
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      setTimeout(() => el.remove(), 320);
    }, 3400);
  }

  function initReveal() {
    const els = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window)) {
      els.forEach(e => e.classList.add('in-view'));
      return;
    }
    const io = new IntersectionObserver(entries => {
      entries.forEach(ent => {
        if (ent.isIntersecting) {
          ent.target.classList.add('in-view');
          io.unobserve(ent.target);
        }
      });
    }, { threshold: 0.12 });
    els.forEach(e => io.observe(e));
  }

  function isLocalHost() {
    const h = window.location.hostname;
    return h === 'localhost' || h === '127.0.0.1';
  }

  function getBackendMode() {
    if (window.AQUA_API_URL) return 'custom';
    const cfg = window.AQUA_CLOUD_CONFIG || {};
    const preferLocalSqlite = Boolean(cfg.USE_LOCAL_SQLITE_ON_LOCALHOST && isLocalHost());
    const hasSupabase = Boolean(
      !preferLocalSqlite &&
      window.AquaSupabaseAdapter &&
      typeof window.AquaSupabaseAdapter.isConfigured === 'function' &&
      window.AquaSupabaseAdapter.isConfigured()
    );
    if (hasSupabase) return 'supabase';
    if (isLocalHost()) return 'sqlite';
    return 'browser';
  }

  function createApiClient(tokenKey) {
    const getToken = () => localStorage.getItem(tokenKey) || '';
    const setToken = t => t ? localStorage.setItem(tokenKey, t) : localStorage.removeItem(tokenKey);
    const mode = getBackendMode();

    async function request(path, options = {}) {
      const method = options.method || 'GET';
      const token = getToken();

      if (mode === 'supabase') {
        return window.AquaSupabaseAdapter.request(path, method, options.body || {}, token);
      }

      // Fallback browser adapter when hosted on GitHub Pages before Supabase is configured
      if (mode === 'browser' && window.AquaCloudAdapter) {
        return window.AquaCloudAdapter.request(path, method, options.body || {}, token);
      }

      const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`${defaultApiBase}${path}`, {
        ...options,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || 'تعذر الاتصال بالخادم');
        err.status = res.status;
        throw err;
      }
      return data;
    }

    return {
      baseUrl: defaultApiBase,
      mode,
      isSupabaseMode: mode === 'supabase',
      isCloudMode: mode === 'browser',
      getToken,
      setToken,
      get: path => request(path, { method: 'GET' }),
      post: (path, body) => request(path, { method: 'POST', body }),
      patch: (path, body) => request(path, { method: 'PATCH', body }),
      del: path => request(path, { method: 'DELETE' })
    };
  }

  function formatMoney(n) {
    return `${Number(n || 0).toLocaleString('ar-EG')} ج`;
  }

  window.Aqua = {
    LEVELS,
    THEMES,
    esc,
    applyTheme,
    toast,
    initReveal,
    createApiClient,
    formatMoney,
    apiBase: defaultApiBase
  };
})();
