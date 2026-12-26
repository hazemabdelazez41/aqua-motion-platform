(function () {
  const api = Aqua.createApiClient('am_public_token');
  document.getElementById('brandLogo').innerHTML = AquaGraphics.logoMark(26);

  const loginView = document.getElementById('loginView');
  const portalView = document.getElementById('portalView');
  const logoutBtn = document.getElementById('logoutBtn');

  async function renderPortal() {
    try {
      const data = await api.get('/api/portal/me');
      const u = data.user;
      const s = data.swimmer;

      Aqua.applyTheme(u.personal_theme || 'azure');
      loginView.classList.add('hidden');
      portalView.classList.remove('hidden');
      logoutBtn.classList.remove('hidden');

      if (!s) {
        portalView.innerHTML = `
          <div class="glass-card portal-hero">
            <div class="row" style="gap:16px">
              <div class="avatar-lg">${Aqua.esc((u.full_name || 'س').charAt(0))}</div>
              <div>
                <span class="pill-badge" style="margin-bottom:6px">${Aqua.esc(u.role_label)}</span>
                <h1 style="margin:0;font-size:24px">أهلاً ${Aqua.esc(u.full_name)}</h1>
                <p class="muted small" style="margin:4px 0 0">لا يوجد ملف باقة سباح مربوط بهذا الحساب حاليًا.</p>
              </div>
            </div>
            <a href="index.html#register" class="btn">قدّم على باقة جديدة</a>
          </div>`;
        return;
      }

      const remaining = Math.max(0, Number(s.sessions_total) - Number(s.sessions_used));
      const currentIdx = Aqua.LEVELS.indexOf(s.level);
      const statusLabel = s.status === 'active' ? 'اشتراك نشط' : (s.status === 'completed' ? 'الباقة اكتملت — جدد الآن' : 'موقوف مؤقتًا');
      const statusClass = s.status === 'active' ? 'ok' : (s.status === 'completed' ? 'warn' : 'danger');

      portalView.innerHTML = `
        <div class="glass-card portal-hero">
          <div class="row" style="gap:18px">
            <div class="avatar-lg">${Aqua.esc(s.full_name.charAt(0))}</div>
            <div>
              <div class="row" style="margin-bottom:6px">
                <span class="tag ${statusClass}">${statusLabel}</span>
                <span class="tag">${Aqua.esc(s.level)}</span>
              </div>
              <h1 style="margin:0;font-size:27px">${Aqua.esc(s.full_name)}</h1>
              <p class="muted small" style="margin:4px 0 0">${Aqua.esc(u.personal_greeting || 'مساحتك الشخصية لمتابعة تقدمك في السباحة بهدوء')}</p>
            </div>
          </div>
          <div>
            <div class="small muted" style="margin-bottom:6px;text-align:left">لون مساحتك الخاصة</div>
            <div class="theme-swatches" id="myThemeSwatches">
              ${Aqua.THEMES.map(t => `<button type="button" class="swatch ${t.id === u.personal_theme ? 'active' : ''}" data-set-theme="${t.id}" title="${t.label}"></button>`).join('')}
            </div>
          </div>
        </div>

        <div class="portal-grid">
          <!-- Left: Progress Ring & Coach & Branch -->
          <div>
            <div class="glass-card panel" style="text-align:center">
              <h2 style="text-align:right">تقدم باقتك الحالية</h2>
              <div style="display:flex;justify-content:center;margin:10px 0">${AquaGraphics.progressRing(s.sessions_used, s.sessions_total, 178)}</div>
              <div class="grid2" style="margin-top:12px">
                <div style="padding:12px;border-radius:12px;background:rgba(4,15,32,0.55);border:1px solid var(--line)">
                  <div class="muted small">حصص متبقية</div>
                  <div style="font-size:22px;font-weight:900;color:var(--accent-mist)">${remaining}</div>
                </div>
                <div style="padding:12px;border-radius:12px;background:rgba(4,15,32,0.55);border:1px solid var(--line)">
                  <div class="muted small">الباقة</div>
                  <div style="font-size:14.5px;font-weight:800;color:#fff;margin-top:4px">${Aqua.esc(s.package_name || 'مخصصة')}</div>
                </div>
              </div>
            </div>

            <div class="glass-card panel">
              <h2>مدربك وفرع التدريب</h2>
              <div style="padding:14px;border-radius:14px;background:rgba(4,15,32,0.52);border:1px solid var(--line);margin-bottom:12px">
                <div class="muted small">المدرب المسؤول</div>
                <div style="font-size:17px;font-weight:800;margin:2px 0">${Aqua.esc(s.coach_name || 'سيتم التعيين قريبًا')}</div>
                <div class="muted small">${Aqua.esc(s.coach_title || s.coach_specialty || '')}</div>
              </div>
              <div style="padding:14px;border-radius:14px;background:rgba(4,15,32,0.52);border:1px solid var(--line)">
                <div class="muted small">فرع التدريب</div>
                <div style="font-size:16px;font-weight:800;margin:2px 0">📍 ${Aqua.esc(s.location_name || 'غير محدد')}</div>
                <div class="muted small">${Aqua.esc(s.location_address || '')}</div>
                ${s.preferred_time ? `<span class="tag" style="margin-top:8px">${Aqua.esc(s.preferred_time)}</span>` : ''}
              </div>
            </div>

            <div class="glass-card panel">
              <h2>تجديد الباقة بضغطة واحدة</h2>
              <form id="renewForm">
                <label>اختر الباقة</label>
                <select name="package_id" required>
                  ${data.packages.map(p => `<option value="${p.id}" ${p.id === s.package_id ? 'selected' : ''}>${Aqua.esc(p.name)} — ${p.price} ج.م</option>`).join('')}
                </select>
                <label style="margin-top:10px">ملاحظة للإدارة (اختياري)</label>
                <input name="note" placeholder="مثال: نفس الموعد ونفس الكابتن">
                <button type="submit" class="btn" style="width:100%;margin-top:12px">إرسال طلب تجديد</button>
              </form>
              ${data.renewals.length ? `
                <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line)">
                  <div class="small muted" style="margin-bottom:6px">طلبات التجديد السابقة</div>
                  ${data.renewals.map(r => `
                    <div class="timeline-row">
                      <span>${Aqua.esc(r.package_name)}</span>
                      <span class="tag ${r.status === 'approved' ? 'ok' : (r.status === 'rejected' ? 'danger' : 'warn')}">${r.status === 'approved' ? 'تم الاعتماد' : (r.status === 'rejected' ? 'مرفوض' : 'قيد المراجعة')}</span>
                    </div>`).join('')}
                </div>` : ''}
            </div>
          </div>

          <!-- Right: Goal, Level Roadmap, Evaluations, Attendance & Payments -->
          <div>
            <div class="glass-card panel">
              <h2>هدفي الشخصي في السباحة</h2>
              <form id="goalForm" class="row" style="align-items:stretch">
                <input id="goalInput" style="flex:1;min-width:200px" value="${Aqua.esc(s.personal_goal || '')}" placeholder="اكتب هدفك لهذا الشهر...">
                <button type="submit" class="btn sm">حفظ الهدف</button>
              </form>
            </div>

            <div class="glass-card panel">
              <h2>مسار مستوياتك</h2>
              <div class="roadmap">
                ${Aqua.LEVELS.map((lv, idx) => `
                  <div class="step-node ${idx < currentIdx ? 'done' : (idx === currentIdx ? 'current' : '')}">
                    ${idx < currentIdx ? '✓ ' : ''}${Aqua.esc(lv)}
                  </div>`).join('')}
              </div>
            </div>

            <div class="glass-card panel">
              <h2>تقييمات وملاحظات مدربك</h2>
              ${data.evaluations.length ? data.evaluations.map(ev => `
                <div class="eval-item">
                  <div class="row between" style="margin-bottom:6px">
                    <span class="tag">${Aqua.esc(ev.stroke_focus)}</span>
                    <span class="stars">${'★'.repeat(ev.rating)}${'☆'.repeat(5 - ev.rating)}</span>
                  </div>
                  <p style="margin:6px 0;font-size:14px;color:#fff">${Aqua.esc(ev.note)}</p>
                  <div class="muted" style="font-size:11.5px">${Aqua.esc(ev.coach_name || 'الكابتن')} • ${Aqua.esc((ev.created_at || '').slice(0, 10))}</div>
                </div>`).join('') : `<p class="muted small">لا توجد تقييمات مضافة بعد — ستظهر هنا ملاحظات مدربك مباشرة بعد التمرين.</p>`}
            </div>

            <div class="glass-card panel">
              <h2>سجل حضورك الأخير</h2>
              ${data.attendance.length ? data.attendance.map(a => `
                <div class="timeline-row">
                  <div>
                    <b style="color:#fff">${Aqua.esc(a.session_date)}</b>
                    <div class="muted" style="font-size:12px">${Aqua.esc(a.note || 'حصة تدريبية مكتملة')}</div>
                  </div>
                  <span class="tag ok">✓ حاضر</span>
                </div>`).join('') : `<p class="muted small">لم يتم تسجيل حضور بعد.</p>`}
            </div>

            <div class="glass-card panel">
              <h2>سجل المدفوعات والإيصالات</h2>
              ${data.payments.length ? data.payments.map(p => `
                <div class="timeline-row">
                  <div>
                    <b style="color:#fff">${Aqua.esc(p.note || 'دفعة اشتراك')}</b>
                    <div class="muted" style="font-size:12px">${Aqua.esc(p.payment_date)} • ${Aqua.esc(p.method)}</div>
                  </div>
                  <span class="tag ok">${Aqua.formatMoney(p.amount)}</span>
                </div>`).join('') : `<p class="muted small">لا توجد دفعات مسجلة بعد.</p>`}
            </div>
          </div>
        </div>
      `;

      // Per-person blue theme customization persisted to SQLite!
      document.getElementById('myThemeSwatches').addEventListener('click', async e => {
        const btn = e.target.closest('.swatch');
        if (!btn) return;
        const theme = btn.dataset.setTheme;
        Aqua.applyTheme(theme);
        document.querySelectorAll('#myThemeSwatches .swatch').forEach(x => x.classList.toggle('active', x === btn));
        try {
          await api.patch('/api/auth/me/preferences', { personal_theme: theme });
          Aqua.toast('تم حفظ لون مساحتك الشخصية');
        } catch (err) {
          Aqua.toast(err.message, 'err');
        }
      });

      document.getElementById('goalForm').addEventListener('submit', async e => {
        e.preventDefault();
        try {
          await api.patch('/api/portal/goal', { personal_goal: document.getElementById('goalInput').value });
          Aqua.toast('تم تحديث هدفك الشخصي بنجاح');
        } catch (err) { Aqua.toast(err.message, 'err'); }
      });

      document.getElementById('renewForm').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(e.target).entries());
        try {
          const resp = await api.post('/api/portal/renewals', fd);
          Aqua.toast(resp.message);
          renderPortal();
        } catch (err) { Aqua.toast(err.message, 'err'); }
      });
    } catch (err) {
      api.setToken('');
      loginView.classList.remove('hidden');
      portalView.classList.add('hidden');
      logoutBtn.classList.add('hidden');
    }
  }

  document.getElementById('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const alertBox = document.getElementById('loginAlert');
    alertBox.className = 'alert-box';
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      const data = await api.post('/api/auth/login', payload);
      api.setToken(data.token);
      renderPortal();
    } catch (err) {
      alertBox.className = 'alert-box err';
      alertBox.textContent = err.message;
    }
  });

  document.querySelectorAll('[data-demo]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.getElementById('loginUser').value = btn.dataset.demo;
      document.getElementById('loginPass').value = 'swim1234';
      document.getElementById('loginForm').requestSubmit();
    });
  });

  logoutBtn.addEventListener('click', async () => {
    try { await api.post('/api/auth/logout'); } catch {}
    api.setToken('');
    location.reload();
  });

  if (api.getToken()) renderPortal();
})();
