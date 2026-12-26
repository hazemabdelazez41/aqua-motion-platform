/* Official Production Browser Adapter (v2 — ZERO demo accounts, full owner CRUD)
   Supports: first-time Owner setup, role-based account creation (Owner / Admin / Coach),
   and complete editing of packages, prices, locations, schedules, coaches, and academy phone/info. */
(function () {
  const STORE_KEY = 'aqua_motion_official_v2';

  const ALL_PAGES = [
    'dashboard', 'requests', 'renewals', 'swimmers', 'coaches',
    'attendance', 'evaluations', 'finance', 'catalog', 'staff', 'logs', 'settings'
  ];

  const ROLE_DEFAULT_PERMS = {
    owner: [...ALL_PAGES],
    admin: ['dashboard', 'requests', 'renewals', 'swimmers', 'coaches', 'attendance', 'catalog', 'staff', 'logs'],
    coach: ['dashboard', 'swimmers', 'attendance', 'evaluations', 'staff'],
    accountant: ['dashboard', 'finance', 'coaches', 'swimmers', 'renewals'],
    swimmer: ['portal'],
    pending: []
  };

  const ROLE_LABELS = {
    owner: 'المدير العام',
    admin: 'مسؤول إداري',
    coach: 'مدرب سباحة',
    accountant: 'محاسب مالي',
    swimmer: 'سباح',
    pending: 'قيد التفعيل'
  };

  function allowedRolesToCreate(actorRole) {
    if (actorRole === 'owner') return ['owner', 'admin', 'accountant', 'coach', 'swimmer'];
    if (actorRole === 'admin') return ['coach', 'swimmer'];
    if (actorRole === 'coach') return ['swimmer'];
    return [];
  }

  function todayStr() { return new Date().toISOString().slice(0, 10); }

  function initialState() {
    return {
      nextId: 10,
      settings: {
        academy_name: 'Aqua Motion Swim Academy',
        academy_tagline: 'Swim Beyond Your Limits',
        academy_phone: '',
        academy_whatsapp: '',
        academy_email: '',
        academy_hours: 'يوميًا من 9 صباحًا حتى 10 مساءً',
        academy_branches_note: 'الإسكندرية',
        telegram_chat_id: '',
        telegram_bot_token: ''
      },
      locations: [
        { id: 1, name: 'U Club المحمودية', address: 'طريق المحمودية — الإسكندرية', pool_type: 'حمام مغطى ومكيف طوال العام', phone: '', active: 1 },
        { id: 2, name: 'مركز شباب سموحة', address: 'سموحة — الإسكندرية', pool_type: 'حمام نصف أولمبي مجهز بحارات تدريب', phone: '', active: 1 }
      ],
      packages: [
        { id: 1, name: 'جروب 4 حصص', kind: 'group', sessions: 4, price: 500, badge: 'مرنة', description: 'مجموعة صغيرة لتأسيس المهارات بهدوء.', features: ['4 حصص تدريبية شهريًا', 'مجموعات صغيرة العدد', 'تقييم مستوى أولي'], featured: false, active: 1 },
        { id: 2, name: 'جروب 8 حصص', kind: 'group', sessions: 8, price: 900, badge: 'الأكثر اختيارًا', description: 'تدرج متوازن لتحسين السرعة والتكنيك.', features: ['حصتان أسبوعيًا', 'بوابة شخصية لكل سباح', 'تقرير تقييم من المدرب'], featured: true, active: 1 },
        { id: 3, name: 'برايفت 4 حصص', kind: 'private', sessions: 4, price: 1300, badge: 'تدريب فردي', description: 'تركيز كامل 1-على-1 لتصحيح التكنيك.', features: ['4 حصص فردية خاصة', 'خطة تدريب مخصصة', 'ملاحظات فنية بعد كل حصة'], featured: false, active: 1 },
        { id: 4, name: 'برايفت 8 حصص', kind: 'private', sessions: 8, price: 2400, badge: 'احترافي', description: 'أسرع مسار للتطور وإتقان الـ 4 عومات.', features: ['8 حصص فردية مكثفة', 'تحليل حركة وقياس أزمنة', 'مرونة في تحديد المواعيد'], featured: false, active: 1 }
      ],
      schedules: [],
      users: [],       // ZERO demo accounts! Created officially via first-run Owner Setup.
      swimmers: [],
      registrations: [],
      renewals: [],
      attendance: [],
      evaluations: [],
      payments: [],
      payouts: [],
      logs: [
        { id: 1, actor_name: 'النظام', actor_role: 'system', action: 'تم تجهيز المنصة الرسمية — بانتظار إعداد حساب المدير العام', created_at: `${todayStr()} 09:00` }
      ],
      sessions: {}
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    const init = initialState();
    save(init);
    return init;
  }
  function save(st) { localStorage.setItem(STORE_KEY, JSON.stringify(st)); }
  function nid(st) { st.nextId = (st.nextId || 10) + 1; return st.nextId; }
  function pubUser(u) {
    if (!u) return null;
    const { password, ...rest } = u;
    return { ...rest, role_label: ROLE_LABELS[u.role] || u.role };
  }
  function addLog(st, actor, role, action) {
    st.logs.unshift({ id: nid(st), actor_name: actor, actor_role: role, action, created_at: `${todayStr()} ${new Date().toTimeString().slice(0, 5)}` });
    if (st.logs.length > 100) st.logs.pop();
  }
  function fail(msg, status = 400) { const e = new Error(msg); e.status = status; throw e; }

  function hydrateSwimmer(st, s) {
    const l = st.locations.find(x => x.id === Number(s.location_id));
    const p = st.packages.find(x => x.id === Number(s.package_id));
    const c = st.users.find(x => x.id === Number(s.coach_id));
    const u = st.users.find(x => x.id === Number(s.user_id));
    return {
      ...s,
      location_name: l?.name || '', location_address: l?.address || '',
      package_name: p?.name || '', package_price: p?.price || 0,
      coach_name: c?.full_name || '', coach_title: c?.personal_title || '', coach_specialty: c?.coach_level || '',
      portal_username: u?.username || ''
    };
  }

  function needAuth(st, token, perm) {
    const uid = st.sessions[token];
    const u = st.users.find(x => x.id === uid && x.active);
    if (!u) fail('يرجى تسجيل الدخول أولاً', 401);
    if (perm && u.role !== 'owner' && !(u.permissions || []).includes(perm)) {
      fail('ليست لديك صلاحية للوصول إلى هذا القسم', 403);
    }
    return u;
  }

  window.AquaCloudAdapter = {
    async request(fullPath, method = 'GET', body = {}, token = '') {
      const [pathname, qs] = fullPath.split('?');
      const params = new URLSearchParams(qs || '');
      const st = load();

      if (method === 'GET' && pathname === '/api/health') {
        return { ok: true, mode: 'official-cloud' };
      }

      if (method === 'GET' && pathname === '/api/auth/setup-status') {
        return { needs_setup: st.users.length === 0 };
      }

      if (method === 'POST' && pathname === '/api/auth/setup-owner') {
        if (st.users.length > 0) fail('تم إعداد حساب المدير العام بالفعل', 403);
        const fullName = String(body.full_name || '').trim();
        const username = String(body.username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
        const password = String(body.password || '');
        if (fullName.length < 2) fail('يرجى إدخال اسم المدير العام');
        if (username.length < 3) fail('اسم المستخدم يجب أن يكون 3 أحرف إنجليزية على الأقل');
        if (password.length < 6) fail('كلمة المرور يجب أن تكون 6 أحرف على الأقل');
        const id = nid(st);
        const owner = {
          id, username, email: '', password, full_name: fullName, role: 'owner',
          permissions: [...ROLE_DEFAULT_PERMS.owner], personal_theme: 'sapphire',
          personal_title: 'المدير العام للأكاديمية', personal_greeting: `أهلاً ${fullName} — تحكم كامل في منصة Aqua Motion`,
          coach_level: '', hourly_rate: 0, hours_worked: 0, phone: String(body.phone || ''), active: true
        };
        st.users.push(owner);
        const tok = 'am_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
        st.sessions[tok] = id;
        addLog(st, fullName, 'owner', 'إنشاء حساب المدير العام الرسمي وبدء التشغيل');
        save(st);
        return { token: tok, user: pubUser(owner) };
      }

      if (method === 'GET' && pathname === '/api/public/overview') {
        const activeLocs = st.locations.filter(l => l.active);
        const activePkgs = st.packages.filter(p => p.active);
        const coaches = st.users.filter(u => u.role === 'coach' && u.active).map(c => ({
          id: c.id, full_name: c.full_name, personal_title: c.personal_title, coach_level: c.coach_level, personal_theme: c.personal_theme
        }));
        return {
          academy: {
            name: st.settings.academy_name, tagline: st.settings.academy_tagline,
            phone: st.settings.academy_phone, whatsapp: st.settings.academy_whatsapp,
            email: st.settings.academy_email, hours: st.settings.academy_hours,
            branches_note: st.settings.academy_branches_note
          },
          stats: {
            swimmers: st.swimmers.length,
            coaches: coaches.length,
            branches: activeLocs.length,
            sessions_logged: st.attendance.length
          },
          locations: activeLocs,
          packages: activePkgs,
          schedules: st.schedules.filter(sc => activeLocs.some(l => l.id === sc.location_id))
            .map(sc => ({ ...sc, location_name: st.locations.find(l => l.id === sc.location_id)?.name || '' })),
          coaches
        };
      }

      if (method === 'POST' && pathname === '/api/public/registrations') {
        const name = String(body.name || '').trim();
        const phone = String(body.phone || '').trim();
        if (name.length < 2) fail('يرجى إدخال اسم صحيح');
        if (!/^01[0125][0-9]{8}$/.test(phone)) fail('يرجى إدخال رقم موبايل مصري صحيح (01xxxxxxxxx)');
        const id = nid(st);
        st.registrations.unshift({
          id, name, age: body.age ? Number(body.age) : null, phone,
          level: body.level || 'مبتدئ 1', location_id: Number(body.location_id), package_id: Number(body.package_id),
          preferred_time: body.preferred_time || '', notes: body.notes || '', status: 'pending', created_at: todayStr()
        });
        addLog(st, name, 'visitor', `طلب اشتراك جديد: ${name}`);
        save(st);
        return { id, message: `تم استلام طلبك بنجاح يا ${name}! سيتواصل معك فريق الأكاديمية قريبًا.` };
      }

      if (method === 'POST' && pathname === '/api/auth/login') {
        const idf = String(body.username || body.email || '').trim().toLowerCase();
        const pass = String(body.password || '');
        const u = st.users.find(x => (x.username.toLowerCase() === idf || (x.email && x.email.toLowerCase() === idf)) && x.active);
        if (!u || u.password !== pass) fail('بيانات الدخول غير صحيحة', 401);
        const tok = 'am_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
        st.sessions[tok] = u.id;
        addLog(st, u.full_name, u.role, `تسجيل دخول (${u.username})`);
        save(st);
        return { token: tok, user: pubUser(u) };
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        delete st.sessions[token]; save(st); return { ok: true };
      }

      if (method === 'GET' && pathname === '/api/auth/me') {
        return { user: pubUser(needAuth(st, token)) };
      }

      if (method === 'PATCH' && pathname === '/api/auth/me/preferences') {
        const u = needAuth(st, token);
        if (body.personal_theme) u.personal_theme = body.personal_theme;
        if (typeof body.personal_greeting === 'string') u.personal_greeting = body.personal_greeting.trim().slice(0, 140);
        save(st); return { user: pubUser(u) };
      }

      if (method === 'PATCH' && pathname === '/api/auth/me/password') {
        const u = needAuth(st, token);
        if (String(body.current_password || '') !== u.password) fail('كلمة المرور الحالية غير صحيحة');
        if (String(body.new_password || '').length < 6) fail('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل');
        u.password = String(body.new_password);
        addLog(st, u.full_name, u.role, 'تغيير كلمة المرور');
        save(st); return { ok: true };
      }

      // Swimmer Portal
      if (method === 'GET' && pathname === '/api/portal/me') {
        const u = needAuth(st, token);
        const sw = st.swimmers.find(x => x.user_id === u.id);
        const pkgs = st.packages.filter(p => p.active);
        if (!sw) return { user: pubUser(u), swimmer: null, attendance: [], evaluations: [], payments: [], schedules: [], renewals: [], packages: pkgs };
        return {
          user: pubUser(u), swimmer: hydrateSwimmer(st, sw),
          attendance: st.attendance.filter(a => a.swimmer_id === sw.id).sort((a, b) => b.session_date.localeCompare(a.session_date)),
          evaluations: st.evaluations.filter(e => e.swimmer_id === sw.id).map(e => ({ ...e, coach_name: st.users.find(x => x.id === e.coach_id)?.full_name || '' })).reverse(),
          payments: st.payments.filter(p => p.swimmer_id === sw.id),
          schedules: st.schedules.filter(sc => sc.location_id === sw.location_id),
          renewals: st.renewals.filter(r => r.swimmer_id === sw.id).map(r => ({ ...r, package_name: st.packages.find(p => p.id === r.package_id)?.name || '' })),
          packages: pkgs
        };
      }
      if (method === 'PATCH' && pathname === '/api/portal/goal') {
        const u = needAuth(st, token);
        const sw = st.swimmers.find(x => x.user_id === u.id);
        if (!sw) fail('لا يوجد ملف سباح مربوط', 404);
        sw.personal_goal = String(body.personal_goal || '').trim().slice(0, 180);
        save(st); return { ok: true, personal_goal: sw.personal_goal };
      }
      if (method === 'POST' && pathname === '/api/portal/renewals') {
        const u = needAuth(st, token);
        const sw = st.swimmers.find(x => x.user_id === u.id);
        if (!sw) fail('لا يوجد ملف سباح مربوط', 404);
        const pkg = st.packages.find(p => p.id === Number(body.package_id));
        if (!pkg) fail('الباقة غير صحيحة');
        st.renewals.unshift({ id: nid(st), swimmer_id: sw.id, package_id: pkg.id, note: body.note || '', status: 'pending', created_at: todayStr() });
        addLog(st, sw.full_name, 'swimmer', `طلب تجديد باقة: ${pkg.name}`);
        save(st); return { ok: true, message: 'تم إرسال طلب التجديد بنجاح' };
      }

      // Admin Dashboard
      if (method === 'GET' && pathname === '/api/admin/dashboard') {
        const u = needAuth(st, token, 'dashboard');
        const isCoach = u.role === 'coach';
        const isMoney = u.role === 'owner' || u.role === 'accountant';
        const scopedSw = isCoach ? st.swimmers.filter(s => s.coach_id === u.id) : st.swimmers;
        const rev = st.payments.reduce((a, b) => a + Number(b.amount || 0), 0);
        const paid = st.payouts.reduce((a, b) => a + Number(b.amount || 0), 0);
        const coaches = st.users.filter(c => c.role === 'coach' && c.active).map(c => ({
          ...pubUser(c), swimmer_count: st.swimmers.filter(s => s.coach_id === c.id && s.status === 'active').length, due_amount: Number(c.hourly_rate || 0) * Number(c.hours_worked || 0)
        }));
        const trend = [];
        for (let i = 6; i >= 0; i--) {
          const d = new Date(); d.setDate(d.getDate() - i);
          const dt = d.toISOString().slice(0, 10);
          trend.push({ date: dt, label: d.toLocaleDateString('ar-EG', { weekday: 'short' }), count: st.attendance.filter(a => a.present && a.session_date === dt && (!isCoach || scopedSw.some(s => s.id === a.swimmer_id))).length });
        }
        const pmMap = {};
        st.payments.forEach(p => { pmMap[p.method] = (pmMap[p.method] || 0) + Number(p.amount || 0); });
        return {
          user: pubUser(u), today: todayStr(),
          badges: { pending_registrations: st.registrations.filter(r => r.status === 'pending').length, pending_renewals: st.renewals.filter(r => r.status === 'pending').length },
          summary: {
            total_swimmers: scopedSw.length, active_swimmers: scopedSw.filter(s => s.status === 'active').length,
            today_present: trend[trend.length - 1].count,
            pending_registrations: st.registrations.filter(r => r.status === 'pending').length,
            pending_renewals: st.renewals.filter(r => r.status === 'pending').length,
            total_revenue: isMoney ? rev : null, total_coaches_due: isMoney ? coaches.reduce((a, b) => a + b.due_amount, 0) : null,
            total_paid_coaches: isMoney ? paid : null, net_balance: isMoney ? rev - paid : null,
            my_hours: isCoach ? u.hours_worked : null, my_rate: isCoach ? u.hourly_rate : null, my_due: isCoach ? u.hours_worked * u.hourly_rate : null
          },
          attendance_trend: trend,
          branch_stats: st.locations.filter(l => l.active).map(l => ({ id: l.id, name: l.name, swimmers_count: st.swimmers.filter(s => s.location_id === l.id).length })),
          payment_methods: isMoney ? Object.entries(pmMap).map(([method, total]) => ({ method, total })) : [],
          coaches: isCoach ? [] : coaches,
          my_swimmers: isCoach ? scopedSw.map(s => hydrateSwimmer(st, s)) : [],
          recent_logs: (u.role === 'owner' || u.role === 'admin') ? st.logs.slice(0, 8) : []
        };
      }

      // Registrations & Renewals
      if (method === 'GET' && pathname === '/api/admin/registrations') {
        needAuth(st, token, 'requests');
        return { registrations: st.registrations.map(r => { const p = st.packages.find(x => x.id === Number(r.package_id)); return { ...r, location_name: st.locations.find(x => x.id === Number(r.location_id))?.name || '', package_name: p?.name || '', package_price: p?.price || 0 }; }) };
      }
      const regAp = pathname.match(/^\/api\/admin\/registrations\/(\d+)\/approve$/);
      if (method === 'POST' && regAp) {
        const u = needAuth(st, token, 'requests');
        const r = st.registrations.find(x => x.id === Number(regAp[1]));
        if (!r) fail('غير موجود', 404);
        const pkg = st.packages.find(x => x.id === Number(r.package_id));
        const swId = nid(st); let userId = null;
        if (body.create_portal_account) {
          const un = String(body.portal_username || `sw${swId}`).toLowerCase();
          if (String(body.portal_password || '').length < 6) fail('كلمة مرور حساب السباح 6 أحرف على الأقل');
          if (st.users.some(x => x.username.toLowerCase() === un)) fail('اسم المستخدم مستخدم بالفعل', 409);
          userId = nid(st);
          st.users.push({ id: userId, username: un, email: '', password: body.portal_password, full_name: r.name, role: 'swimmer', permissions: ['portal'], personal_theme: 'azure', personal_title: `سباح — ${r.level}`, personal_greeting: `أهلاً يا ${r.name.split(' ')[0]}!`, coach_level: '', hourly_rate: 0, hours_worked: 0, phone: r.phone, active: true });
        }
        st.swimmers.unshift({ id: swId, user_id: userId, full_name: r.name, age: r.age, phone: r.phone, level: r.level, location_id: r.location_id, package_id: r.package_id, coach_id: Number(body.coach_id) || null, sessions_total: pkg?.sessions || 8, sessions_used: 0, preferred_time: r.preferred_time, personal_goal: '', status: 'active' });
        r.status = 'approved';
        if (pkg?.price) st.payments.unshift({ id: nid(st), swimmer_id: swId, swimmer_name: r.name, amount: pkg.price, method: body.payment_method || 'نقدي', note: `تفعيل ${pkg.name}`, recorded_by: u.full_name, payment_date: todayStr() });
        addLog(st, u.full_name, u.role, `قبول وتسكين ${r.name}`); save(st); return { ok: true };
      }
      const regRj = pathname.match(/^\/api\/admin\/registrations\/(\d+)\/reject$/);
      if (method === 'POST' && regRj) {
        needAuth(st, token, 'requests');
        const r = st.registrations.find(x => x.id === Number(regRj[1]));
        if (r) r.status = 'rejected'; save(st); return { ok: true };
      }

      if (method === 'GET' && pathname === '/api/admin/renewals') {
        needAuth(st, token, 'renewals');
        return { renewals: st.renewals.map(r => { const sw = st.swimmers.find(s => s.id === r.swimmer_id); const p = st.packages.find(x => x.id === r.package_id); return { ...r, swimmer_name: sw?.full_name || '', swimmer_phone: sw?.phone || '', level: sw?.level || '', package_name: p?.name || '', package_price: p?.price || 0, package_sessions: p?.sessions || 0 }; }) };
      }
      const renAp = pathname.match(/^\/api\/admin\/renewals\/(\d+)\/approve$/);
      if (method === 'POST' && renAp) {
        const u = needAuth(st, token, 'renewals');
        const rr = st.renewals.find(x => x.id === Number(renAp[1])); if (!rr) fail('غير موجود', 404);
        const sw = st.swimmers.find(s => s.id === rr.swimmer_id); const pkg = st.packages.find(p => p.id === rr.package_id);
        if (sw && pkg) { sw.sessions_total += pkg.sessions; sw.status = 'active'; sw.package_id = pkg.id; }
        rr.status = 'approved';
        if (pkg && sw) st.payments.unshift({ id: nid(st), swimmer_id: sw.id, swimmer_name: sw.full_name, amount: pkg.price, method: body.payment_method || 'نقدي', note: `تجديد ${pkg.name}`, recorded_by: u.full_name, payment_date: todayStr() });
        save(st); return { ok: true };
      }
      const renRj = pathname.match(/^\/api\/admin\/renewals\/(\d+)\/reject$/);
      if (method === 'POST' && renRj) { needAuth(st, token, 'renewals'); const rr = st.renewals.find(x => x.id === Number(renRj[1])); if (rr) rr.status = 'rejected'; save(st); return { ok: true }; }

      // Swimmers (Owner, Admin, AND Coach can create!)
      if (method === 'GET' && pathname === '/api/admin/swimmers') {
        const u = needAuth(st, token, 'swimmers');
        const list = u.role === 'coach' ? st.swimmers.filter(s => s.coach_id === u.id) : st.swimmers;
        return { swimmers: list.map(s => hydrateSwimmer(st, s)), coaches: st.users.filter(c => c.role === 'coach').map(pubUser), locations: st.locations.filter(l => l.active), packages: st.packages.filter(p => p.active) };
      }
      if (method === 'POST' && pathname === '/api/admin/swimmers') {
        const u = needAuth(st, token, 'swimmers');
        if (!['owner', 'admin', 'coach'].includes(u.role)) fail('غير مصرح', 403);
        const swId = nid(st); const pkg = st.packages.find(p => p.id === Number(body.package_id));
        let userId = null;
        if (body.portal_username && String(body.portal_username).trim()) {
          const un = String(body.portal_username).trim().toLowerCase();
          if (String(body.portal_password || '').length < 6) fail('كلمة مرور البوابة يجب أن تكون 6 أحرف على الأقل');
          if (st.users.some(x => x.username.toLowerCase() === un)) fail('اسم المستخدم مستخدم بالفعل', 409);
          userId = nid(st);
          st.users.push({ id: userId, username: un, email: '', password: body.portal_password, full_name: body.full_name, role: 'swimmer', permissions: ['portal'], personal_theme: 'azure', personal_title: `سباح — ${body.level}`, personal_greeting: `أهلاً يا ${body.full_name}!`, coach_level: '', hourly_rate: 0, hours_worked: 0, phone: body.phone, active: true });
        }
        const sw = { id: swId, user_id: userId, full_name: body.full_name, age: body.age ? Number(body.age) : null, phone: body.phone, level: body.level || 'مبتدئ 1', location_id: Number(body.location_id) || null, package_id: Number(body.package_id) || null, coach_id: u.role === 'coach' ? u.id : (body.coach_id ? Number(body.coach_id) : null), sessions_total: pkg?.sessions || 8, sessions_used: 0, preferred_time: '', personal_goal: '', status: 'active' };
        st.swimmers.unshift(sw);
        addLog(st, u.full_name, u.role, `إضافة سباح: ${sw.full_name}`); save(st); return { swimmer: hydrateSwimmer(st, sw) };
      }
      const swPt = pathname.match(/^\/api\/admin\/swimmers\/(\d+)\/portal-account$/);
      if (method === 'POST' && swPt) {
        const u = needAuth(st, token, 'swimmers');
        if (!['owner', 'admin', 'coach'].includes(u.role)) fail('غير مصرح بإنشاء الحسابات', 403);
        const sw = st.swimmers.find(s => s.id === Number(swPt[1])); if (!sw) fail('غير موجود', 404);
        if (u.role === 'coach' && sw.coach_id !== u.id) fail('يمكنك إنشاء حساب لسباحيك فقط', 403);
        const un = String(body.username || '').trim().toLowerCase();
        if (un.length < 3) fail('اسم المستخدم 3 أحرف إنجليزية على الأقل');
        if (String(body.password || '').length < 6) fail('كلمة المرور 6 أحرف على الأقل');
        if (st.users.some(x => x.username.toLowerCase() === un)) fail('اسم المستخدم مستخدم بالفعل', 409);
        const userId = nid(st);
        st.users.push({ id: userId, username: un, email: '', password: body.password, full_name: sw.full_name, role: 'swimmer', permissions: ['portal'], personal_theme: 'azure', personal_title: `سباح — ${sw.level}`, personal_greeting: `أهلاً يا ${sw.full_name}!`, coach_level: '', hourly_rate: 0, hours_worked: 0, phone: sw.phone, active: true });
        sw.user_id = userId; addLog(st, u.full_name, u.role, `إنشاء حساب بوابة لـ ${sw.full_name}`); save(st); return { ok: true };
      }
      const swM = pathname.match(/^\/api\/admin\/swimmers\/(\d+)$/);
      if (swM && method === 'PATCH') {
        const u = needAuth(st, token, 'swimmers');
        const sw = st.swimmers.find(s => s.id === Number(swM[1])); if (!sw) fail('غير موجود', 404);
        if (u.role === 'coach' && sw.coach_id !== u.id) fail('غير مصرح', 403);
        Object.assign(sw, { full_name: body.full_name ?? sw.full_name, level: body.level ?? sw.level, coach_id: u.role === 'coach' ? sw.coach_id : (body.coach_id !== undefined ? (body.coach_id ? Number(body.coach_id) : null) : sw.coach_id), sessions_total: body.sessions_total !== undefined ? Number(body.sessions_total) : sw.sessions_total, sessions_used: body.sessions_used !== undefined ? Number(body.sessions_used) : sw.sessions_used, status: body.status ?? sw.status });
        save(st); return { ok: true };
      }
      if (swM && method === 'DELETE') { const u = needAuth(st, token, 'swimmers'); if (!['owner', 'admin'].includes(u.role)) fail('غير مصرح', 403); st.swimmers = st.swimmers.filter(s => s.id !== Number(swM[1])); save(st); return { ok: true }; }

      // Coaches
      if (method === 'GET' && pathname === '/api/admin/coaches') {
        needAuth(st, token, 'coaches');
        return { coaches: st.users.filter(c => c.role === 'coach').map(c => { const my = st.swimmers.filter(s => s.coach_id === c.id); return { ...pubUser(c), swimmers: my, swimmer_count: my.length, active_count: my.filter(s => s.status === 'active').length, due_amount: Number(c.hourly_rate || 0) * Number(c.hours_worked || 0) }; }) };
      }
      const coH = pathname.match(/^\/api\/admin\/coaches\/(\d+)\/hours$/);
      if (coH && method === 'POST') {
        const u = needAuth(st, token, 'coaches'); const c = st.users.find(x => x.id === Number(coH[1])); if (!c) fail('غير موجود', 404);
        c.hours_worked = Math.max(0, Number(c.hours_worked || 0) + Number(body.delta || 1));
        addLog(st, u.full_name, u.role, `تحديث ساعات ${c.full_name} (+${body.delta || 1})`); save(st); return { ok: true };
      }
      const coM = pathname.match(/^\/api\/admin\/coaches\/(\d+)$/);
      if (coM && method === 'PATCH') {
        const u = needAuth(st, token, 'coaches'); const c = st.users.find(x => x.id === Number(coM[1])); if (!c) fail('غير موجود', 404);
        if (u.role === 'owner') {
          if (body.full_name) c.full_name = String(body.full_name).trim();
          if (body.phone !== undefined) c.phone = String(body.phone).trim();
          if (body.personal_title !== undefined) c.personal_title = String(body.personal_title).trim();
          if (body.password && String(body.password).length >= 6) c.password = body.password;
          if (body.active !== undefined) c.active = Boolean(body.active);
        }
        c.coach_level = body.coach_level ?? c.coach_level;
        c.hourly_rate = Math.max(0, Number(body.hourly_rate ?? c.hourly_rate));
        c.hours_worked = Math.max(0, Number(body.hours_worked ?? c.hours_worked));
        save(st); return { ok: true };
      }

      // Attendance & Evaluations
      if (method === 'GET' && pathname === '/api/admin/attendance') {
        const u = needAuth(st, token, 'attendance'); const dt = params.get('date') || todayStr();
        const list = u.role === 'coach' ? st.swimmers.filter(s => s.coach_id === u.id) : st.swimmers;
        return { date: dt, swimmers: list.map(s => { const a = st.attendance.find(x => x.swimmer_id === s.id && x.session_date === dt); return { ...hydrateSwimmer(st, s), present: Boolean(a?.present), attendance_note: a?.note || '' }; }) };
      }
      if (method === 'POST' && pathname === '/api/admin/attendance') {
        const u = needAuth(st, token, 'attendance'); const dt = body.date || todayStr(); let count = 0;
        for (const r of (body.records || [])) {
          const sid = Number(r.swimmer_id);
          st.attendance = st.attendance.filter(a => !(a.swimmer_id === sid && a.session_date === dt));
          if (r.present) { count++; st.attendance.push({ id: nid(st), swimmer_id: sid, coach_id: u.id, session_date: dt, present: 1, note: r.note || '' }); }
          const sw = st.swimmers.find(s => s.id === sid);
          if (sw) sw.sessions_used = st.attendance.filter(a => a.swimmer_id === sid && a.present).length;
        }
        addLog(st, u.full_name, u.role, `حفظ حضور ${dt} (${count} حاضر)`); save(st); return { ok: true, present_count: count };
      }
      if (method === 'GET' && pathname === '/api/admin/evaluations') {
        const u = needAuth(st, token, 'evaluations');
        const sws = u.role === 'coach' ? st.swimmers.filter(s => s.coach_id === u.id) : st.swimmers;
        return { swimmers: sws, evaluations: st.evaluations.filter(e => u.role !== 'coach' || e.coach_id === u.id || sws.some(s => s.id === e.swimmer_id)).map(e => ({ ...e, swimmer_name: st.swimmers.find(s => s.id === e.swimmer_id)?.full_name || '', coach_name: st.users.find(c => c.id === e.coach_id)?.full_name || '' })).reverse() };
      }
      if (method === 'POST' && pathname === '/api/admin/evaluations') {
        const u = needAuth(st, token, 'evaluations'); const sw = st.swimmers.find(s => s.id === Number(body.swimmer_id));
        if (!sw || !body.note) fail('السباح والملاحظة مطلوبان');
        st.evaluations.push({ id: nid(st), swimmer_id: sw.id, coach_id: u.id, rating: Number(body.rating || 5), stroke_focus: body.stroke_focus || 'سباحة حرة', note: body.note, created_at: todayStr() });
        addLog(st, u.full_name, u.role, `تقييم للسباح ${sw.full_name}`); save(st); return { ok: true };
      }

      // Finance
      if (method === 'GET' && pathname === '/api/admin/finance') {
        needAuth(st, token, 'finance');
        const rev = st.payments.reduce((a, b) => a + Number(b.amount || 0), 0);
        const paid = st.payouts.reduce((a, b) => a + Number(b.amount || 0), 0);
        const coaches = st.users.filter(c => c.role === 'coach').map(c => ({ id: c.id, full_name: c.full_name, hourly_rate: c.hourly_rate, hours_worked: c.hours_worked, due_amount: c.hourly_rate * c.hours_worked }));
        return { summary: { total_revenue: rev, total_paid_coaches: paid, total_coaches_due: coaches.reduce((a, b) => a + b.due_amount, 0), net_balance: rev - paid }, payments: st.payments, payouts: st.payouts, coaches, swimmers: st.swimmers };
      }
      if (method === 'POST' && pathname === '/api/admin/payments') {
        const u = needAuth(st, token, 'finance'); const sw = st.swimmers.find(s => s.id === Number(body.swimmer_id));
        st.payments.unshift({ id: nid(st), swimmer_id: sw?.id || null, swimmer_name: sw?.full_name || 'إيراد عام', amount: Number(body.amount), method: body.method || 'نقدي', note: body.note || '', recorded_by: u.full_name, payment_date: todayStr() });
        save(st); return { ok: true };
      }
      const pDel = pathname.match(/^\/api\/admin\/payments\/(\d+)$/);
      if (method === 'DELETE' && pDel) { needAuth(st, token, 'finance'); st.payments = st.payments.filter(p => p.id !== Number(pDel[1])); save(st); return { ok: true }; }
      if (method === 'POST' && pathname === '/api/admin/payouts') {
        const u = needAuth(st, token, 'finance'); const c = st.users.find(x => x.id === Number(body.coach_id)); if (!c) fail('المدرب غير موجود', 404);
        st.payouts.unshift({ id: nid(st), coach_id: c.id, coach_name: c.full_name, amount: Number(body.amount), hours_paid: c.hours_worked, note: body.note || 'صرف مستحقات', recorded_by: u.full_name, payout_date: todayStr() });
        if (body.reset_hours) c.hours_worked = 0;
        save(st); return { ok: true };
      }

      // FULL OWNER CRUD: Catalog (Packages, Locations, Schedules)
      if (method === 'GET' && pathname === '/api/admin/catalog') {
        needAuth(st, token, 'catalog');
        return { locations: st.locations, packages: st.packages, schedules: st.schedules.map(sc => ({ ...sc, location_name: st.locations.find(l => l.id === sc.location_id)?.name || '' })) };
      }
      if (method === 'POST' && pathname === '/api/admin/packages') {
        const u = needAuth(st, token, 'catalog'); if (u.role !== 'owner') fail('تعديل وإضافة الباقات للمدير العام فقط', 403);
        const features = String(body.features_text || '').split('\n').map(x => x.trim()).filter(Boolean);
        st.packages.push({ id: nid(st), name: body.name, kind: body.kind === 'private' ? 'private' : 'group', sessions: Math.max(1, Number(body.sessions || 4)), price: Math.max(0, Number(body.price || 0)), badge: body.badge || '', description: body.description || '', features, featured: Boolean(body.featured), active: 1 });
        addLog(st, u.full_name, u.role, `إضافة باقة ${body.name} (${body.price} ج)`); save(st); return { ok: true };
      }
      const pkM = pathname.match(/^\/api\/admin\/packages\/(\d+)$/);
      if (pkM && method === 'PATCH') {
        const u = needAuth(st, token, 'catalog'); if (u.role !== 'owner') fail('تعديل الباقات للمدير العام فقط', 403);
        const p = st.packages.find(x => x.id === Number(pkM[1])); if (!p) fail('غير موجود', 404);
        Object.assign(p, {
          name: body.name ?? p.name, kind: body.kind ?? p.kind,
          sessions: body.sessions !== undefined ? Number(body.sessions) : p.sessions,
          price: body.price !== undefined ? Number(body.price) : p.price,
          badge: body.badge ?? p.badge, description: body.description ?? p.description,
          features: body.features_text !== undefined ? String(body.features_text).split('\n').map(x => x.trim()).filter(Boolean) : p.features,
          featured: body.featured !== undefined ? Boolean(body.featured) : p.featured,
          active: body.active !== undefined ? (body.active ? 1 : 0) : p.active
        });
        addLog(st, u.full_name, u.role, `تعديل باقة ${p.name} (${p.price} ج)`); save(st); return { ok: true };
      }
      if (pkM && method === 'DELETE') {
        const u = needAuth(st, token, 'catalog'); if (u.role !== 'owner') fail('للمدير العام فقط', 403);
        const p = st.packages.find(x => x.id === Number(pkM[1])); if (p) p.active = 0; save(st); return { ok: true };
      }

      if (method === 'POST' && pathname === '/api/admin/locations') {
        const u = needAuth(st, token, 'catalog'); if (!['owner', 'admin'].includes(u.role)) fail('غير مصرح', 403);
        st.locations.push({ id: nid(st), name: body.name, address: body.address || '', pool_type: body.pool_type || 'حمام سباحة مجهز', phone: body.phone || '', active: 1 });
        addLog(st, u.full_name, u.role, `إضافة فرع ${body.name}`); save(st); return { ok: true };
      }
      const loM = pathname.match(/^\/api\/admin\/locations\/(\d+)$/);
      if (loM && method === 'PATCH') {
        const u = needAuth(st, token, 'catalog'); if (u.role !== 'owner') fail('للمدير العام فقط', 403);
        const l = st.locations.find(x => x.id === Number(loM[1])); if (!l) fail('غير موجود', 404);
        Object.assign(l, { name: body.name ?? l.name, address: body.address ?? l.address, pool_type: body.pool_type ?? l.pool_type, phone: body.phone ?? l.phone, active: body.active !== undefined ? (body.active ? 1 : 0) : l.active });
        addLog(st, u.full_name, u.role, `تعديل فرع ${l.name}`); save(st); return { ok: true };
      }
      if (loM && method === 'DELETE') {
        const u = needAuth(st, token, 'catalog'); if (u.role !== 'owner') fail('للمدير العام فقط', 403);
        const l = st.locations.find(x => x.id === Number(loM[1])); if (l) l.active = 0; save(st); return { ok: true };
      }

      if (method === 'POST' && pathname === '/api/admin/schedules') {
        needAuth(st, token, 'catalog');
        st.schedules.push({ id: nid(st), location_id: Number(body.location_id), days: body.days, time_text: body.time_text, level_group: body.level_group || 'كل المستويات', coach_name: body.coach_name || '' });
        save(st); return { ok: true };
      }
      const sM = pathname.match(/^\/api\/admin\/schedules\/(\d+)$/);
      if (sM && method === 'PATCH') {
        needAuth(st, token, 'catalog');
        const sc = st.schedules.find(x => x.id === Number(sM[1])); if (!sc) fail('غير موجود', 404);
        Object.assign(sc, { location_id: Number(body.location_id ?? sc.location_id), days: body.days ?? sc.days, time_text: body.time_text ?? sc.time_text, level_group: body.level_group ?? sc.level_group, coach_name: body.coach_name ?? sc.coach_name });
        save(st); return { ok: true };
      }
      if (sM && method === 'DELETE') { needAuth(st, token, 'catalog'); st.schedules = st.schedules.filter(s => s.id !== Number(sM[1])); save(st); return { ok: true }; }

      // Staff & Accounts (OWNER, ADMIN, AND COACH!)
      if (method === 'GET' && pathname === '/api/admin/staff') {
        const u = needAuth(st, token, 'staff');
        const allowed = allowedRolesToCreate(u.role);
        let list = [];
        if (u.role === 'owner') list = st.users;
        else if (u.role === 'admin') list = st.users.filter(x => x.role === 'coach' || x.role === 'swimmer');
        else if (u.role === 'coach') list = st.users.filter(x => st.swimmers.some(s => s.user_id === x.id && s.coach_id === u.id));
        return { staff: list.map(pubUser), all_pages: ALL_PAGES, creatable_roles: allowed };
      }
      if (method === 'POST' && pathname === '/api/admin/staff') {
        const u = needAuth(st, token, 'staff');
        const allowed = allowedRolesToCreate(u.role);
        if (!allowed.includes(body.role)) fail('ليست لديك صلاحية إنشاء هذا النوع من الحسابات', 403);
        const un = String(body.username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
        if (!body.full_name || un.length < 3 || String(body.password || '').length < 6) fail('الاسم واسم المستخدم الإنجليزي (3+ أحرف) وكلمة المرور (6+ أحرف) مطلوبة');
        if (st.users.some(x => x.username.toLowerCase() === un)) fail('اسم المستخدم مسجل بالفعل', 409);
        const id = nid(st);
        const role = body.role;
        st.users.push({
          id, username: un, email: body.email || '', password: body.password, full_name: body.full_name,
          role, permissions: [...(ROLE_DEFAULT_PERMS[role] || [])], personal_theme: body.personal_theme || 'azure',
          personal_title: body.personal_title || ROLE_LABELS[role], personal_greeting: body.personal_greeting || `أهلاً ${body.full_name}`,
          coach_level: body.coach_level || '', hourly_rate: Number(body.hourly_rate || 0), hours_worked: 0, phone: body.phone || '', active: true
        });
        if (role === 'swimmer') {
          const loc = st.locations.find(l => l.active);
          const pkg = st.packages.find(p => p.active);
          st.swimmers.unshift({
            id: nid(st), user_id: id, full_name: body.full_name, age: body.age ? Number(body.age) : null,
            phone: String(body.phone || '').trim(), level: body.level || 'مبتدئ 1',
            location_id: body.location_id ? Number(body.location_id) : (loc?.id || null),
            package_id: body.package_id ? Number(body.package_id) : (pkg?.id || null),
            coach_id: u.role === 'coach' ? u.id : (body.coach_id ? Number(body.coach_id) : null),
            sessions_total: pkg?.sessions || 8, sessions_used: 0, preferred_time: '', personal_goal: '', status: 'active'
          });
        }
        addLog(st, u.full_name, u.role, `إنشاء حساب ${ROLE_LABELS[role]}: ${body.full_name}`);
        save(st); return { ok: true, id };
      }
      const stM = pathname.match(/^\/api\/admin\/staff\/(\d+)$/);
      if (stM && method === 'PATCH') {
        const u = needAuth(st, token, 'staff'); const t = st.users.find(x => x.id === Number(stM[1])); if (!t) fail('غير موجود', 404);
        if (u.role !== 'owner' && !allowedRolesToCreate(u.role).includes(t.role)) fail('غير مصرح', 403);
        t.full_name = body.full_name ?? t.full_name;
        t.phone = body.phone ?? t.phone;
        t.personal_theme = body.personal_theme ?? t.personal_theme;
        t.personal_greeting = body.personal_greeting ?? t.personal_greeting;
        t.personal_title = body.personal_title ?? t.personal_title;
        if (body.coach_level !== undefined) t.coach_level = String(body.coach_level).trim();
        if (body.password && String(body.password).length >= 6) t.password = body.password;
        if (u.role === 'owner' && Array.isArray(body.permissions)) t.permissions = body.permissions;
        if (body.hourly_rate !== undefined) t.hourly_rate = Number(body.hourly_rate);
        if (body.active !== undefined) t.active = Boolean(body.active);
        save(st); return { ok: true };
      }
      if (stM && method === 'DELETE') {
        const u = needAuth(st, token, 'staff'); if (u.role !== 'owner') fail('حذف الحسابات للمدير العام فقط', 403);
        if (Number(stM[1]) === u.id) fail('لا يمكنك حذف حسابك الحالي');
        st.users = st.users.filter(x => x.id !== Number(stM[1])); save(st); return { ok: true };
      }

      if (method === 'GET' && pathname === '/api/admin/logs') { needAuth(st, token, 'logs'); return { logs: st.logs }; }
      if (method === 'GET' && pathname === '/api/admin/settings') {
        needAuth(st, token, 'settings');
        return { settings: { ...st.settings, telegram_configured: Boolean(st.settings.telegram_bot_token) } };
      }
      if (method === 'PATCH' && pathname === '/api/admin/settings') {
        const u = needAuth(st, token, 'settings'); if (u.role !== 'owner') fail('للمدير العام فقط', 403);
        const keys = ['academy_name', 'academy_tagline', 'academy_phone', 'academy_whatsapp', 'academy_email', 'academy_hours', 'academy_branches_note', 'telegram_chat_id'];
        for (const k of keys) { if (body[k] !== undefined) st.settings[k] = String(body[k]); }
        if (body.telegram_bot_token && String(body.telegram_bot_token).trim()) {
          st.settings.telegram_bot_token = String(body.telegram_bot_token).trim();
        }
        addLog(st, u.full_name, u.role, 'تحديث بيانات وأرقام الأكاديمية'); save(st); return { ok: true };
      }

      fail('المسار غير موجود', 404);
    }
  };
})();
