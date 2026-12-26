(function () {
  const api = Aqua.createApiClient('am_admin_token');

  const PAGE_META = {
    dashboard:   { label: 'لوحة التحكم', icon: '▦' },
    requests:    { label: 'طلبات الاشتراك', icon: '✉' },
    renewals:    { label: 'طلبات التجديد', icon: '↻' },
    swimmers:    { label: 'السباحون', icon: '≈' },
    coaches:     { label: 'المدربون والساعات', icon: '◉' },
    attendance:  { label: 'تسجيل الحضور', icon: '✓' },
    evaluations: { label: 'تقييمات السباحين', icon: '★' },
    finance:     { label: 'المالية والخزينة', icon: '◇' },
    catalog:     { label: 'الفروع والمواعيد', icon: '⌘' },
    staff:       { label: 'الفريق والصلاحيات', icon: '⚙' },
    logs:        { label: 'سجل النشاط', icon: '◷' },
    settings:    { label: 'الإعدادات والتليجرام', icon: '✦' }
  };

  let currentUser = null;
  let activePage = 'dashboard';
  let badges = { pending_registrations: 0, pending_renewals: 0 };

  document.getElementById('brandLogo').innerHTML = AquaGraphics.logoMark(26);
  const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  document.getElementById('publicSiteLink').href = isLocal
    ? `${location.protocol}//${location.hostname}:4100`
    : '../site-public/';

  const loginView = document.getElementById('loginView');
  const appView = document.getElementById('appView');
  const logoutBtn = document.getElementById('logoutBtn');
  const userChip = document.getElementById('userChip');
  const content = document.getElementById('content');

  // Modal helpers
  const modalBackdrop = document.getElementById('modalBackdrop');
  const closeModal = () => modalBackdrop.classList.add('hidden');
  document.getElementById('modalClose').onclick = closeModal;
  document.getElementById('modalCancel').onclick = closeModal;
  modalBackdrop.addEventListener('click', e => { if (e.target === modalBackdrop) closeModal(); });

  function openModal(title, html, onSave) {
    document.getElementById('modalTitle').textContent = title;
    document.getElementById('modalBody').innerHTML = html;
    document.getElementById('modalSave').onclick = onSave;
    modalBackdrop.classList.remove('hidden');
  }

  function buildThemeSwatches() {
    const el = document.getElementById('adminThemeSwatches');
    el.innerHTML = Aqua.THEMES.map(t =>
      `<button type="button" class="swatch ${t.id === currentUser.personal_theme ? 'active' : ''}" data-set-theme="${t.id}" title="${t.label}"></button>`
    ).join('');
    el.onclick = async e => {
      const btn = e.target.closest('.swatch');
      if (!btn) return;
      const theme = btn.dataset.setTheme;
      Aqua.applyTheme(theme);
      el.querySelectorAll('.swatch').forEach(x => x.classList.toggle('active', x === btn));
      try {
        const resp = await api.patch('/api/auth/me/preferences', { personal_theme: theme });
        currentUser = resp.user;
        Aqua.toast('تم حفظ درجة الأزرق الخاصة بك');
      } catch (err) { Aqua.toast(err.message, 'err'); }
    };
  }

  function buildSideNav() {
    const nav = document.getElementById('sideNav');
    const perms = currentUser.role === 'owner'
      ? Object.keys(PAGE_META)
      : currentUser.permissions.filter(p => PAGE_META[p]);

    nav.innerHTML = perms.map(p => {
      const meta = PAGE_META[p];
      let b = 0;
      if (p === 'requests') b = badges.pending_registrations || 0;
      if (p === 'renewals') b = badges.pending_renewals || 0;
      return `
        <button type="button" data-page="${p}" class="${p === activePage ? 'active' : ''}">
          <span>${meta.icon}&nbsp;&nbsp;${meta.label}</span>
          ${b > 0 ? `<span class="nav-badge">${b}</span>` : ''}
        </button>`;
    }).join('');

    nav.querySelectorAll('button').forEach(btn => {
      btn.onclick = () => showPage(btn.dataset.page);
    });
  }

  function setHero(page) {
    document.getElementById('pageTitle').textContent = PAGE_META[page]?.label || 'لوحة التحكم';
    document.getElementById('heroRoleTag').textContent = currentUser.personal_title || currentUser.role_label;
    document.getElementById('heroGreeting').textContent = currentUser.personal_greeting || `أهلاً ${currentUser.full_name}`;
    document.getElementById('heroMeta').innerHTML = currentUser.role === 'coach'
      ? `<span class="tag">${Aqua.esc(currentUser.coach_level || 'مدرب')}</span><span class="tag ok">${currentUser.hourly_rate} ج / ساعة</span>`
      : `<span class="tag ok">${Aqua.esc(currentUser.role_label)}</span>`;
  }

  async function bootSession() {
    try {
      const { user } = await api.get('/api/auth/me');
      if (user.role === 'swimmer') {
        api.setToken('');
        Aqua.toast('هذا الحساب خاص بالسباح — ادخل من بوابة السباح في الموقع الأول', 'err');
        return;
      }
      currentUser = user;
      Aqua.applyTheme(user.personal_theme || 'sapphire');
      loginView.classList.add('hidden');
      appView.classList.remove('hidden');
      logoutBtn.classList.remove('hidden');
      userChip.classList.remove('hidden');
      document.getElementById('userChipName').textContent = user.full_name;
      document.getElementById('spAvatar').textContent = (user.full_name || 'م').replace('كابتن', '').trim().charAt(0) || 'م';
      document.getElementById('spName').textContent = user.full_name;
      document.getElementById('spRole').textContent = user.personal_title || user.role_label;

      buildThemeSwatches();
      const firstPerm = user.role === 'owner' ? 'dashboard' : (user.permissions[0] || 'dashboard');
      await showPage(firstPerm);
    } catch {
      api.setToken('');
      loginView.classList.remove('hidden');
      appView.classList.add('hidden');
      logoutBtn.classList.add('hidden');
      userChip.classList.add('hidden');
    }
  }

  async function showPage(page) {
    activePage = page;
    setHero(page);
    buildSideNav();
    content.innerHTML = `<div class="glass-card panel muted" style="text-align:center;padding:38px">جاري تحميل البيانات…</div>`;

    try {
      if (page === 'dashboard') await renderDashboard();
      if (page === 'requests') await renderRequests();
      if (page === 'renewals') await renderRenewals();
      if (page === 'swimmers') await renderSwimmers();
      if (page === 'coaches') await renderCoaches();
      if (page === 'attendance') await renderAttendance();
      if (page === 'evaluations') await renderEvaluations();
      if (page === 'finance') await renderFinance();
      if (page === 'catalog') await renderCatalog();
      if (page === 'staff') await renderStaff();
      if (page === 'logs') await renderLogs();
      if (page === 'settings') await renderSettings();
    } catch (err) {
      content.innerHTML = `<div class="glass-card panel" style="color:#fda4af">${Aqua.esc(err.message)}</div>`;
    }
  }

  // ============ 1. PERSONALIZED DASHBOARD ============
  async function renderDashboard() {
    const d = await api.get('/api/admin/dashboard');
    badges = d.badges;
    buildSideNav();
    const s = d.summary;
    const isCoach = currentUser.role === 'coach';
    const isMoney = s.total_revenue !== null;

    const kpiCards = isCoach ? `
      <div class="glass-card stat-card"><div class="stat-lbl">سباحيني المسكنين</div><div class="stat-val text-grad">${s.active_swimmers}</div><div class="stat-sub">من أصل ${s.total_swimmers} سباح معك</div></div>
      <div class="glass-card stat-card"><div class="stat-lbl">حضور فريقي اليوم</div><div class="stat-val">${s.today_present}</div><div class="stat-sub">${d.today}</div></div>
      <div class="glass-card stat-card"><div class="stat-lbl">ساعاتي المسجلة</div><div class="stat-val">${s.my_hours} س</div><div class="stat-sub">سعر الساعة: ${s.my_rate} ج</div></div>
      <div class="glass-card stat-card"><div class="stat-lbl">إجمالي مستحقاتي</div><div class="stat-val" style="color:#6ee7b7">${Aqua.formatMoney(s.my_due)}</div><div class="stat-sub">محدث لحظيًا من الخزينة</div></div>
    ` : `
      <div class="glass-card stat-card"><div class="stat-lbl">إجمالي السباحين</div><div class="stat-val text-grad">${s.total_swimmers}</div><div class="stat-sub">${s.active_swimmers} سباح نشط الآن</div></div>
      <div class="glass-card stat-card"><div class="stat-lbl">طلبات بانتظار المراجعة</div><div class="stat-val">${s.pending_registrations + s.pending_renewals}</div><div class="stat-sub">${s.pending_registrations} جديد • ${s.pending_renewals} تجديد</div></div>
      <div class="glass-card stat-card"><div class="stat-lbl">حضور اليوم</div><div class="stat-val">${s.today_present}</div><div class="stat-sub">${d.today}</div></div>
      ${isMoney
        ? `<div class="glass-card stat-card"><div class="stat-lbl">صافي الخزينة</div><div class="stat-val" style="color:#6ee7b7">${Aqua.formatMoney(s.net_balance)}</div><div class="stat-sub">إيرادات: ${Aqua.formatMoney(s.total_revenue)}</div></div>`
        : `<div class="glass-card stat-card"><div class="stat-lbl">عدد المدربين</div><div class="stat-val">${d.coaches.length}</div><div class="stat-sub">مدربون نشطون</div></div>`}
    `;

    const maxBranch = Math.max(1, ...d.branch_stats.map(b => b.swimmers_count));

    content.innerHTML = `
      <div class="grid4" style="margin-bottom:18px">${kpiCards}</div>

      <div class="grid2" style="margin-bottom:18px">
        <div class="glass-card panel" style="margin:0">
          <h2>${isCoach ? 'حضور فريقي آخر 7 أيام' : 'نشاط الحضور آخر 7 أيام'}</h2>
          ${AquaGraphics.areaChart(d.attendance_trend, 165)}
        </div>

        <div class="glass-card panel" style="margin:0">
          ${isMoney ? `
            <h2>توزيع طرق الدفع</h2>
            ${d.payment_methods.length
              ? d.payment_methods.map(pm => AquaGraphics.barRow(pm.method, pm.total, Math.max(1, s.total_revenue), undefined, ' ج')).join('')
              : `<p class="muted small">لا توجد دفعات بعد.</p>`}
            <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line)" class="row between small">
              <span class="muted">مستحقات المدربين الحالية:</span>
              <b style="color:#fde68a">${Aqua.formatMoney(s.total_coaches_due)}</b>
            </div>
          ` : `
            <h2>توزيع السباحين على الفروع</h2>
            ${d.branch_stats.map(b => AquaGraphics.barRow(b.name, b.swimmers_count, maxBranch, undefined, ' سباح')).join('')}
          `}
        </div>
      </div>

      ${isCoach ? `
        <div class="glass-card panel">
          <div class="row between" style="margin-bottom:10px">
            <h2 style="margin:0">السباحون المسكنون معي (${d.my_swimmers.length})</h2>
            <div class="row">
              <button class="btn sm" onclick="window.__go('attendance')">✓ تسجيل حضور اليوم</button>
              <button class="btn outline sm" onclick="window.__go('evaluations')">★ إضافة تقييم</button>
            </div>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>الاسم</th><th>المستوى</th><th>الفرع</th><th>التقدم</th><th>الحالة</th></tr></thead>
              <tbody>
                ${d.my_swimmers.length ? d.my_swimmers.map(sw => `
                  <tr>
                    <td><b>${Aqua.esc(sw.full_name)}</b></td>
                    <td><span class="tag">${Aqua.esc(sw.level)}</span></td>
                    <td>${Aqua.esc(sw.location_name || '—')}</td>
                    <td>${sw.sessions_used} / ${sw.sessions_total} حصة</td>
                    <td><span class="tag ${sw.status === 'active' ? 'ok' : 'warn'}">${sw.status === 'active' ? 'نشط' : (sw.status === 'completed' ? 'مكتمل' : 'موقوف')}</span></td>
                  </tr>`).join('') : `<tr><td colspan="5" class="muted" style="text-align:center">لا يوجد سباحون مسكنون معك بعد.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      ` : `
        <div class="glass-card panel">
          <h2>ملخص فريق المدربين</h2>
          <div class="coach-grid">
            ${d.coaches.map(co => `
              <div class="coach-box">
                <div class="row between">
                  <b>${Aqua.esc(co.full_name)}</b>
                  <span class="tag">${Aqua.esc(co.coach_level || 'عام')}</span>
                </div>
                <div class="coach-metrics">
                  <div><b>${co.swimmer_count}</b><span>سباح نشط</span></div>
                  <div><b>${co.hours_worked} س</b><span>ساعات مسجلة</span></div>
                  <div><b style="color:#fde68a">${co.due_amount.toLocaleString('ar-EG')} ج</b><span>المستحق</span></div>
                </div>
              </div>`).join('')}
          </div>
        </div>
      `}

      ${d.recent_logs.length ? `
        <div class="glass-card panel">
          <h2>آخر الأنشطة في المنصة</h2>
          ${d.recent_logs.map(l => `
            <div class="log-row">
              <span><b>${Aqua.esc(l.actor_name)}</b> — ${Aqua.esc(l.action)}</span>
              <span class="muted small">${Aqua.esc((l.created_at || '').slice(0, 16))}</span>
            </div>`).join('')}
        </div>` : ''}
    `;
  }

  // ============ 2. REGISTRATIONS ============
  async function renderRequests() {
    const [{ registrations }, { coaches }] = await Promise.all([
      api.get('/api/admin/registrations'),
      api.get('/api/admin/swimmers')
    ]);
    const pending = registrations.filter(r => r.status === 'pending').length;
    badges.pending_registrations = pending;
    buildSideNav();

    content.innerHTML = `
      <div class="glass-card panel">
        <h2>طلبات الاشتراك الواردة من الموقع العام (${pending} قيد المراجعة)</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>السباح</th><th>الموبايل</th><th>المستوى والفرع</th><th>الباقة</th><th>الحالة</th><th>إجراء</th></tr></thead>
            <tbody>
              ${registrations.length ? registrations.map(r => `
                <tr>
                  <td><b>${Aqua.esc(r.name)}</b><div class="muted small">${r.age ? r.age + ' سنة' : ''} ${Aqua.esc(r.notes || '')}</div></td>
                  <td>${Aqua.esc(r.phone)}</td>
                  <td><span class="tag">${Aqua.esc(r.level)}</span><div class="muted small">${Aqua.esc(r.location_name)}</div></td>
                  <td><b>${Aqua.esc(r.package_name)}</b><div class="muted small">${r.package_price} ج</div></td>
                  <td><span class="tag ${r.status === 'approved' ? 'ok' : (r.status === 'rejected' ? 'danger' : 'warn')}">${r.status === 'approved' ? 'مقبول' : (r.status === 'rejected' ? 'مرفوض' : 'جديد')}</span></td>
                  <td>
                    ${r.status === 'pending' ? `
                      <div class="row">
                        <button class="btn success sm" data-approve="${r.id}">✓ قبول وتسكين</button>
                        <button class="btn danger sm" data-reject="${r.id}">رفض</button>
                      </div>` : `<span class="muted small">—</span>`}
                  </td>
                </tr>`).join('') : `<tr><td colspan="6" class="muted" style="text-align:center">لا توجد طلبات.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;

    content.querySelectorAll('[data-approve]').forEach(btn => {
      btn.onclick = () => {
        const id = Number(btn.dataset.approve);
        const reg = registrations.find(x => x.id === id);
        openModal(`قبول وتسكين: ${reg.name}`, `
          <div style="margin-bottom:12px">
            <label>تعيين المدرب المسؤول</label>
            <select id="apCoach">
              ${coaches.map(c => `<option value="${c.id}">${Aqua.esc(c.full_name)} (${Aqua.esc(c.coach_level || '')})</option>`).join('')}
            </select>
          </div>
          <div style="margin-bottom:12px">
            <label>طريقة سداد الاشتراك (${reg.package_price} ج)</label>
            <select id="apMethod">
              <option value="نقدي">نقدي</option>
              <option value="تحويل بنكي / InstaPay">تحويل بنكي / InstaPay</option>
              <option value="محفظة إلكترونية">محفظة إلكترونية</option>
            </select>
          </div>
          <label class="perm-row" style="margin-bottom:10px">
            <span>إنشاء حساب بوابة شخصية للسباح تلقائيًا</span>
            <input type="checkbox" id="apPortal" checked>
          </label>
          <div class="grid2" id="apPortalFields">
            <div><label>اسم الدخول للسباح</label><input id="apUser" value="sw${id}"></div>
            <div><label>كلمة المرور المبدئية</label><input id="apPass" value="swim1234"></div>
          </div>
        `, async () => {
          try {
            await api.post(`/api/admin/registrations/${id}/approve`, {
              coach_id: Number(document.getElementById('apCoach').value),
              payment_method: document.getElementById('apMethod').value,
              record_payment: true,
              create_portal_account: document.getElementById('apPortal').checked,
              portal_username: document.getElementById('apUser').value,
              portal_password: document.getElementById('apPass').value
            });
            closeModal();
            Aqua.toast('تم قبول السباح وتسكينه بنجاح');
            renderRequests();
          } catch (err) { Aqua.toast(err.message, 'err'); }
        });
      };
    });

    content.querySelectorAll('[data-reject]').forEach(btn => {
      btn.onclick = async () => {
        try {
          await api.post(`/api/admin/registrations/${btn.dataset.reject}/reject`);
          Aqua.toast('تم أرشفة الطلب');
          renderRequests();
        } catch (err) { Aqua.toast(err.message, 'err'); }
      };
    });
  }

  // ============ 3. RENEWALS ============
  async function renderRenewals() {
    const { renewals } = await api.get('/api/admin/renewals');
    badges.pending_renewals = renewals.filter(r => r.status === 'pending').length;
    buildSideNav();

    content.innerHTML = `
      <div class="glass-card panel">
        <h2>طلبات التجديد من بوابة السباحين (${badges.pending_renewals} قيد المراجعة)</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>السباح</th><th>الباقة المطلوبة</th><th>السعر</th><th>ملاحظة</th><th>الحالة</th><th>إجراء</th></tr></thead>
            <tbody>
              ${renewals.length ? renewals.map(r => `
                <tr>
                  <td><b>${Aqua.esc(r.swimmer_name)}</b><div class="muted small">${Aqua.esc(r.swimmer_phone)}</div></td>
                  <td>${Aqua.esc(r.package_name)} (${r.package_sessions} حصة)</td>
                  <td><b>${Aqua.formatMoney(r.package_price)}</b></td>
                  <td>${Aqua.esc(r.note || '—')}</td>
                  <td><span class="tag ${r.status === 'approved' ? 'ok' : (r.status === 'rejected' ? 'danger' : 'warn')}">${r.status === 'approved' ? 'معتمد' : (r.status === 'rejected' ? 'مرفوض' : 'قيد المراجعة')}</span></td>
                  <td>
                    ${r.status === 'pending' ? `
                      <div class="row">
                        <button class="btn success sm" data-ren-ok="${r.id}">✓ اعتماد وتمديد</button>
                        <button class="btn danger sm" data-ren-no="${r.id}">رفض</button>
                      </div>` : '—'}
                  </td>
                </tr>`).join('') : `<tr><td colspan="6" class="muted" style="text-align:center">لا توجد طلبات تجديد.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
    content.querySelectorAll('[data-ren-ok]').forEach(btn => {
      btn.onclick = async () => {
        try {
          await api.post(`/api/admin/renewals/${btn.dataset.renOk}/approve`, { payment_method: 'تحويل بنكي / InstaPay' });
          Aqua.toast('تم تمديد الباقة وتسجيل الدفعة');
          renderRenewals();
        } catch (err) { Aqua.toast(err.message, 'err'); }
      };
    });
    content.querySelectorAll('[data-ren-no]').forEach(btn => {
      btn.onclick = async () => {
        try {
          await api.post(`/api/admin/renewals/${btn.dataset.renNo}/reject`);
          Aqua.toast('تم رفض الطلب');
          renderRenewals();
        } catch (err) { Aqua.toast(err.message, 'err'); }
      };
    });
  }

  // ============ 4. SWIMMERS ============
  async function renderSwimmers() {
    const data = await api.get('/api/admin/swimmers');
    const canEdit = currentUser.role === 'owner' || currentUser.role === 'admin';

    content.innerHTML = `
      ${canEdit ? `
        <div class="glass-card panel">
          <h2>إضافة سباح جديد وتخصيص حساب بوابة له</h2>
          <form id="addSwForm" class="grid3">
            <input name="full_name" placeholder="اسم السباح *" required>
            <input name="phone" placeholder="رقم الموبايل *" required>
            <input name="age" type="number" placeholder="السن">
            <select name="level">${Aqua.LEVELS.map(l => `<option value="${l}">${l}</option>`).join('')}</select>
            <select name="location_id">${data.locations.map(l => `<option value="${l.id}">${Aqua.esc(l.name)}</option>`).join('')}</select>
            <select name="package_id">${data.packages.map(p => `<option value="${p.id}">${Aqua.esc(p.name)} (${p.sessions} حصص)</option>`).join('')}</select>
            <select name="coach_id">
              <option value="">— اختر المدرب —</option>
              ${data.coaches.map(c => `<option value="${c.id}">${Aqua.esc(c.full_name)}</option>`).join('')}
            </select>
            <input name="portal_username" placeholder="اسم دخول البوابة (اختياري)">
            <button type="submit" class="btn">＋ إضافة السباح</button>
          </form>
        </div>` : ''}

      <div class="glass-card panel">
        <h2>${currentUser.role === 'coach' ? 'سباحيني المسكنين معي' : 'دليل السباحين'} (${data.swimmers.length})</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>السباح</th><th>المستوى</th><th>الفرع</th><th>المدرب</th><th>الحصص</th><th>بوابة السباح</th><th>الحالة</th>${canEdit ? '<th>تحكم</th>' : ''}</tr></thead>
            <tbody>
              ${data.swimmers.map(sw => `
                <tr>
                  <td><b>${Aqua.esc(sw.full_name)}</b><div class="muted small">${Aqua.esc(sw.phone)}</div></td>
                  <td><span class="tag">${Aqua.esc(sw.level)}</span></td>
                  <td>${Aqua.esc(sw.location_name || '—')}</td>
                  <td>${Aqua.esc(sw.coach_name || 'غير معين')}</td>
                  <td><b>${sw.sessions_used}</b> / ${sw.sessions_total}</td>
                  <td>${sw.portal_username ? `<span class="tag ok">${Aqua.esc(sw.portal_username)}</span>` : (canEdit ? `<button class="btn outline sm" data-mk-portal="${sw.id}">إنشاء حساب</button>` : '—')}</td>
                  <td><span class="tag ${sw.status === 'active' ? 'ok' : (sw.status === 'completed' ? 'warn' : 'danger')}">${sw.status === 'active' ? 'نشط' : (sw.status === 'completed' ? 'مكتمل' : 'موقوف')}</span></td>
                  ${canEdit ? `<td><div class="row"><button class="btn outline sm" data-ed-sw="${sw.id}">تعديل</button><button class="btn danger sm" data-del-sw="${sw.id}">حذف</button></div></td>` : ''}
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const addForm = document.getElementById('addSwForm');
    if (addForm) {
      addForm.onsubmit = async e => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(addForm).entries());
        if (fd.portal_username && fd.portal_username.trim()) {
          fd.create_portal_account = true;
          fd.portal_password = 'swim1234';
        }
        try {
          await api.post('/api/admin/swimmers', fd);
          Aqua.toast('تمت إضافة السباح بنجاح');
          renderSwimmers();
        } catch (err) { Aqua.toast(err.message, 'err'); }
      };
    }

    content.querySelectorAll('[data-mk-portal]').forEach(btn => {
      btn.onclick = () => {
        const sw = data.swimmers.find(x => x.id === Number(btn.dataset.mkPortal));
        openModal(`إنشاء حساب بوابة لـ ${sw.full_name}`, `
          <div style="margin-bottom:12px"><label>اسم المستخدم (إنجليزي)</label><input id="puUser" value="sw_${sw.id}"></div>
          <div><label>كلمة المرور</label><input id="puPass" value="swim1234"></div>
        `, async () => {
          try {
            await api.post(`/api/admin/swimmers/${sw.id}/portal-account`, {
              username: document.getElementById('puUser').value,
              password: document.getElementById('puPass').value
            });
            closeModal();
            Aqua.toast('تم إنشاء حساب السباح بنجاح');
            renderSwimmers();
          } catch (err) { Aqua.toast(err.message, 'err'); }
        });
      };
    });

    content.querySelectorAll('[data-ed-sw]').forEach(btn => {
      btn.onclick = () => {
        const sw = data.swimmers.find(x => x.id === Number(btn.dataset.edSw));
        openModal(`تعديل بيانات: ${sw.full_name}`, `
          <div style="margin-bottom:12px"><label>الاسم</label><input id="eSwName" value="${Aqua.esc(sw.full_name)}"></div>
          <div class="grid2" style="margin-bottom:12px">
            <div><label>المستوى</label><select id="eSwLv">${Aqua.LEVELS.map(l => `<option value="${l}" ${l === sw.level ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
            <div><label>المدرب</label><select id="eSwCo"><option value="">بدون</option>${data.coaches.map(c => `<option value="${c.id}" ${c.id === sw.coach_id ? 'selected' : ''}>${Aqua.esc(c.full_name)}</option>`).join('')}</select></div>
            <div><label>إجمالي الحصص</label><input id="eSwTot" type="number" value="${sw.sessions_total}"></div>
            <div><label>الحالة</label><select id="eSwSt"><option value="active" ${sw.status === 'active' ? 'selected' : ''}>نشط</option><option value="paused" ${sw.status === 'paused' ? 'selected' : ''}>موقوف</option><option value="completed" ${sw.status === 'completed' ? 'selected' : ''}>مكتمل</option></select></div>
          </div>
        `, async () => {
          try {
            await api.patch(`/api/admin/swimmers/${sw.id}`, {
              full_name: document.getElementById('eSwName').value,
              level: document.getElementById('eSwLv').value,
              coach_id: document.getElementById('eSwCo').value || null,
              sessions_total: Number(document.getElementById('eSwTot').value),
              status: document.getElementById('eSwSt').value
            });
            closeModal();
            Aqua.toast('تم حفظ التعديلات');
            renderSwimmers();
          } catch (err) { Aqua.toast(err.message, 'err'); }
        });
      };
    });

    content.querySelectorAll('[data-del-sw]').forEach(btn => {
      btn.onclick = async () => {
        if (!confirm('تأكيد حذف ملف السباح؟')) return;
        try {
          await api.del(`/api/admin/swimmers/${btn.dataset.delSw}`);
          Aqua.toast('تم حذف السباح');
          renderSwimmers();
        } catch (err) { Aqua.toast(err.message, 'err'); }
      };
    });
  }

  // ============ 5. COACHES ============
  async function renderCoaches() {
    const { coaches } = await api.get('/api/admin/coaches');
    const totalHours = coaches.reduce((a, b) => a + Number(b.hours_worked || 0), 0);
    const totalDue = coaches.reduce((a, b) => a + Number(b.due_amount || 0), 0);

    content.innerHTML = `
      <div class="grid3" style="margin-bottom:18px">
        <div class="glass-card stat-card"><div class="stat-lbl">عدد المدربين</div><div class="stat-val">${coaches.length}</div></div>
        <div class="glass-card stat-card"><div class="stat-lbl">إجمالي ساعات التدريب</div><div class="stat-val text-grad">${totalHours} ساعة</div></div>
        <div class="glass-card stat-card"><div class="stat-lbl">إجمالي المستحقات</div><div class="stat-val" style="color:#fde68a">${Aqua.formatMoney(totalDue)}</div></div>
      </div>
      <div class="glass-card panel">
        <h2>إدارة المدربين وحساب الساعات</h2>
        <div class="coach-grid">
          ${coaches.map(co => `
            <div class="coach-box">
              <div class="row between">
                <div>
                  <b style="font-size:16px">${Aqua.esc(co.full_name)}</b>
                  <div class="muted small">دخول: <code>${Aqua.esc(co.username)}</code></div>
                </div>
                <span class="tag">${Aqua.esc(co.coach_level || 'عام')}</span>
              </div>
              <div class="coach-metrics">
                <div><b>${co.hourly_rate} ج</b><span>سعر الساعة</span></div>
                <div><b>${co.hours_worked} س</b><span>الساعات</span></div>
                <div><b style="color:#6ee7b7">${co.due_amount.toLocaleString('ar-EG')} ج</b><span>المستحق</span></div>
              </div>
              <div class="muted small">السباحون (${co.active_count} نشط): ${co.swimmers.length ? co.swimmers.map(s => Aqua.esc(s.full_name)).join('، ') : 'لا يوجد بعد'}</div>
              <div class="row between" style="padding-top:8px;border-top:1px solid var(--line)">
                <button class="btn outline sm" data-ed-co="${co.id}">تعديل السعر / الساعات</button>
                <button class="btn success sm" data-add-hr="${co.id}">＋1 ساعة</button>
              </div>
            </div>`).join('')}
        </div>
      </div>
    `;

    content.querySelectorAll('[data-add-hr]').forEach(btn => {
      btn.onclick = async () => {
        try {
          await api.post(`/api/admin/coaches/${btn.dataset.addHr}/hours`, { delta: 1 });
          Aqua.toast('تمت إضافة ساعة تدريب');
          renderCoaches();
        } catch (err) { Aqua.toast(err.message, 'err'); }
      };
    });

    content.querySelectorAll('[data-ed-co]').forEach(btn => {
      btn.onclick = () => {
        const co = coaches.find(x => x.id === Number(btn.dataset.edCo));
        openModal(`إدارة ساعات: ${co.full_name}`, `
          <div style="margin-bottom:12px"><label>المستوى المسؤول عنه</label><select id="eCoLv">${Aqua.LEVELS.map(l => `<option value="${l}" ${l === co.coach_level ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="grid2">
            <div><label>سعر الساعة (ج)</label><input id="eCoRate" type="number" value="${co.hourly_rate}"></div>
            <div><label>عدد الساعات</label><input id="eCoHrs" type="number" step="0.5" value="${co.hours_worked}"></div>
          </div>
        `, async () => {
          try {
            await api.patch(`/api/admin/coaches/${co.id}`, {
              coach_level: document.getElementById('eCoLv').value,
              hourly_rate: Number(document.getElementById('eCoRate').value),
              hours_worked: Number(document.getElementById('eCoHrs').value)
            });
            closeModal();
            Aqua.toast('تم تحديث بيانات المدرب');
            renderCoaches();
          } catch (err) { Aqua.toast(err.message, 'err'); }
        });
      };
    });
  }

  // ============ 6. ATTENDANCE ============
  async function renderAttendance(selectedDate) {
    const queryDate = selectedDate || new Date().toISOString().slice(0, 10);
    const data = await api.get(`/api/admin/attendance?date=${encodeURIComponent(queryDate)}`);

    content.innerHTML = `
      <div class="glass-card panel">
        <div class="row between" style="margin-bottom:14px">
          <div>
            <h2 style="margin:0">تسجيل الحضور اليومي</h2>
            <div class="muted small">حفظ الحضور يحدّث عداد الحصص تلقائيًا في بوابة السباح الشخصية</div>
          </div>
          <div class="row">
            <input type="date" id="attDate" value="${data.date}" style="width:auto">
            <button type="button" id="saveAttBtn" class="btn success sm">💾 حفظ الحضور</button>
          </div>
        </div>
        ${data.swimmers.length ? data.swimmers.map(s => `
          <div class="att-row">
            <div class="row" style="gap:12px">
              <input type="checkbox" class="att-chk" data-id="${s.id}" ${s.present ? 'checked' : ''}>
              <div>
                <b>${Aqua.esc(s.full_name)}</b>
                <div class="muted small">${Aqua.esc(s.level)} • ${Aqua.esc(s.location_name || '')} • ${s.sessions_used}/${s.sessions_total} حصة</div>
              </div>
            </div>
            <input type="text" class="att-note" data-id="${s.id}" value="${Aqua.esc(s.attendance_note || '')}" placeholder="ملاحظة الحصة (اختياري)" style="max-width:260px;padding:7px 11px">
          </div>`).join('') : `<p class="muted small">لا يوجد سباحون متاحون لتسجيل الحضور.</p>`}
      </div>
    `;

    document.getElementById('attDate').onchange = e => renderAttendance(e.target.value);
    document.getElementById('saveAttBtn').onclick = async () => {
      const records = [...content.querySelectorAll('.att-chk')].map(chk => ({
        swimmer_id: Number(chk.dataset.id),
        present: chk.checked,
        note: content.querySelector(`.att-note[data-id="${chk.dataset.id}"]`)?.value || ''
      }));
      try {
        const resp = await api.post('/api/admin/attendance', { date: data.date, records });
        Aqua.toast(`تم حفظ حضور ${resp.present_count} سباح بنجاح`);
        renderAttendance(data.date);
      } catch (err) { Aqua.toast(err.message, 'err'); }
    };
  }

  // ============ 7. EVALUATIONS (Coach -> Swimmer Portal) ============
  async function renderEvaluations() {
    const data = await api.get('/api/admin/evaluations');
    content.innerHTML = `
      <div class="glass-card panel">
        <h2>إضافة تقييم شخصي (يظهر فورًا في بوابة السباح)</h2>
        <form id="evalForm">
          <div class="grid3" style="margin-bottom:12px">
            <div><label>السباح</label><select name="swimmer_id" required>${data.swimmers.map(s => `<option value="${s.id}">${Aqua.esc(s.full_name)} (${Aqua.esc(s.level)})</option>`).join('')}</select></div>
            <div><label>المهارة / العومة</label><input name="stroke_focus" value="سباحة حرة (Freestyle)"></div>
            <div><label>التقييم</label><select name="rating"><option value="5">★★★★★ (5/5 ممتاز)</option><option value="4">★★★★☆ (4/5 جيد جدًا)</option><option value="3">★★★☆☆ (3/5 جيد)</option><option value="2">★★☆☆☆ (2/5 يحتاج تركيز)</option><option value="1">★☆☆☆☆ (1/5 بداية)</option></select></div>
          </div>
          <label>ملاحظة الكابتن الشخصية للسباح</label>
          <textarea name="note" placeholder="اكتب توجيهًا هادئًا ومحفزًا للسباح..." required></textarea>
          <button type="submit" class="btn" style="margin-top:12px">إرسال التقييم لبوابة السباح</button>
        </form>
      </div>
      <div class="glass-card panel">
        <h2>آخر التقييمات المسجلة</h2>
        ${data.evaluations.map(ev => `
          <div class="log-row">
            <div>
              <b>${Aqua.esc(ev.swimmer_name)}</b> <span class="tag">${Aqua.esc(ev.stroke_focus)}</span>
              <div style="margin-top:4px;color:var(--text-soft)">${Aqua.esc(ev.note)}</div>
              <div class="muted small">بواسطة: ${Aqua.esc(ev.coach_name || '')} • ${Aqua.esc((ev.created_at || '').slice(0, 10))}</div>
            </div>
            <span class="stars">${'★'.repeat(ev.rating)}${'☆'.repeat(5 - ev.rating)}</span>
          </div>`).join('') || `<p class="muted small">لا توجد تقييمات بعد.</p>`}
      </div>
    `;
    document.getElementById('evalForm').onsubmit = async e => {
      e.preventDefault();
      try {
        await api.post('/api/admin/evaluations', Object.fromEntries(new FormData(e.target).entries()));
        Aqua.toast('تم إرسال التقييم للسباح بنجاح');
        renderEvaluations();
      } catch (err) { Aqua.toast(err.message, 'err'); }
    };
  }

  // ============ 8. FINANCE ============
  async function renderFinance() {
    const data = await api.get('/api/admin/finance');
    const s = data.summary;

    content.innerHTML = `
      <div class="grid4" style="margin-bottom:18px">
        <div class="glass-card stat-card"><div class="stat-lbl">إجمالي الإيرادات</div><div class="stat-val" style="color:#6ee7b7">${Aqua.formatMoney(s.total_revenue)}</div></div>
        <div class="glass-card stat-card"><div class="stat-lbl">مستحقات المدربين</div><div class="stat-val" style="color:#fde68a">${Aqua.formatMoney(s.total_coaches_due)}</div></div>
        <div class="glass-card stat-card"><div class="stat-lbl">تم صرفه للمدربين</div><div class="stat-val">${Aqua.formatMoney(s.total_paid_coaches)}</div></div>
        <div class="glass-card stat-card"><div class="stat-lbl">صافي الخزينة</div><div class="stat-val text-grad">${Aqua.formatMoney(s.net_balance)}</div></div>
      </div>

      <div class="grid2" style="margin-bottom:18px">
        <div class="glass-card panel" style="margin:0">
          <h2>تسجيل إيراد اشتراك</h2>
          <form id="payForm">
            <label>السباح</label>
            <select name="swimmer_id" style="margin-bottom:10px">
              ${data.swimmers.map(sw => `<option value="${sw.id}">${Aqua.esc(sw.full_name)}</option>`).join('')}
              <option value="">إيراد عام / خارجي</option>
            </select>
            <div class="grid2" style="margin-bottom:10px">
              <div><label>المبلغ (ج)</label><input name="amount" type="number" min="1" required placeholder="900"></div>
              <div><label>الطريقة</label><select name="method"><option>نقدي</option><option>تحويل بنكي / InstaPay</option><option>محفظة إلكترونية</option></select></div>
            </div>
            <label>البيان</label><input name="note" placeholder="مثال: تجديد باقة 8 حصص" style="margin-bottom:12px">
            <button type="submit" class="btn success" style="width:100%">تسجيل الإيراد</button>
          </form>
        </div>

        <div class="glass-card panel" style="margin:0">
          <h2>صرف مستحقات مدرب</h2>
          <form id="payoutForm">
            <label>اختر المدرب</label>
            <select id="poCoach" name="coach_id" style="margin-bottom:10px">
              ${data.coaches.map(c => `<option value="${c.id}" data-due="${c.due_amount}">${Aqua.esc(c.full_name)} — المستحق: ${c.due_amount} ج (${c.hours_worked} س)</option>`).join('')}
            </select>
            <div class="grid2" style="margin-bottom:10px">
              <div><label>المبلغ المنصرف (ج)</label><input id="poAmt" name="amount" type="number" min="1" required></div>
              <div><label>تصفير الساعات؟</label><select name="reset_hours"><option value="true">نعم، تصفير</option><option value="false">لا</option></select></div>
            </div>
            <label>ملاحظة</label><input name="note" placeholder="حساب ساعات الشهر" style="margin-bottom:12px">
            <button type="submit" class="btn" style="width:100%">تسجيل الصرف</button>
          </form>
        </div>
      </div>

      <div class="glass-card panel">
        <h2>سجل الإيرادات (${data.payments.length})</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>التاريخ</th><th>السباح</th><th>المبلغ</th><th>الطريقة</th><th>البيان</th><th>إجراء</th></tr></thead>
            <tbody>
              ${data.payments.map(p => `
                <tr>
                  <td>${Aqua.esc(p.payment_date)}</td>
                  <td><b>${Aqua.esc(p.swimmer_name)}</b></td>
                  <td style="color:#6ee7b7;font-weight:800">+${Aqua.formatMoney(p.amount)}</td>
                  <td><span class="tag">${Aqua.esc(p.method)}</span></td>
                  <td>${Aqua.esc(p.note || '—')}</td>
                  <td><button class="btn danger sm" data-del-pay="${p.id}">حذف</button></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="glass-card panel">
        <h2>سجل صرف المدربين (${data.payouts.length})</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>التاريخ</th><th>المدرب</th><th>المبلغ</th><th>الساعات</th><th>البيان</th></tr></thead>
            <tbody>
              ${data.payouts.map(po => `
                <tr>
                  <td>${Aqua.esc(po.payout_date)}</td>
                  <td><b>${Aqua.esc(po.coach_name)}</b></td>
                  <td style="color:#fde68a;font-weight:800">-${Aqua.formatMoney(po.amount)}</td>
                  <td>${po.hours_paid} س</td>
                  <td>${Aqua.esc(po.note || '—')}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const poCoach = document.getElementById('poCoach');
    const syncDue = () => {
      const opt = poCoach.options[poCoach.selectedIndex];
      document.getElementById('poAmt').value = opt ? opt.dataset.due : 0;
    };
    poCoach.onchange = syncDue;
    syncDue();

    document.getElementById('payForm').onsubmit = async e => {
      e.preventDefault();
      try {
        await api.post('/api/admin/payments', Object.fromEntries(new FormData(e.target).entries()));
        Aqua.toast('تم تسجيل الإيراد');
        renderFinance();
      } catch (err) { Aqua.toast(err.message, 'err'); }
    };
    document.getElementById('payoutForm').onsubmit = async e => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target).entries());
      fd.reset_hours = fd.reset_hours === 'true';
      try {
        await api.post('/api/admin/payouts', fd);
        Aqua.toast('تم تسجيل الصرف بنجاح');
        renderFinance();
      } catch (err) { Aqua.toast(err.message, 'err'); }
    };
    content.querySelectorAll('[data-del-pay]').forEach(btn => {
      btn.onclick = async () => {
        if (!confirm('حذف هذه الدفعة؟')) return;
        try {
          await api.del(`/api/admin/payments/${btn.dataset.delPay}`);
          Aqua.toast('تم الحذف');
          renderFinance();
        } catch (err) { Aqua.toast(err.message, 'err'); }
      };
    });
  }

  // ============ 9. CATALOG (Branches & Schedules) ============
  async function renderCatalog() {
    const data = await api.get('/api/admin/catalog');
    content.innerHTML = `
      <div class="grid2" style="margin-bottom:18px">
        <div class="glass-card panel" style="margin:0">
          <h2>إضافة فرع جديد</h2>
          <form id="locForm">
            <label>اسم الفرع</label><input name="name" required style="margin-bottom:10px" placeholder="مثال: نادي سبورتنج">
            <label>العنوان</label><input name="address" style="margin-bottom:10px" placeholder="الإسكندرية">
            <button type="submit" class="btn sm">＋ إضافة الفرع</button>
          </form>
        </div>
        <div class="glass-card panel" style="margin:0">
          <h2>إضافة موعد تدريب</h2>
          <form id="schForm">
            <label>الفرع</label>
            <select name="location_id" style="margin-bottom:10px">${data.locations.map(l => `<option value="${l.id}">${Aqua.esc(l.name)}</option>`).join('')}</select>
            <div class="grid2" style="margin-bottom:10px">
              <input name="days" placeholder="الأيام (السبت والاثنين)" required>
              <input name="time_text" placeholder="الوقت (5 م - 6 م)" required>
            </div>
            <button type="submit" class="btn sm">＋ إضافة الموعد</button>
          </form>
        </div>
      </div>
      <div class="glass-card panel">
        <h2>المواعيد المنشورة في الموقع العام</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>الفرع</th><th>الأيام</th><th>الوقت</th><th>المستوى</th><th>إجراء</th></tr></thead>
            <tbody>
              ${data.schedules.map(sc => `
                <tr>
                  <td><b>${Aqua.esc(sc.location_name)}</b></td>
                  <td>${Aqua.esc(sc.days)}</td>
                  <td><span class="tag">${Aqua.esc(sc.time_text)}</span></td>
                  <td>${Aqua.esc(sc.level_group || '—')}</td>
                  <td><button class="btn danger sm" data-del-sch="${sc.id}">حذف</button></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
    document.getElementById('locForm').onsubmit = async e => {
      e.preventDefault();
      try { await api.post('/api/admin/locations', Object.fromEntries(new FormData(e.target).entries())); Aqua.toast('تمت إضافة الفرع'); renderCatalog(); }
      catch (err) { Aqua.toast(err.message, 'err'); }
    };
    document.getElementById('schForm').onsubmit = async e => {
      e.preventDefault();
      try { await api.post('/api/admin/schedules', Object.fromEntries(new FormData(e.target).entries())); Aqua.toast('تمت إضافة الموعد'); renderCatalog(); }
      catch (err) { Aqua.toast(err.message, 'err'); }
    };
    content.querySelectorAll('[data-del-sch]').forEach(btn => {
      btn.onclick = async () => {
        try { await api.del(`/api/admin/schedules/${btn.dataset.delSch}`); Aqua.toast('تم حذف الموعد'); renderCatalog(); }
        catch (err) { Aqua.toast(err.message, 'err'); }
      };
    });
  }

  // ============ 10. STAFF & PERSONALIZATION (Owner) ============
  async function renderStaff() {
    const data = await api.get('/api/admin/staff');
    content.innerHTML = `
      <div class="glass-card panel">
        <h2>إضافة عضو فريق وتخصيص مساحته وصلاحياته</h2>
        <form id="staffForm">
          <div class="grid3" style="margin-bottom:12px">
            <input name="full_name" placeholder="الاسم بالكامل *" required>
            <input name="username" placeholder="اسم المستخدم *" required>
            <input name="password" placeholder="كلمة المرور *" required>
            <select name="role"><option value="coach">مدرب</option><option value="admin">إداري</option><option value="accountant">محاسب</option><option value="owner">مدير عام</option></select>
            <select name="personal_theme">${Aqua.THEMES.map(t => `<option value="${t.id}">ثيم: ${t.label}</option>`).join('')}</select>
            <input name="hourly_rate" type="number" placeholder="سعر الساعة (للمدرب)">
          </div>
          <div class="grid2" style="margin-bottom:12px">
            <input name="personal_title" placeholder="المسمى الشخصي (مثال: مدرب الفرق الناشئة)">
            <input name="personal_greeting" placeholder="رسالة ترحيب مخصصة تظهر له">
          </div>
          <button type="submit" class="btn">＋ إنشاء الحساب المخصص</button>
        </form>
      </div>
      <div class="glass-card panel">
        <h2>كل الحسابات المسجلة (${data.staff.length})</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>الاسم</th><th>اسم الدخول</th><th>الدور</th><th>لون المساحة</th><th>الصلاحيات</th><th>تحكم</th></tr></thead>
            <tbody>
              ${data.staff.map(st => `
                <tr>
                  <td><b>${Aqua.esc(st.full_name)}</b><div class="muted small">${Aqua.esc(st.personal_title || '')}</div></td>
                  <td><code>${Aqua.esc(st.username)}</code></td>
                  <td><span class="tag">${Aqua.esc(st.role_label)}</span></td>
                  <td><span class="tag">${Aqua.esc(st.personal_theme)}</span></td>
                  <td>${st.role === 'owner' ? 'كل الأقسام' : `${st.permissions.length} أقسام`}</td>
                  <td>
                    <div class="row">
                      <button class="btn outline sm" data-ed-st="${st.id}">تخصيص</button>
                      ${st.username !== 'owner' ? `<button class="btn danger sm" data-del-st="${st.id}">حذف</button>` : ''}
                    </div>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById('staffForm').onsubmit = async e => {
      e.preventDefault();
      try {
        await api.post('/api/admin/staff', Object.fromEntries(new FormData(e.target).entries()));
        Aqua.toast('تم إنشاء الحساب المخصص');
        renderStaff();
      } catch (err) { Aqua.toast(err.message, 'err'); }
    };

    content.querySelectorAll('[data-ed-st]').forEach(btn => {
      btn.onclick = () => {
        const st = data.staff.find(x => x.id === Number(btn.dataset.edSt));
        openModal(`تخصيص حساب: ${st.full_name}`, `
          <div style="margin-bottom:10px"><label>الاسم</label><input id="eStName" value="${Aqua.esc(st.full_name)}"></div>
          <div class="grid2" style="margin-bottom:10px">
            <div><label>لون المساحة</label><select id="eStTheme">${Aqua.THEMES.map(t => `<option value="${t.id}" ${t.id === st.personal_theme ? 'selected' : ''}>${t.label}</option>`).join('')}</select></div>
            <div><label>كلمة مرور جديدة (اختياري)</label><input id="eStPass" placeholder="اتركه فارغًا للإبقاء"></div>
          </div>
          <div style="margin-bottom:10px"><label>الرسالة الترحيبية الخاصة</label><input id="eStGreet" value="${Aqua.esc(st.personal_greeting || '')}"></div>
          <label>الأقسام المسموحة له:</label>
          <div class="grid2" style="margin-top:6px">
            ${Object.entries(PAGE_META).map(([k, v]) => `
              <label class="perm-row"><span>${v.label}</span><input type="checkbox" class="eStPerm" value="${k}" ${st.permissions.includes(k) ? 'checked' : ''}></label>`).join('')}
          </div>
        `, async () => {
          const perms = [...document.querySelectorAll('.eStPerm:checked')].map(c => c.value);
          try {
            await api.patch(`/api/admin/staff/${st.id}`, {
              full_name: document.getElementById('eStName').value,
              personal_theme: document.getElementById('eStTheme').value,
              personal_greeting: document.getElementById('eStGreet').value,
              password: document.getElementById('eStPass').value,
              permissions: perms
            });
            closeModal();
            Aqua.toast('تم حفظ تخصيص الحساب');
            renderStaff();
          } catch (err) { Aqua.toast(err.message, 'err'); }
        });
      };
    });

    content.querySelectorAll('[data-del-st]').forEach(btn => {
      btn.onclick = async () => {
        if (!confirm('حذف هذا الحساب؟')) return;
        try { await api.del(`/api/admin/staff/${btn.dataset.delSt}`); Aqua.toast('تم الحذف'); renderStaff(); }
        catch (err) { Aqua.toast(err.message, 'err'); }
      };
    });
  }

  // ============ 11. LOGS ============
  async function renderLogs() {
    const { logs } = await api.get('/api/admin/logs');
    content.innerHTML = `
      <div class="glass-card panel">
        <h2>سجل النشاط الكامل (${logs.length})</h2>
        ${logs.map(l => `
          <div class="log-row">
            <span><b>${Aqua.esc(l.actor_name)}</b> <span class="tag">${Aqua.esc(l.actor_role)}</span> — ${Aqua.esc(l.action)}</span>
            <span class="muted small">${Aqua.esc(l.created_at)}</span>
          </div>`).join('')}
      </div>
    `;
  }

  // ============ 12. SETTINGS & TELEGRAM ============
  async function renderSettings() {
    const { settings } = await api.get('/api/admin/settings');
    content.innerHTML = `
      <div class="glass-card panel">
        <h2>إعدادات الأكاديمية والتنبيهات</h2>
        <form id="setForm">
          <div class="grid2" style="margin-bottom:12px">
            <div><label>اسم الأكاديمية</label><input name="academy_name" value="${Aqua.esc(settings.academy_name)}"></div>
            <div><label>الشعار (Tagline)</label><input name="academy_tagline" value="${Aqua.esc(settings.academy_tagline)}"></div>
            <div><label>رقم التواصل</label><input name="academy_phone" value="${Aqua.esc(settings.academy_phone)}"></div>
            <div><label>مواعيد العمل</label><input name="academy_hours" value="${Aqua.esc(settings.academy_hours)}"></div>
          </div>
          <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--line)">
            <div class="row between" style="margin-bottom:10px">
              <b>ربط إشعارات التليجرام (اختياري)</b>
              <span class="tag ${settings.telegram_configured ? 'ok' : 'warn'}">${settings.telegram_configured ? 'مفعّل' : 'غير مفعّل'}</span>
            </div>
            <div class="grid2">
              <div><label>Bot Token (محفوظ بأمان في الخادم فقط)</label><input name="telegram_bot_token" type="password" placeholder="اتركه فارغًا للاحتفاظ بالحالي"></div>
              <div><label>Chat ID</label><input name="telegram_chat_id" value="${Aqua.esc(settings.telegram_chat_id || '')}" placeholder="مثال: 123456789"></div>
            </div>
          </div>
          <button type="submit" class="btn" style="margin-top:16px">حفظ الإعدادات</button>
        </form>
      </div>
    `;
    document.getElementById('setForm').onsubmit = async e => {
      e.preventDefault();
      try {
        await api.patch('/api/admin/settings', Object.fromEntries(new FormData(e.target).entries()));
        Aqua.toast('تم حفظ الإعدادات بنجاح');
        renderSettings();
      } catch (err) { Aqua.toast(err.message, 'err'); }
    };
  }

  window.__go = page => showPage(page);

  document.getElementById('loginForm').onsubmit = async e => {
    e.preventDefault();
    const alertBox = document.getElementById('loginAlert');
    alertBox.className = 'alert-box';
    try {
      const data = await api.post('/api/auth/login', Object.fromEntries(new FormData(e.target).entries()));
      if (data.user.role === 'swimmer') {
        throw new Error('هذا الحساب خاص بالسباح — برجاء الدخول من الموقع الأول (بوابة السباح)');
      }
      api.setToken(data.token);
      bootSession();
    } catch (err) {
      alertBox.className = 'alert-box err';
      alertBox.textContent = err.message;
    }
  };

  document.querySelectorAll('[data-demo]').forEach(btn => {
    btn.onclick = () => {
      document.getElementById('loginUser').value = btn.dataset.demo;
      document.getElementById('loginPass').value = 'aqua1234';
      document.getElementById('loginForm').requestSubmit();
    };
  });

  logoutBtn.onclick = async () => {
    try { await api.post('/api/auth/logout'); } catch {}
    api.setToken('');
    location.reload();
  };

  if (api.getToken()) bootSession();
})();
