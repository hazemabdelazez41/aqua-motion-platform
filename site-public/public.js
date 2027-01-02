(function () {
  const api = Aqua.createApiClient('am_public_token');
  let allPackages = [];
  let activeKind = 'all';

  // Render static luxury graphics
  document.getElementById('brandLogo').innerHTML = AquaGraphics.logoMark(26);
  document.getElementById('footerLogo').innerHTML = AquaGraphics.logoMark(24);
  document.getElementById('heroGraphic').innerHTML = AquaGraphics.heroIllustration();
  document.getElementById('wave1').innerHTML = AquaGraphics.waveDivider();

  // Dynamic admin site link (works on both localhost and GitHub Pages!)
  const adminLink = document.getElementById('adminPortalLink');
  if (adminLink) {
    const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    adminLink.href = isLocal
      ? `${location.protocol}//${location.hostname}:4200`
      : '../site-admin/';
  }

  // Personal theme swatches for visitors
  const savedTheme = localStorage.getItem('am_visitor_theme') || 'azure';
  Aqua.applyTheme(savedTheme);
  const swatchesEl = document.getElementById('publicSwatches');
  swatchesEl.innerHTML = Aqua.THEMES.map(t =>
    `<button type="button" class="swatch ${t.id === savedTheme ? 'active' : ''}" data-set-theme="${t.id}" title="${t.label}" aria-label="${t.label}"></button>`
  ).join('');
  swatchesEl.addEventListener('click', e => {
    const btn = e.target.closest('.swatch');
    if (!btn) return;
    const t = btn.dataset.setTheme;
    Aqua.applyTheme(t);
    localStorage.setItem('am_visitor_theme', t);
    swatchesEl.querySelectorAll('.swatch').forEach(s => s.classList.toggle('active', s === btn));
  });

  // Levels 1-4 static roadmap cards
  const levelItems = [
    { step: 1, title: 'مبتدئ 1 — كسر الرهبة', desc: 'التعود على المياه، تنظيم التنفس، الطفو الأساسي والانزلاق بثقة تامة.' },
    { step: 2, title: 'مبتدئ 2 - 4 — الأساسيات', desc: 'إتقان السباحة الحرة (Freestyle) والظهر، والتوافق الحركي والبدني.' },
    { step: 3, title: 'متقدم 1 - 2 — النجوم', desc: 'تعلم الصدر والفراشة وبناء التحمل وتأهيل السباح لاختبارات النجوم.' },
    { step: 4, title: 'متقدم 3 — تجهيز البطولات', desc: 'الـ 4 عومات، الانطلاق والدوران (Starts & Turns) وقياس الأزمنة بدقة.' }
  ];
  document.getElementById('levelsGrid').innerHTML = levelItems.map(lv => `
    <div class="glass-card interactive level-card">
      <div class="level-icon">${AquaGraphics.levelIcon(lv.step)}</div>
      <h3>${Aqua.esc(lv.title)}</h3>
      <p>${Aqua.esc(lv.desc)}</p>
    </div>
  `).join('');

  // Fill level select
  document.getElementById('regLevel').innerHTML = Aqua.LEVELS.map(l => `<option value="${Aqua.esc(l)}">${Aqua.esc(l)}</option>`).join('');

  function renderPackages() {
    const grid = document.getElementById('packagesGrid');
    const list = activeKind === 'all' ? allPackages : allPackages.filter(p => p.kind === activeKind);
    if (!list.length) {
      grid.innerHTML = `<div class="glass-card" style="padding:26px;text-align:center;color:var(--muted)">لا توجد باقات في هذا التصنيف حاليًا.</div>`;
      return;
    }
    grid.innerHTML = list.map(p => `
      <div class="glass-card interactive pkg-card ${p.featured ? 'featured' : ''}">
        <div>
          <div class="row between">
            <span class="tag ${p.kind === 'private' ? 'warn' : ''}">${p.kind === 'private' ? 'برايفت • فردي' : 'مجموعة • Group'}</span>
            ${p.badge ? `<span class="tag ok">${Aqua.esc(p.badge)}</span>` : ''}
          </div>
          <h3 style="margin:14px 0 4px;font-size:21px">${Aqua.esc(p.name)}</h3>
          <p class="muted small" style="margin:0">${Aqua.esc(p.description || '')}</p>
          <div class="pkg-price text-grad">${Number(p.price).toLocaleString('ar-EG')} <span>ج.م / ${p.sessions} حصص</span></div>
          <ul class="pkg-list">
            ${(p.features || []).map(f => `<li><span class="check-dot">✓</span>${Aqua.esc(f)}</li>`).join('')}
          </ul>
        </div>
        <button type="button" class="btn ${p.featured ? '' : 'outline'}" style="width:100%" data-pick-pkg="${p.id}">اختيار الباقة</button>
      </div>
    `).join('');

    grid.querySelectorAll('[data-pick-pkg]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.getElementById('regPackage').value = btn.dataset.pickPkg;
        document.getElementById('register').scrollIntoView({ behavior: 'smooth' });
      });
    });
  }

  document.querySelectorAll('.filter-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      activeKind = tab.dataset.kind;
      document.querySelectorAll('.filter-tab').forEach(t => t.classList.toggle('active', t === tab));
      renderPackages();
    });
  });

  async function loadOverview() {
    try {
      const data = await api.get('/api/public/overview');
      allPackages = data.packages || [];

      document.getElementById('navBrandName').textContent = (data.academy.name || 'AQUA MOTION').toUpperCase().replace(' SWIM ACADEMY', '');
      document.getElementById('navTagline').textContent = (data.academy.tagline || 'SWIM BEYOND YOUR LIMITS').toUpperCase();
      document.getElementById('contactPhone').textContent = data.academy.phone || 'سيتم التحديث من الإدارة';
      document.getElementById('contactHours').textContent = data.academy.hours || 'يوميًا من 9 صباحًا حتى 10 مساءً';

      const locNames = (data.locations || []).map(l => l.name).filter(Boolean).join(' • ');
      document.getElementById('contactBranches').textContent = locNames || data.academy.branches_note || '—';

      const waRow = document.getElementById('contactWhatsappRow');
      if (data.academy.whatsapp) {
        waRow.classList.remove('hidden');
        document.getElementById('contactWhatsapp').textContent = data.academy.whatsapp;
      } else {
        waRow.classList.add('hidden');
      }

      const emRow = document.getElementById('contactEmailRow');
      if (data.academy.email) {
        emRow.classList.remove('hidden');
        document.getElementById('contactEmail').textContent = data.academy.email;
      } else {
        emRow.classList.add('hidden');
      }

      document.getElementById('statSwimmers').textContent = Number(data.stats.swimmers || 0).toLocaleString('en-US');
      document.getElementById('statBranches').textContent = Number(data.stats.branches || 0).toLocaleString('en-US');
      document.getElementById('statSessions').textContent = Number(data.stats.sessions_logged || 0).toLocaleString('en-US');
      const stEl = document.getElementById('dbStatus');
      if (stEl) {
        if (api.mode === 'supabase') {
          stEl.className = 'tag ok';
          stEl.textContent = 'متصل بقاعدة بيانات Supabase السحابية';
        } else if (api.mode === 'browser') {
          stEl.className = 'tag warn';
          stEl.textContent = 'وضع المتصفح المؤقت (اربط Supabase للمزامنة)';
        } else {
          stEl.className = 'tag ok';
          stEl.textContent = 'متصل بقاعدة البيانات';
        }
      }

      renderPackages();

      // Branches & schedules
      document.getElementById('branchesGrid').innerHTML = (data.locations || []).length ? (data.locations || []).map(loc => {
        const sch = (data.schedules || []).filter(s => s.location_id === loc.id);
        return `
          <div class="glass-card interactive branch-card">
            <div class="row between">
              <div>
                <h3 style="margin:0 0 4px;font-size:19px">${Aqua.esc(loc.name)}</h3>
                <div class="muted small">📍 ${Aqua.esc(loc.address || 'الإسكندرية')}${loc.pool_type ? ' • ' + Aqua.esc(loc.pool_type) : ''}</div>
                ${loc.phone ? `<div class="muted small" style="margin-top:3px">📞 ${Aqua.esc(loc.phone)}</div>` : ''}
              </div>
              <span class="tag ok">متاح للحجز</span>
            </div>
            <div style="margin-top:16px">
              ${sch.length ? sch.map(s => `
                <div class="sch-item">
                  <div>
                    <div style="font-weight:700;color:#fff">${Aqua.esc(s.days)}</div>
                    <div class="muted" style="font-size:12px">${Aqua.esc(s.level_group || '')} ${s.coach_name ? '• ' + Aqua.esc(s.coach_name) : ''}</div>
                  </div>
                  <span class="tag">${Aqua.esc(s.time_text)}</span>
                </div>`).join('') : `<p class="muted small">سيتم إضافة المواعيد قريبًا.</p>`}
            </div>
          </div>`;
      }).join('') : `<div class="glass-card" style="padding:26px;text-align:center;color:var(--muted)">سيتم إضافة الفروع والمواعيد قريبًا من لوحة الإدارة.</div>`;

      // Coaches
      document.getElementById('coachesGrid').innerHTML = (data.coaches || []).length ? (data.coaches || []).map(c => {
        const initial = (c.full_name || 'ك').replace('كابتن', '').trim().charAt(0) || 'ك';
        return `
          <div class="glass-card interactive coach-card">
            <div class="coach-avatar">${Aqua.esc(initial)}</div>
            <div>
              <h3 style="margin:0 0 3px;font-size:16px">${Aqua.esc(c.full_name)}</h3>
              <div class="muted small">${Aqua.esc(c.personal_title || 'مدرب سباحة معتمد')}</div>
              ${c.coach_level ? `<span class="tag" style="margin-top:6px">تخصص: ${Aqua.esc(c.coach_level)}</span>` : ''}
            </div>
          </div>`;
      }).join('') : `<div class="glass-card" style="padding:26px;text-align:center;color:var(--muted);grid-column:1/-1">سيتم إضافة فريق المدربين قريبًا من لوحة الإدارة.</div>`;

      // Selects
      document.getElementById('regLocation').innerHTML = (data.locations || []).map(l =>
        `<option value="${l.id}">${Aqua.esc(l.name)}</option>`
      ).join('');
      document.getElementById('regPackage').innerHTML = allPackages.map(p =>
        `<option value="${p.id}">${Aqua.esc(p.name)} — ${p.price} ج.م</option>`
      ).join('');
    } catch (err) {
      document.getElementById('dbStatus').className = 'tag danger';
      document.getElementById('dbStatus').textContent = 'تعذر الاتصال بالخادم';
      document.getElementById('packagesGrid').innerHTML = `<div class="glass-card" style="padding:26px;text-align:center;color:#fda4af">تأكد من تشغيل الخادم (<code>node server/server.js</code>) ثم أعد تحميل الصفحة.</div>`;
    }
  }

  // Registration submit
  const form = document.getElementById('regForm');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = document.getElementById('regBtn');
    const alertBox = document.getElementById('regAlert');
    btn.disabled = true;
    btn.textContent = 'جاري إرسال الطلب…';
    alertBox.className = 'alert-box';

    const payload = Object.fromEntries(new FormData(form).entries());
    try {
      const resp = await api.post('/api/public/registrations', payload);
      alertBox.className = 'alert-box ok';
      alertBox.textContent = resp.message || 'تم استلام طلبك بنجاح!';
      Aqua.toast('تم حفظ طلبك بنجاح في قاعدة البيانات');
      form.reset();
    } catch (err) {
      alertBox.className = 'alert-box err';
      alertBox.textContent = err.message || 'تعذر إرسال الطلب';
    } finally {
      btn.disabled = false;
      btn.textContent = 'إرسال طلب الاشتراك ✓';
    }
  });

  Aqua.initReveal();
  loadOverview();
})();
