/* Persistent Browser Cloud Adapter for 24/7 GitHub Pages Hosting
   Implements the exact same API contract as server/server.js so both websites
   work immediately 24/7 without a laptop. */
(function () {
  const STORE_KEY = 'aqua_motion_cloud_v1';

  const ALL_PAGES = [
    'dashboard', 'requests', 'renewals', 'swimmers', 'coaches',
    'attendance', 'evaluations', 'finance', 'catalog', 'staff', 'logs', 'settings'
  ];

  const ROLE_DEFAULT_PERMS = {
    owner: [...ALL_PAGES],
    admin: ['dashboard', 'requests', 'renewals', 'swimmers', 'coaches', 'attendance', 'catalog', 'logs'],
    coach: ['dashboard', 'swimmers', 'attendance', 'evaluations'],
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

  function todayStr() { return new Date().toISOString().slice(0, 10); }
  function fmtDaysAgo(n) {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d.toISOString().slice(0, 10);
  }

  function initialState() {
    return {
      nextId: 100,
      settings: {
        academy_name: 'Aqua Motion Swim Academy',
        academy_tagline: 'Swim Beyond Your Limits',
        academy_phone: '0100-000-0000',
        academy_email: 'hello@aquamotion.eg',
        academy_hours: 'يوميًا من 9 صباحًا حتى 10 مساءً',
        telegram_chat_id: '',
        telegram_bot_token: ''
      },
      locations: [
        { id: 1, name: 'U Club المحمودية', address: 'طريق المحمودية — الإسكندرية', pool_type: 'حمام مغطى ومكيف طوال العام', phone: '0100-000-0001', active: 1 },
        { id: 2, name: 'مركز شباب سموحة', address: 'سموحة — الإسكندرية', pool_type: 'حمام نصف أولمبي مجهز بحارات تدريب', phone: '0100-000-0002', active: 1 }
      ],
      packages: [
        { id: 1, name: 'جروب 4 حصص', kind: 'group', sessions: 4, price: 500, badge: 'مرنة للتجربة', description: 'مناسبة للبداية الهادئة وكسر رهبة المياه في مجموعة صغيرة.', features: ['4 حصص تدريبية شهريًا', 'مجموعات صغيرة العدد', 'تقييم مستوى أولي', 'متابعة منقذ ومدرب بالحارة'], featured: false, active: 1 },
        { id: 2, name: 'جروب 8 حصص', kind: 'group', sessions: 8, price: 900, badge: 'الأكثر اختيارًا', description: 'الخيار المتوازن لإتقان المهارات الأساسية وتحسين السرعة واللياقة.', features: ['حصتان أسبوعيًا (60 دقيقة)', 'تدرج واضح بين المستويات', 'بوابة شخصية لمتابعة الحضور', 'تقرير تقييم شهري من الكابتن'], featured: true, active: 1 },
        { id: 3, name: 'برايفت 4 حصص', kind: 'private', sessions: 4, price: 1300, badge: 'تدريب فردي', description: 'تركيز كامل 1-على-1 لتصحيح التكنيك أو التجهيز السريع.', features: ['4 حصص فردية خاصة', 'خطة تدريب مصممة خصيصًا لك', 'تحديد الموعد بالاتفاق مع المدرب', 'ملاحظات فنية بعد كل حصة'], featured: false, active: 1 },
        { id: 4, name: 'برايفت 8 حصص', kind: 'private', sessions: 8, price: 2400, badge: 'احترافي VIP', description: 'أسرع مسار للتطور وإتقان الـ 4 عومات والاستعداد للبطولات.', features: ['8 حصص فردية مكثفة', 'تحليل دقيق للحركة والانطلاق', 'قياس أزمنة أسبوعي', 'أولوية في اختيار الحارة والموعد'], featured: false, active: 1 }
      ],
      schedules: [
        { id: 1, location_id: 1, days: 'السبت والاثنين والأربعاء', time_text: '5:00 م — 6:00 م', level_group: 'مبتدئ 1 - 2', coach_name: 'كابتن سارة محمود' },
        { id: 2, location_id: 1, days: 'السبت والاثنين والأربعاء', time_text: '6:15 م — 7:15 م', level_group: 'مبتدئ 3 - 4', coach_name: 'كابتن أحمد طارق' },
        { id: 3, location_id: 1, days: 'الأحد والثلاثاء والخميس', time_text: '7:00 م — 8:00 م', level_group: 'متقدم 1 - 3 وبطولات', coach_name: 'كابتن محمد صلاح' },
        { id: 4, location_id: 2, days: 'الجمعة والسبت', time_text: '10:00 ص — 11:00 ص', level_group: 'مبتدئ 1 - 2', coach_name: 'كابتن سارة محمود' },
        { id: 5, location_id: 2, days: 'الأحد والثلاثاء', time_text: '5:30 م — 6:30 م', level_group: 'متوسط ومتقدم', coach_name: 'كابتن أحمد طارق' }
      ],
      users: [
        { id: 1, username: 'owner', email: 'owner@aquamotion.eg', password: 'aqua1234', full_name: 'المدير العام', role: 'owner', permissions: [...ROLE_DEFAULT_PERMS.owner], personal_theme: 'sapphire', personal_title: 'مؤسس ومدير الأكاديمية', personal_greeting: 'نظرة شاملة وهادئة على نبض Aqua Motion اليوم', coach_level: '', hourly_rate: 0, hours_worked: 0, phone: '01000000001', active: true },
        { id: 2, username: 'admin', email: 'admin@aquamotion.eg', password: 'aqua1234', full_name: 'أحمد حسن', role: 'admin', permissions: [...ROLE_DEFAULT_PERMS.admin], personal_theme: 'azure', personal_title: 'منسق العمليات والتسجيل', personal_greeting: 'مساحتك لتنظيم الطلبات والجدول اليومي بسلاسة', coach_level: '', hourly_rate: 0, hours_worked: 0, phone: '01000000002', active: true },
        { id: 3, username: 'coach', email: 'salah@aquamotion.eg', password: 'aqua1234', full_name: 'كابتن محمد صلاح', role: 'coach', permissions: [...ROLE_DEFAULT_PERMS.coach], personal_theme: 'deep', personal_title: 'مدرب فرق المتقدمين والبطولات', personal_greeting: 'تابع أبطالك، سجل الحضور، واكتب تقييمات الحصة بسهولة', coach_level: 'متقدم 3', hourly_rate: 160, hours_worked: 24, phone: '01000000003', active: true },
        { id: 4, username: 'sara', email: 'sara@aquamotion.eg', password: 'aqua1234', full_name: 'كابتن سارة محمود', role: 'coach', permissions: [...ROLE_DEFAULT_PERMS.coach], personal_theme: 'mist', personal_title: 'مدربة تأسيس المبتدئين والأطفال', personal_greeting: 'خطوة بخطوة لبناء الثقة والمتعة داخل المياه', coach_level: 'مبتدئ 1', hourly_rate: 120, hours_worked: 30, phone: '01000000004', active: true },
        { id: 5, username: 'tarek', email: 'tarek@aquamotion.eg', password: 'aqua1234', full_name: 'كابتن أحمد طارق', role: 'coach', permissions: [...ROLE_DEFAULT_PERMS.coach], personal_theme: 'cerulean', personal_title: 'مدرب المستوى المتوسط وتطوير التكنيك', personal_greeting: 'الهدوء والتوافق الحركي أساس كل سباح متميز', coach_level: 'مبتدئ 4', hourly_rate: 135, hours_worked: 18, phone: '01000000005', active: true },
        { id: 6, username: 'accountant', email: 'finance@aquamotion.eg', password: 'aqua1234', full_name: 'محمود عادل', role: 'accountant', permissions: [...ROLE_DEFAULT_PERMS.accountant], personal_theme: 'cobalt', personal_title: 'المسؤول المالي والخزينة', personal_greeting: 'لوحة مالية دقيقة للإيرادات ومستحقات المدربين', coach_level: '', hourly_rate: 0, hours_worked: 0, phone: '01000000006', active: true },
        { id: 7, username: 'youssef', email: 'youssef@aquamotion.eg', password: 'swim1234', full_name: 'يوسف طارق', role: 'swimmer', permissions: ['portal'], personal_theme: 'azure', personal_title: 'سباح — مستوى مبتدئ 4', personal_greeting: 'أهلاً يا يوسف! استمر بنفس الإيقاع الهادئ والمنظم', coach_level: '', hourly_rate: 0, hours_worked: 0, phone: '01012345678', active: true },
        { id: 8, username: 'laila', email: 'laila@aquamotion.eg', password: 'swim1234', full_name: 'ليلى هاني', role: 'swimmer', permissions: ['portal'], personal_theme: 'mist', personal_title: 'سباحة — مستوى مبتدئ 1', personal_greeting: 'أهلاً يا ليلى! كل حصة تقربك أكتر من نجمتك الأولى', coach_level: '', hourly_rate: 0, hours_worked: 0, phone: '01198765432', active: true },
        { id: 9, username: 'hamza', email: 'hamza@aquamotion.eg', password: 'swim1234', full_name: 'حمزة وائل', role: 'swimmer', permissions: ['portal'], personal_theme: 'sapphire', personal_title: 'سباح — مستوى متقدم 3', personal_greeting: 'أهلاً يا حمزة! تركيزنا الشهر ده على الانطلاق والدوران', coach_level: '', hourly_rate: 0, hours_worked: 0, phone: '01234567890', active: true }
      ],
      swimmers: [
        { id: 1, user_id: 7, full_name: 'يوسف طارق', age: 11, phone: '01012345678', level: 'مبتدئ 4', location_id: 1, package_id: 2, coach_id: 5, sessions_total: 8, sessions_used: 5, preferred_time: 'فترة مسائية (6 م - 7 م)', personal_goal: 'إتقان التنفس الجانبي والسباحة الحرة لمسافة 50 متر بهدوء', status: 'active' },
        { id: 2, user_id: 8, full_name: 'ليلى هاني', age: 8, phone: '01198765432', level: 'مبتدئ 1', location_id: 2, package_id: 1, coach_id: 4, sessions_total: 4, sessions_used: 2, preferred_time: 'عطلة نهاية الأسبوع (الجمعة والسبت)', personal_goal: 'الطفو على الظهر بثقة والانزلاق لمسافة 10 أمتار', status: 'active' },
        { id: 3, user_id: 9, full_name: 'حمزة وائل', age: 14, phone: '01234567890', level: 'متقدم 3', location_id: 1, package_id: 4, coach_id: 3, sessions_total: 8, sessions_used: 6, preferred_time: 'فترة مسائية (7 م - 8 م)', personal_goal: 'تحسين زمن 50م حرة وتجهيز الدوران السريع للبطولات', status: 'active' }
      ],
      registrations: [
        { id: 1, name: 'آدم كريم', age: 9, phone: '01055443322', level: 'مبتدئ 1', location_id: 1, package_id: 2, preferred_time: 'فترة مسائية (5 م - 6 م)', notes: 'يفضل البدء الأسبوع القادم', status: 'pending', created_at: fmtDaysAgo(0) },
        { id: 2, name: 'مريم خالد', age: 12, phone: '01122334455', level: 'مبتدئ 3', location_id: 2, package_id: 3, preferred_time: 'الأحد والثلاثاء', notes: 'تريد التركيز على سباحة الصدر', status: 'pending', created_at: fmtDaysAgo(0) }
      ],
      renewals: [
        { id: 1, swimmer_id: 3, package_id: 4, note: 'تجديد بنفس الموعد مع كابتن محمد صلاح', status: 'pending', created_at: fmtDaysAgo(0) }
      ],
      attendance: [
        { id: 1, swimmer_id: 1, coach_id: 5, session_date: fmtDaysAgo(1), present: 1, note: 'جاهز لانتقال قريب لمتقدم 1' },
        { id: 2, swimmer_id: 1, coach_id: 5, session_date: fmtDaysAgo(3), present: 1, note: 'سرعة ثابتة ومريحة' },
        { id: 3, swimmer_id: 2, coach_id: 4, session_date: fmtDaysAgo(1), present: 1, note: 'أول طفو حر ناجح بدون مساعدة' },
        { id: 4, swimmer_id: 3, coach_id: 3, session_date: fmtDaysAgo(0), present: 1, note: 'قياس زمن ممتاز في 50م حرة' },
        { id: 5, swimmer_id: 3, coach_id: 3, session_date: fmtDaysAgo(5), present: 1, note: 'تحمل قوي في مجموعات الفراشة' }
      ],
      evaluations: [
        { id: 1, swimmer_id: 1, coach_id: 5, rating: 5, stroke_focus: 'سباحة حرة (Freestyle)', note: 'أداء هادئ ومتوازن يا يوسف. حاول تركز الحصة الجاية على مدّ الذراع بالكامل قبل الشد.', created_at: fmtDaysAgo(1) },
        { id: 2, swimmer_id: 2, coach_id: 4, rating: 5, stroke_focus: 'أساسيات الطفو والثقة', note: 'شاطرة جدًا يا ليلى! ابتسامتك وهدوئك في المية خلّوا التطور أسرع بكتير.', created_at: fmtDaysAgo(1) },
        { id: 3, swimmer_id: 3, coach_id: 3, rating: 5, stroke_focus: 'الانطلاق والدوران (Starts & Turns)', note: 'رد فعل ممتاز على صافرة البداية. هنشتغل الأسبوع الجاي على أول 3 ضربات تحت المياه.', created_at: fmtDaysAgo(0) }
      ],
      payments: [
        { id: 1, swimmer_id: 1, swimmer_name: 'يوسف طارق', amount: 900, method: 'تحويل بنكي / InstaPay', note: 'جروب 8 حصص — U Club المحمودية', recorded_by: 'محمود عادل', payment_date: fmtDaysAgo(14) },
        { id: 2, swimmer_id: 2, swimmer_name: 'ليلى هاني', amount: 500, method: 'نقدي', note: 'جروب 4 حصص — مركز شباب سموحة', recorded_by: 'محمود عادل', payment_date: fmtDaysAgo(8) },
        { id: 3, swimmer_id: 3, swimmer_name: 'حمزة وائل', amount: 2400, method: 'تحويل بنكي / InstaPay', note: 'برايفت 8 حصص — تجهيز بطولات', recorded_by: 'محمود عادل', payment_date: fmtDaysAgo(11) },
        { id: 4, swimmer_id: null, swimmer_name: 'تجديد مجموعة الشهر الماضي', amount: 1800, method: 'محفظة إلكترونية', note: 'إيرادات متفرقة', recorded_by: 'محمود عادل', payment_date: fmtDaysAgo(25) }
      ],
      payouts: [
        { id: 1, coach_id: 4, coach_name: 'كابتن سارة محمود', amount: 1200, hours_paid: 10, note: 'دفعة مقدمة من حساب ساعات الشهر', recorded_by: 'محمود عادل', payout_date: fmtDaysAgo(15) }
      ],
      logs: [
        { id: 1, actor_name: 'النظام', actor_role: 'system', action: 'تم تشغيل المنصة أونلاين ببيانات Aqua Motion الجاهزة', created_at: `${todayStr()} 09:00` }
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
  function nid(st) { st.nextId = (st.nextId || 100) + 1; return st.nextId; }
  function pubUser(u) {
    if (!u) return null;
    const { password, ...rest } = u;
    return { ...rest, role_label: ROLE_LABELS[u.role] || u.role };
  }
  function addLog(st, actor, role, action) {
    st.logs.unshift({ id: nid(st), actor_name: actor, actor_role: role, action, created_at: `${todayStr()} ${new Date().toTimeString().slice(0, 5)}` });
    if (st.logs.length > 100) st.logs.pop();
  }
  function fail(msg, status = 400) {
    const e = new Error(msg); e.status = status; throw e;
  }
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
        return { ok: true, mode: 'cloud-browser' };
      }

      if (method === 'GET' && pathname === '/api/public/overview') {
        const coaches = st.users.filter(u => u.role === 'coach' && u.active).map(c => ({
          id: c.id, full_name: c.full_name, personal_title: c.personal_title, coach_level: c.coach_level, personal_theme: c.personal_theme
        }));
        return {
          academy: {
            name: st.settings.academy_name, tagline: st.settings.academy_tagline,
            phone: st.settings.academy_phone, email: st.settings.academy_email, hours: st.settings.academy_hours
          },
          stats: { swimmers: st.swimmers.length + 440, coaches: coaches.length, branches: st.locations.length, sessions_logged: st.attendance.length + 1200 },
          locations: st.locations, packages: st.packages,
          schedules: st.schedules.map(sc => ({ ...sc, location_name: st.locations.find(l => l.id === sc.location_id)?.name || '' })),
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
        const u = st.users.find(x => (x.username.toLowerCase() === idf || (x.email || '').toLowerCase() === idf) && x.active);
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
        save(st);
        return { user: pubUser(u) };
      }

      if (method === 'GET' && pathname === '/api/portal/me') {
        const u = needAuth(st, token);
        const sw = st.swimmers.find(x => x.user_id === u.id);
        if (!sw) return { user: pubUser(u), swimmer: null, attendance: [], evaluations: [], payments: [], schedules: [], renewals: [], packages: st.packages };
        return {
          user: pubUser(u),
          swimmer: hydrateSwimmer(st, sw),
          attendance: st.attendance.filter(a => a.swimmer_id === sw.id).sort((a, b) => b.session_date.localeCompare(a.session_date)),
          evaluations: st.evaluations.filter(e => e.swimmer_id === sw.id).map(e => ({ ...e, coach_name: st.users.find(x => x.id === e.coach_id)?.full_name || '' })).reverse(),
          payments: st.payments.filter(p => p.swimmer_id === sw.id),
          schedules: st.schedules.filter(sc => sc.location_id === sw.location_id),
          renewals: st.renewals.filter(r => r.swimmer_id === sw.id).map(r => ({ ...r, package_name: st.packages.find(p => p.id === r.package_id)?.name || '' })),
          packages: st.packages
        };
      }

      if (method === 'PATCH' && pathname === '/api/portal/goal') {
        const u = needAuth(st, token);
        const sw = st.swimmers.find(x => x.user_id === u.id);
        if (!sw) fail('لا يوجد ملف سباح مربوط', 404);
        sw.personal_goal = String(body.personal_goal || '').trim().slice(0, 180);
        save(st);
        return { ok: true, personal_goal: sw.personal_goal };
      }

      if (method === 'POST' && pathname === '/api/portal/renewals') {
        const u = needAuth(st, token);
        const sw = st.swimmers.find(x => x.user_id === u.id);
        if (!sw) fail('لا يوجد ملف سباح مربوط', 404);
        const pkg = st.packages.find(p => p.id === Number(body.package_id));
        if (!pkg) fail('الباقة غير صحيحة');
        st.renewals.unshift({ id: nid(st), swimmer_id: sw.id, package_id: pkg.id, note: body.note || '', status: 'pending', created_at: todayStr() });
        addLog(st, sw.full_name, 'swimmer', `طلب تجديد باقة: ${pkg.name}`);
        save(st);
        return { ok: true, message: 'تم إرسال طلب التجديد لإدارة الأكاديمية بنجاح' };
      }

      if (method === 'GET' && pathname === '/api/admin/dashboard') {
        const u = needAuth(st, token, 'dashboard');
        const isCoach = u.role === 'coach';
        const isMoney = u.role === 'owner' || u.role === 'accountant';
        const scopedSw = isCoach ? st.swimmers.filter(s => s.coach_id === u.id) : st.swimmers;
        const rev = st.payments.reduce((a, b) => a + Number(b.amount || 0), 0);
        const paid = st.payouts.reduce((a, b) => a + Number(b.amount || 0), 0);
        const coaches = st.users.filter(c => c.role === 'coach').map(c => ({
          ...pubUser(c),
          swimmer_count: st.swimmers.filter(s => s.coach_id === c.id && s.status === 'active').length,
          due_amount: Number(c.hourly_rate || 0) * Number(c.hours_worked || 0)
        }));
        const totalDue = coaches.reduce((a, b) => a + b.due_amount, 0);
        const trend = [];
        for (let i = 6; i >= 0; i--) {
          const dt = fmtDaysAgo(i);
          const count = st.attendance.filter(a => a.present && a.session_date === dt && (!isCoach || scopedSw.some(s => s.id === a.swimmer_id))).length;
          trend.push({ date: dt, label: new Date(dt).toLocaleDateString('ar-EG', { weekday: 'short' }), count });
        }
        const pmMap = {};
        st.payments.forEach(p => { pmMap[p.method] = (pmMap[p.method] || 0) + Number(p.amount || 0); });
        return {
          user: pubUser(u), today: todayStr(),
          badges: {
            pending_registrations: st.registrations.filter(r => r.status === 'pending').length,
            pending_renewals: st.renewals.filter(r => r.status === 'pending').length
          },
          summary: {
            total_swimmers: scopedSw.length,
            active_swimmers: scopedSw.filter(s => s.status === 'active').length,
            today_present: trend[trend.length - 1].count,
            pending_registrations: st.registrations.filter(r => r.status === 'pending').length,
            pending_renewals: st.renewals.filter(r => r.status === 'pending').length,
            total_revenue: isMoney ? rev : null,
            total_coaches_due: isMoney ? totalDue : null,
            total_paid_coaches: isMoney ? paid : null,
            net_balance: isMoney ? rev - paid : null,
            my_hours: isCoach ? u.hours_worked : null,
            my_rate: isCoach ? u.hourly_rate : null,
            my_due: isCoach ? u.hours_worked * u.hourly_rate : null
          },
          attendance_trend: trend,
          branch_stats: st.locations.map(l => ({ id: l.id, name: l.name, swimmers_count: st.swimmers.filter(s => s.location_id === l.id).length })),
          payment_methods: isMoney ? Object.entries(pmMap).map(([method, total]) => ({ method, total })) : [],
          coaches: isCoach ? [] : coaches,
          my_swimmers: isCoach ? scopedSw.map(s => hydrateSwimmer(st, s)) : [],
          recent_logs: (u.role === 'owner' || u.role === 'admin') ? st.logs.slice(0, 8) : []
        };
      }

      if (method === 'GET' && pathname === '/api/admin/registrations') {
        needAuth(st, token, 'requests');
        return {
          registrations: st.registrations.map(r => {
            const p = st.packages.find(x => x.id === Number(r.package_id));
            return { ...r, location_name: st.locations.find(x => x.id === Number(r.location_id))?.name || '', package_name: p?.name || '', package_price: p?.price || 0 };
          })
        };
      }

      const regAp = pathname.match(/^\/api\/admin\/registrations\/(\d+)\/approve$/);
      if (method === 'POST' && regAp) {
        const u = needAuth(st, token, 'requests');
        const r = st.registrations.find(x => x.id === Number(regAp[1]));
        if (!r) fail('الطلب غير موجود', 404);
        const pkg = st.packages.find(x => x.id === Number(r.package_id));
        const swId = nid(st);
        let userId = null;
        if (body.create_portal_account) {
          userId = nid(st);
          st.users.push({
            id: userId, username: String(body.portal_username || `sw${swId}`).toLowerCase(),
            email: '', password: body.portal_password || 'swim1234', full_name: r.name,
            role: 'swimmer', permissions: ['portal'], personal_theme: 'azure',
            personal_title: `سباح — ${r.level}`, personal_greeting: `أهلاً يا ${r.name.split(' ')[0]}! دي مساحتك الشخصية`,
            coach_level: '', hourly_rate: 0, hours_worked: 0, phone: r.phone, active: true
          });
        }
        st.swimmers.unshift({
          id: swId, user_id: userId, full_name: r.name, age: r.age, phone: r.phone, level: r.level,
          location_id: r.location_id, package_id: r.package_id, coach_id: Number(body.coach_id) || null,
          sessions_total: pkg?.sessions || 8, sessions_used: 0, preferred_time: r.preferred_time, personal_goal: '', status: 'active'
        });
        r.status = 'approved';
        if (pkg?.price) {
          st.payments.unshift({ id: nid(st), swimmer_id: swId, swimmer_name: r.name, amount: pkg.price, method: body.payment_method || 'نقدي', note: `تفعيل ${pkg.name}`, recorded_by: u.full_name, payment_date: todayStr() });
        }
        addLog(st, u.full_name, u.role, `قبول وتسكين ${r.name}`);
        save(st);
        return { ok: true, swimmer_id: swId };
      }

      const regRj = pathname.match(/^\/api\/admin\/registrations\/(\d+)\/reject$/);
      if (method === 'POST' && regRj) {
        const u = needAuth(st, token, 'requests');
        const r = st.registrations.find(x => x.id === Number(regRj[1]));
        if (r) r.status = 'rejected';
        addLog(st, u.full_name, u.role, `أرشفة طلب ${r?.name || ''}`);
        save(st);
        return { ok: true };
      }

      if (method === 'GET' && pathname === '/api/admin/renewals') {
        needAuth(st, token, 'renewals');
        return {
          renewals: st.renewals.map(r => {
            const sw = st.swimmers.find(s => s.id === r.swimmer_id);
            const p = st.packages.find(x => x.id === r.package_id);
            return { ...r, swimmer_name: sw?.full_name || '', swimmer_phone: sw?.phone || '', level: sw?.level || '', package_name: p?.name || '', package_price: p?.price || 0, package_sessions: p?.sessions || 0 };
          })
        };
      }

      const renAp = pathname.match(/^\/api\/admin\/renewals\/(\d+)\/approve$/);
      if (method === 'POST' && renAp) {
        const u = needAuth(st, token, 'renewals');
        const rr = st.renewals.find(x => x.id === Number(renAp[1]));
        if (!rr) fail('غير موجود', 404);
        const sw = st.swimmers.find(s => s.id === rr.swimmer_id);
        const pkg = st.packages.find(p => p.id === rr.package_id);
        if (sw && pkg) { sw.sessions_total += pkg.sessions; sw.status = 'active'; sw.package_id = pkg.id; }
        rr.status = 'approved';
        if (pkg && sw) st.payments.unshift({ id: nid(st), swimmer_id: sw.id, swimmer_name: sw.full_name, amount: pkg.price, method: body.payment_method || 'نقدي', note: `تجديد ${pkg.name}`, recorded_by: u.full_name, payment_date: todayStr() });
        addLog(st, u.full_name, u.role, `اعتماد تجديد ${sw?.full_name || ''}`);
        save(st);
        return { ok: true };
      }

      const renRj = pathname.match(/^\/api\/admin\/renewals\/(\d+)\/reject$/);
      if (method === 'POST' && renRj) {
        needAuth(st, token, 'renewals');
        const rr = st.renewals.find(x => x.id === Number(renRj[1]));
        if (rr) rr.status = 'rejected';
        save(st); return { ok: true };
      }

      if (method === 'GET' && pathname === '/api/admin/swimmers') {
        const u = needAuth(st, token, 'swimmers');
        const list = u.role === 'coach' ? st.swimmers.filter(s => s.coach_id === u.id) : st.swimmers;
        return {
          swimmers: list.map(s => hydrateSwimmer(st, s)),
          coaches: st.users.filter(c => c.role === 'coach').map(pubUser),
          locations: st.locations, packages: st.packages
        };
      }

      if (method === 'POST' && pathname === '/api/admin/swimmers') {
        const u = needAuth(st, token, 'swimmers');
        const swId = nid(st);
        const pkg = st.packages.find(p => p.id === Number(body.package_id));
        let userId = null;
        if (body.create_portal_account) {
          userId = nid(st);
          st.users.push({
            id: userId, username: String(body.portal_username || `sw${swId}`).toLowerCase(),
            email: '', password: body.portal_password || 'swim1234', full_name: body.full_name,
            role: 'swimmer', permissions: ['portal'], personal_theme: 'azure',
            personal_title: `سباح — ${body.level}`, personal_greeting: `أهلاً يا ${body.full_name}!`,
            coach_level: '', hourly_rate: 0, hours_worked: 0, phone: body.phone, active: true
          });
        }
        const sw = {
          id: swId, user_id: userId, full_name: body.full_name, age: body.age ? Number(body.age) : null,
          phone: body.phone, level: body.level || 'مبتدئ 1', location_id: Number(body.location_id) || 1,
          package_id: Number(body.package_id) || 1, coach_id: body.coach_id ? Number(body.coach_id) : null,
          sessions_total: pkg?.sessions || 8, sessions_used: 0, preferred_time: '', personal_goal: '', status: 'active'
        };
        st.swimmers.unshift(sw);
        addLog(st, u.full_name, u.role, `إضافة سباح: ${sw.full_name}`);
        save(st);
        return { swimmer: hydrateSwimmer(st, sw) };
      }

      const swPt = pathname.match(/^\/api\/admin\/swimmers\/(\d+)\/portal-account$/);
      if (method === 'POST' && swPt) {
        const u = needAuth(st, token, 'swimmers');
        const sw = st.swimmers.find(s => s.id === Number(swPt[1]));
        if (!sw) fail('السباح غير موجود', 404);
        const un = String(body.username || `sw${sw.id}`).toLowerCase();
        if (st.users.some(x => x.username.toLowerCase() === un)) fail('اسم المستخدم مستخدم بالفعل', 409);
        const userId = nid(st);
        st.users.push({
          id: userId, username: un, email: '', password: body.password || 'swim1234', full_name: sw.full_name,
          role: 'swimmer', permissions: ['portal'], personal_theme: 'azure',
          personal_title: `سباح — ${sw.level}`, personal_greeting: `أهلاً يا ${sw.full_name}!`,
          coach_level: '', hourly_rate: 0, hours_worked: 0, phone: sw.phone, active: true
        });
        sw.user_id = userId;
        addLog(st, u.full_name, u.role, `إنشاء حساب بوابة للسباح ${sw.full_name}`);
        save(st);
        return { ok: true, username: un };
      }

      const swM = pathname.match(/^\/api\/admin\/swimmers\/(\d+)$/);
      if (swM && method === 'PATCH') {
        const u = needAuth(st, token, 'swimmers');
        const sw = st.swimmers.find(s => s.id === Number(swM[1]));
        if (!sw) fail('غير موجود', 404);
        Object.assign(sw, {
          full_name: body.full_name ?? sw.full_name, level: body.level ?? sw.level,
          coach_id: body.coach_id !== undefined ? (body.coach_id ? Number(body.coach_id) : null) : sw.coach_id,
          sessions_total: body.sessions_total ? Number(body.sessions_total) : sw.sessions_total,
          status: body.status ?? sw.status
        });
        addLog(st, u.full_name, u.role, `تعديل السباح ${sw.full_name}`);
        save(st);
        return { swimmer: hydrateSwimmer(st, sw) };
      }
      if (swM && method === 'DELETE') {
        const u = needAuth(st, token, 'swimmers');
        st.swimmers = st.swimmers.filter(s => s.id !== Number(swM[1]));
        addLog(st, u.full_name, u.role, `حذف سباح #${swM[1]}`);
        save(st); return { ok: true };
      }

      if (method === 'GET' && pathname === '/api/admin/coaches') {
        needAuth(st, token, 'coaches');
        return {
          coaches: st.users.filter(c => c.role === 'coach').map(c => {
            const my = st.swimmers.filter(s => s.coach_id === c.id);
            return { ...pubUser(c), swimmers: my, swimmer_count: my.length, active_count: my.filter(s => s.status === 'active').length, due_amount: c.hourly_rate * c.hours_worked };
          })
        };
      }
      const coH = pathname.match(/^\/api\/admin\/coaches\/(\d+)\/hours$/);
      if (coH && method === 'POST') {
        const u = needAuth(st, token, 'coaches');
        const c = st.users.find(x => x.id === Number(coH[1]));
        if (!c) fail('غير موجود', 404);
        c.hours_worked = Math.max(0, Number(c.hours_worked || 0) + Number(body.delta || 1));
        addLog(st, u.full_name, u.role, `إضافة ساعة لـ ${c.full_name}`);
        save(st); return { ok: true, hours_worked: c.hours_worked };
      }
      const coM = pathname.match(/^\/api\/admin\/coaches\/(\d+)$/);
      if (coM && method === 'PATCH') {
        needAuth(st, token, 'coaches');
        const c = st.users.find(x => x.id === Number(coM[1]));
        if (!c) fail('غير موجود', 404);
        c.coach_level = body.coach_level ?? c.coach_level;
        c.hourly_rate = Number(body.hourly_rate ?? c.hourly_rate);
        c.hours_worked = Number(body.hours_worked ?? c.hours_worked);
        save(st); return { ok: true };
      }

      if (method === 'GET' && pathname === '/api/admin/attendance') {
        const u = needAuth(st, token, 'attendance');
        const dt = params.get('date') || todayStr();
        const list = u.role === 'coach' ? st.swimmers.filter(s => s.coach_id === u.id) : st.swimmers;
        return {
          date: dt,
          swimmers: list.map(s => {
            const a = st.attendance.find(x => x.swimmer_id === s.id && x.session_date === dt);
            return { ...hydrateSwimmer(st, s), present: Boolean(a?.present), attendance_note: a?.note || '' };
          })
        };
      }
      if (method === 'POST' && pathname === '/api/admin/attendance') {
        const u = needAuth(st, token, 'attendance');
        const dt = body.date || todayStr();
        let count = 0;
        for (const r of (body.records || [])) {
          const sid = Number(r.swimmer_id);
          st.attendance = st.attendance.filter(a => !(a.swimmer_id === sid && a.session_date === dt));
          if (r.present) {
            count++;
            st.attendance.push({ id: nid(st), swimmer_id: sid, coach_id: u.id, session_date: dt, present: 1, note: r.note || '' });
          }
          const sw = st.swimmers.find(s => s.id === sid);
          if (sw) sw.sessions_used = st.attendance.filter(a => a.swimmer_id === sid && a.present).length;
        }
        addLog(st, u.full_name, u.role, `حفظ حضور ${dt} (${count} حاضر)`);
        save(st); return { ok: true, present_count: count };
      }

      if (method === 'GET' && pathname === '/api/admin/evaluations') {
        const u = needAuth(st, token, 'evaluations');
        const sws = u.role === 'coach' ? st.swimmers.filter(s => s.coach_id === u.id) : st.swimmers;
        const evals = st.evaluations
          .filter(e => u.role !== 'coach' || e.coach_id === u.id || sws.some(s => s.id === e.swimmer_id))
          .map(e => ({
            ...e,
            swimmer_name: st.swimmers.find(s => s.id === e.swimmer_id)?.full_name || '',
            coach_name: st.users.find(c => c.id === e.coach_id)?.full_name || ''
          })).reverse();
        return { swimmers: sws, evaluations: evals };
      }
      if (method === 'POST' && pathname === '/api/admin/evaluations') {
        const u = needAuth(st, token, 'evaluations');
        const sw = st.swimmers.find(s => s.id === Number(body.swimmer_id));
        if (!sw || !body.note) fail('السباح والملاحظة مطلوبان');
        st.evaluations.push({ id: nid(st), swimmer_id: sw.id, coach_id: u.id, rating: Number(body.rating || 5), stroke_focus: body.stroke_focus || 'سباحة حرة', note: body.note, created_at: todayStr() });
        addLog(st, u.full_name, u.role, `تقييم للسباح ${sw.full_name}`);
        save(st); return { ok: true };
      }

      if (method === 'GET' && pathname === '/api/admin/finance') {
        needAuth(st, token, 'finance');
        const rev = st.payments.reduce((a, b) => a + Number(b.amount || 0), 0);
        const paid = st.payouts.reduce((a, b) => a + Number(b.amount || 0), 0);
        const coaches = st.users.filter(c => c.role === 'coach').map(c => ({ id: c.id, full_name: c.full_name, hourly_rate: c.hourly_rate, hours_worked: c.hours_worked, due_amount: c.hourly_rate * c.hours_worked }));
        return {
          summary: { total_revenue: rev, total_paid_coaches: paid, total_coaches_due: coaches.reduce((a, b) => a + b.due_amount, 0), net_balance: rev - paid },
          payments: st.payments, payouts: st.payouts, coaches, swimmers: st.swimmers
        };
      }
      if (method === 'POST' && pathname === '/api/admin/payments') {
        const u = needAuth(st, token, 'finance');
        const sw = st.swimmers.find(s => s.id === Number(body.swimmer_id));
        st.payments.unshift({ id: nid(st), swimmer_id: sw?.id || null, swimmer_name: sw?.full_name || 'إيراد عام', amount: Number(body.amount), method: body.method || 'نقدي', note: body.note || '', recorded_by: u.full_name, payment_date: todayStr() });
        addLog(st, u.full_name, u.role, `تسجيل إيراد ${body.amount} ج`);
        save(st); return { ok: true };
      }
      const pDel = pathname.match(/^\/api\/admin\/payments\/(\d+)$/);
      if (method === 'DELETE' && pDel) {
        needAuth(st, token, 'finance');
        st.payments = st.payments.filter(p => p.id !== Number(pDel[1]));
        save(st); return { ok: true };
      }
      if (method === 'POST' && pathname === '/api/admin/payouts') {
        const u = needAuth(st, token, 'finance');
        const c = st.users.find(x => x.id === Number(body.coach_id));
        if (!c) fail('المدرب غير موجود', 404);
        st.payouts.unshift({ id: nid(st), coach_id: c.id, coach_name: c.full_name, amount: Number(body.amount), hours_paid: c.hours_worked, note: body.note || 'صرف مستحقات', recorded_by: u.full_name, payout_date: todayStr() });
        if (body.reset_hours) c.hours_worked = 0;
        addLog(st, u.full_name, u.role, `صرف مستحقات ${c.full_name} (${body.amount} ج)`);
        save(st); return { ok: true };
      }

      if (method === 'GET' && pathname === '/api/admin/catalog') {
        needAuth(st, token, 'catalog');
        return { locations: st.locations, packages: st.packages, schedules: st.schedules.map(sc => ({ ...sc, location_name: st.locations.find(l => l.id === sc.location_id)?.name || '' })) };
      }
      if (method === 'POST' && pathname === '/api/admin/locations') {
        needAuth(st, token, 'catalog');
        st.locations.push({ id: nid(st), name: body.name, address: body.address || '', pool_type: 'حمام سباحة مجهز', active: 1 });
        save(st); return { ok: true };
      }
      if (method === 'POST' && pathname === '/api/admin/schedules') {
        needAuth(st, token, 'catalog');
        st.schedules.push({ id: nid(st), location_id: Number(body.location_id), days: body.days, time_text: body.time_text, level_group: 'كل المستويات', coach_name: '' });
        save(st); return { ok: true };
      }
      const sDel = pathname.match(/^\/api\/admin\/schedules\/(\d+)$/);
      if (method === 'DELETE' && sDel) {
        needAuth(st, token, 'catalog');
        st.schedules = st.schedules.filter(s => s.id !== Number(sDel[1]));
        save(st); return { ok: true };
      }

      if (method === 'GET' && pathname === '/api/admin/staff') {
        needAuth(st, token, 'staff');
        return { staff: st.users.map(pubUser), all_pages: ALL_PAGES };
      }
      if (method === 'POST' && pathname === '/api/admin/staff') {
        const u = needAuth(st, token, 'staff');
        if (u.role !== 'owner') fail('متاح للمدير العام فقط', 403);
        const un = String(body.username || '').toLowerCase();
        if (st.users.some(x => x.username.toLowerCase() === un)) fail('اسم المستخدم مسجل بالفعل', 409);
        const role = body.role || 'coach';
        st.users.push({
          id: nid(st), username: un, email: '', password: body.password, full_name: body.full_name,
          role, permissions: [...(ROLE_DEFAULT_PERMS[role] || [])], personal_theme: body.personal_theme || 'ocean',
          personal_title: body.personal_title || ROLE_LABELS[role], personal_greeting: body.personal_greeting || `أهلاً ${body.full_name}`,
          coach_level: body.coach_level || '', hourly_rate: Number(body.hourly_rate || 0), hours_worked: 0, phone: '', active: true
        });
        addLog(st, u.full_name, u.role, `إنشاء حساب ${body.full_name}`);
        save(st); return { ok: true };
      }
      const stM = pathname.match(/^\/api\/admin\/staff\/(\d+)$/);
      if (stM && method === 'PATCH') {
        const u = needAuth(st, token, 'staff');
        if (u.role !== 'owner') fail('متاح للمدير العام فقط', 403);
        const t = st.users.find(x => x.id === Number(stM[1]));
        if (!t) fail('غير موجود', 404);
        t.full_name = body.full_name ?? t.full_name;
        t.personal_theme = body.personal_theme ?? t.personal_theme;
        t.personal_greeting = body.personal_greeting ?? t.personal_greeting;
        if (body.password) t.password = body.password;
        if (Array.isArray(body.permissions)) t.permissions = body.permissions;
        save(st); return { ok: true };
      }
      if (stM && method === 'DELETE') {
        const u = needAuth(st, token, 'staff');
        if (u.role !== 'owner') fail('متاح للمدير العام فقط', 403);
        st.users = st.users.filter(x => x.id !== Number(stM[1]) || x.username === 'owner');
        save(st); return { ok: true };
      }

      if (method === 'GET' && pathname === '/api/admin/logs') {
        needAuth(st, token, 'logs');
        return { logs: st.logs };
      }

      if (method === 'GET' && pathname === '/api/admin/settings') {
        needAuth(st, token, 'settings');
        return { settings: { ...st.settings, telegram_configured: Boolean(st.settings.telegram_bot_token) } };
      }
      if (method === 'PATCH' && pathname === '/api/admin/settings') {
        const u = needAuth(st, token, 'settings');
        if (u.role !== 'owner') fail('متاح للمدير العام فقط', 403);
        Object.assign(st.settings, body);
        save(st); return { ok: true };
      }

      fail('المسار غير موجود', 404);
    }
  };
})();
