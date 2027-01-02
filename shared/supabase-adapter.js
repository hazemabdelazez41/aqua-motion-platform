/* Aqua Motion — Supabase PostgreSQL RPC Adapter
   Routes all platform API requests directly to public.aqua_rpc() on Supabase
   using only the public anon key (safe for GitHub Pages & browsers).
   Passwords and sessions are handled entirely server-side in PostgreSQL. */
(function () {
  function getConfig() {
    const cfg = window.AQUA_CLOUD_CONFIG || {};
    const url = String(cfg.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const key = String(cfg.SUPABASE_ANON_KEY || '').trim();
    return {
      url,
      key,
      enabled: Boolean(url && key && /^https:\/\/.+/i.test(url))
    };
  }

  function resolveAction(fullPath, method, body) {
    const [pathname, qs] = String(fullPath || '').split('?');
    const params = new URLSearchParams(qs || '');
    const m = String(method || 'GET').toUpperCase();
    const payload = (body && typeof body === 'object' && !Array.isArray(body)) ? { ...body } : {};

    // Health & Setup
    if (m === 'GET' && pathname === '/api/health') return { action: 'health', payload };
    if (m === 'GET' && pathname === '/api/auth/setup-status') return { action: 'auth_setup_status', payload };
    if (m === 'POST' && pathname === '/api/auth/setup-owner') return { action: 'auth_setup_owner', payload };

    // Auth
    if (m === 'POST' && pathname === '/api/auth/login') return { action: 'auth_login', payload };
    if (m === 'POST' && pathname === '/api/auth/logout') return { action: 'auth_logout', payload };
    if (m === 'GET' && pathname === '/api/auth/me') return { action: 'auth_me', payload };
    if (m === 'PATCH' && pathname === '/api/auth/me/preferences') return { action: 'auth_preferences', payload };
    if (m === 'PATCH' && pathname === '/api/auth/me/password') return { action: 'auth_change_password', payload };

    // Public
    if (m === 'GET' && pathname === '/api/public/overview') return { action: 'public_overview', payload };
    if (m === 'POST' && pathname === '/api/public/registrations') return { action: 'public_register', payload };

    // Swimmer Portal
    if (m === 'GET' && pathname === '/api/portal/me') return { action: 'portal_me', payload };
    if (m === 'PATCH' && pathname === '/api/portal/goal') return { action: 'portal_goal', payload };
    if (m === 'POST' && pathname === '/api/portal/renewals') return { action: 'portal_renewals_create', payload };

    // Admin Dashboard
    if (m === 'GET' && pathname === '/api/admin/dashboard') return { action: 'admin_dashboard', payload };

    // Registrations
    if (m === 'GET' && pathname === '/api/admin/registrations') return { action: 'admin_registrations_list', payload };
    let match = pathname.match(/^\/api\/admin\/registrations\/(\d+)\/approve$/);
    if (m === 'POST' && match) return { action: 'admin_registrations_approve', payload: { ...payload, id: Number(match[1]) } };
    match = pathname.match(/^\/api\/admin\/registrations\/(\d+)\/reject$/);
    if (m === 'POST' && match) return { action: 'admin_registrations_reject', payload: { ...payload, id: Number(match[1]) } };

    // Renewals
    if (m === 'GET' && pathname === '/api/admin/renewals') return { action: 'admin_renewals_list', payload };
    match = pathname.match(/^\/api\/admin\/renewals\/(\d+)\/approve$/);
    if (m === 'POST' && match) return { action: 'admin_renewals_approve', payload: { ...payload, id: Number(match[1]) } };
    match = pathname.match(/^\/api\/admin\/renewals\/(\d+)\/reject$/);
    if (m === 'POST' && match) return { action: 'admin_renewals_reject', payload: { ...payload, id: Number(match[1]) } };

    // Swimmers
    if (m === 'GET' && pathname === '/api/admin/swimmers') return { action: 'admin_swimmers_list', payload };
    if (m === 'POST' && pathname === '/api/admin/swimmers') return { action: 'admin_swimmers_create', payload };
    match = pathname.match(/^\/api\/admin\/swimmers\/(\d+)\/portal-account$/);
    if (m === 'POST' && match) return { action: 'admin_swimmers_portal', payload: { ...payload, id: Number(match[1]) } };
    match = pathname.match(/^\/api\/admin\/swimmers\/(\d+)$/);
    if (m === 'PATCH' && match) return { action: 'admin_swimmers_update', payload: { ...payload, id: Number(match[1]) } };
    if (m === 'DELETE' && match) return { action: 'admin_swimmers_delete', payload: { id: Number(match[1]) } };

    // Coaches
    if (m === 'GET' && pathname === '/api/admin/coaches') return { action: 'admin_coaches_list', payload };
    match = pathname.match(/^\/api\/admin\/coaches\/(\d+)\/hours$/);
    if (m === 'POST' && match) return { action: 'admin_coaches_hours', payload: { ...payload, id: Number(match[1]) } };
    match = pathname.match(/^\/api\/admin\/coaches\/(\d+)$/);
    if (m === 'PATCH' && match) return { action: 'admin_coaches_update', payload: { ...payload, id: Number(match[1]) } };

    // Attendance
    if (m === 'GET' && pathname === '/api/admin/attendance') {
      return { action: 'admin_attendance_get', payload: { date: params.get('date') || '' } };
    }
    if (m === 'POST' && pathname === '/api/admin/attendance') return { action: 'admin_attendance_save', payload };

    // Evaluations
    if (m === 'GET' && pathname === '/api/admin/evaluations') return { action: 'admin_evaluations_list', payload };
    if (m === 'POST' && pathname === '/api/admin/evaluations') return { action: 'admin_evaluations_create', payload };

    // Finance
    if (m === 'GET' && pathname === '/api/admin/finance') return { action: 'admin_finance_get', payload };
    if (m === 'POST' && pathname === '/api/admin/payments') return { action: 'admin_payments_create', payload };
    match = pathname.match(/^\/api\/admin\/payments\/(\d+)$/);
    if (m === 'DELETE' && match) return { action: 'admin_payments_delete', payload: { id: Number(match[1]) } };
    if (m === 'POST' && pathname === '/api/admin/payouts') return { action: 'admin_payouts_create', payload };

    // Catalog
    if (m === 'GET' && pathname === '/api/admin/catalog') return { action: 'admin_catalog_get', payload };
    if (m === 'POST' && pathname === '/api/admin/packages') return { action: 'admin_packages_create', payload };
    match = pathname.match(/^\/api\/admin\/packages\/(\d+)$/);
    if (m === 'PATCH' && match) return { action: 'admin_packages_update', payload: { ...payload, id: Number(match[1]) } };
    if (m === 'DELETE' && match) return { action: 'admin_packages_delete', payload: { id: Number(match[1]) } };

    if (m === 'POST' && pathname === '/api/admin/locations') return { action: 'admin_locations_create', payload };
    match = pathname.match(/^\/api\/admin\/locations\/(\d+)$/);
    if (m === 'PATCH' && match) return { action: 'admin_locations_update', payload: { ...payload, id: Number(match[1]) } };
    if (m === 'DELETE' && match) return { action: 'admin_locations_delete', payload: { id: Number(match[1]) } };

    if (m === 'POST' && pathname === '/api/admin/schedules') return { action: 'admin_schedules_create', payload };
    match = pathname.match(/^\/api\/admin\/schedules\/(\d+)$/);
    if (m === 'PATCH' && match) return { action: 'admin_schedules_update', payload: { ...payload, id: Number(match[1]) } };
    if (m === 'DELETE' && match) return { action: 'admin_schedules_delete', payload: { id: Number(match[1]) } };

    // Staff
    if (m === 'GET' && pathname === '/api/admin/staff') return { action: 'admin_staff_list', payload };
    if (m === 'POST' && pathname === '/api/admin/staff') return { action: 'admin_staff_create', payload };
    match = pathname.match(/^\/api\/admin\/staff\/(\d+)$/);
    if (m === 'PATCH' && match) return { action: 'admin_staff_update', payload: { ...payload, id: Number(match[1]) } };
    if (m === 'DELETE' && match) return { action: 'admin_staff_delete', payload: { id: Number(match[1]) } };

    // Logs & Settings
    if (m === 'GET' && pathname === '/api/admin/logs') return { action: 'admin_logs_list', payload };
    if (m === 'GET' && pathname === '/api/admin/settings') return { action: 'admin_settings_get', payload };
    if (m === 'PATCH' && pathname === '/api/admin/settings') return { action: 'admin_settings_update', payload };

    return null;
  }

  async function request(fullPath, method = 'GET', body = {}, token = '') {
    const cfg = getConfig();
    if (!cfg.enabled) {
      const err = new Error('إعدادات Supabase غير مكتملة');
      err.status = 500;
      throw err;
    }
    if (/^sb_secret_/i.test(cfg.key)) {
      const err = new Error('لا تستخدم Secret Key في المتصفح — استخدم Publishable Key أو Anon Key فقط');
      err.status = 400;
      throw err;
    }

    const mapped = resolveAction(fullPath, method, body);
    if (!mapped) {
      const err = new Error('المسار غير موجود');
      err.status = 404;
      throw err;
    }

    const headers = {
      'Content-Type': 'application/json',
      apikey: cfg.key
    };
    // New Supabase publishable keys (sb_publishable_*) are NOT JWTs and go only on `apikey`.
    if (!/^sb_publishable_/i.test(cfg.key)) {
      headers.Authorization = `Bearer ${cfg.key}`;
    }

    const res = await fetch(`${cfg.url}/rest/v1/rpc/aqua_rpc`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        p_action: mapped.action,
        p_payload: mapped.payload,
        p_token: token || ''
      })
    });

    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = (json && (json.message || json.error || json.hint)) || 'تعذر الاتصال بقاعدة بيانات Supabase';
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }

    if (!json || typeof json !== 'object') {
      const err = new Error('استجابة غير متوقعة من قاعدة البيانات');
      err.status = 500;
      throw err;
    }

    if (json.ok === false) {
      const err = new Error(json.error || 'تعذر تنفيذ الطلب');
      err.status = json.status || 400;
      throw err;
    }

    return json.data !== undefined ? json.data : json;
  }

  window.AquaSupabaseAdapter = {
    isConfigured: () => getConfig().enabled,
    getConfig,
    resolveAction,
    request
  };
})();
