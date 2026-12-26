'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');

const {
  db,
  DB_PATH,
  ALL_PAGES,
  ROLE_DEFAULT_PERMS,
  ROLE_LABELS,
  hashPassword,
  verifyPassword,
  logActivity
} = require('./db');

const API_PORT = Number(process.env.AQUA_API_PORT || 4000);
const PUBLIC_PORT = Number(process.env.AQUA_PUBLIC_PORT || 4100);
const ADMIN_PORT = Number(process.env.AQUA_ADMIN_PORT || 4200);
const HOST = process.env.AQUA_HOST || '127.0.0.1';

const ROOT_DIR = path.resolve(__dirname, '..');
const SHARED_DIR = path.join(ROOT_DIR, 'shared');
const PUBLIC_SITE_DIR = path.join(ROOT_DIR, 'site-public');
const ADMIN_SITE_DIR = path.join(ROOT_DIR, 'site-admin');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function safeJsonParse(str, fallback) {
  try { return JSON.parse(str); } catch { return fallback; }
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function sanitizeUser(u) {
  if (!u) return null;
  const perms = safeJsonParse(u.permissions_json, ROLE_DEFAULT_PERMS[u.role] || []);
  return {
    id: u.id,
    username: u.username,
    email: u.email || '',
    full_name: u.full_name,
    role: u.role,
    role_label: ROLE_LABELS[u.role] || u.role,
    permissions: Array.isArray(perms) ? perms : [],
    personal_theme: u.personal_theme || 'ocean',
    personal_title: u.personal_title || '',
    personal_greeting: u.personal_greeting || '',
    coach_level: u.coach_level || '',
    hourly_rate: Number(u.hourly_rate || 0),
    hours_worked: Number(u.hours_worked || 0),
    phone: u.phone || '',
    active: Boolean(u.active),
    created_at: u.created_at
  };
}

function getSetting(key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, String(value ?? ''));
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', chunk => {
      total += chunk.length;
      if (total > 1024 * 1024) {
        reject(Object.assign(new Error('حجم البيانات كبير جدًا'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('صيغة JSON غير صالحة'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function setCors(req, res) {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function getAuthUser(req) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;
  const session = db.prepare(
    `SELECT s.token, s.expires_at, u.*
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND u.active = 1`
  ).get(token);
  if (!session) return null;
  if (new Date(session.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return { token: session.token, user: sanitizeUser(session) };
}

function requireAuth(req, res) {
  const auth = getAuthUser(req);
  if (!auth) {
    sendJson(res, 401, { error: 'يرجى تسجيل الدخول أولاً' });
    return null;
  }
  return auth;
}

function hasRole(user, roles) {
  return user && roles.includes(user.role);
}

function hasPerm(user, perm) {
  if (!user) return false;
  if (user.role === 'owner') return true;
  return user.permissions.includes(perm);
}

function requirePerm(req, res, perm) {
  const auth = requireAuth(req, res);
  if (!auth) return null;
  if (!hasPerm(auth.user, perm)) {
    sendJson(res, 403, { error: 'ليست لديك صلاحية للوصول إلى هذا القسم' });
    return null;
  }
  return auth;
}

async function sendTelegramNotification(text) {
  const token = getSetting('telegram_bot_token', '').trim();
  const chatId = getSetting('telegram_chat_id', '').trim();
  if (!token || !chatId || typeof fetch !== 'function') return false;
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text })
    });
    return resp.ok;
  } catch {
    return false;
  }
}

function formatPackage(row) {
  return {
    ...row,
    features: safeJsonParse(row.features_json, []),
    featured: Boolean(row.featured),
    active: Boolean(row.active)
  };
}

function getSwimmerFull(swimmerId) {
  return db.prepare(`
    SELECT s.*,
           l.name AS location_name, l.address AS location_address, l.pool_type AS location_pool,
           p.name AS package_name, p.kind AS package_kind, p.price AS package_price, p.sessions AS package_sessions,
           c.full_name AS coach_name, c.phone AS coach_phone, c.coach_level AS coach_specialty, c.personal_title AS coach_title,
           u.username AS portal_username
    FROM swimmers s
    LEFT JOIN locations l ON l.id = s.location_id
    LEFT JOIN packages p ON p.id = s.package_id
    LEFT JOIN users c ON c.id = s.coach_id
    LEFT JOIN users u ON u.id = s.user_id
    WHERE s.id = ?
  `).get(swimmerId);
}

function createPortalUserForSwimmer(swimmer, usernameInput, passwordInput) {
  const baseUser = String(usernameInput || `sw_${swimmer.id}`)
    .trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  if (!baseUser || baseUser.length < 3) {
    throw Object.assign(new Error('اسم المستخدم يجب أن يكون 3 أحرف إنجليزية على الأقل'), { status: 400 });
  }
  const pass = String(passwordInput || 'swim1234');
  if (pass.length < 4) {
    throw Object.assign(new Error('كلمة المرور يجب أن تكون 4 أحرف على الأقل'), { status: 400 });
  }
  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(baseUser);
  if (exists) {
    throw Object.assign(new Error('اسم المستخدم مستخدم بالفعل'), { status: 409 });
  }
  const info = db.prepare(`
    INSERT INTO users
      (username, password_hash, full_name, role, permissions_json, personal_theme, personal_title, personal_greeting, phone)
    VALUES (?, ?, ?, 'swimmer', ?, 'azure', ?, ?, ?)
  `).run(
    baseUser,
    hashPassword(pass),
    swimmer.full_name,
    JSON.stringify(ROLE_DEFAULT_PERMS.swimmer),
    `سباح — ${swimmer.level}`,
    `أهلاً يا ${swimmer.full_name.split(' ')[0]}! دي مساحتك الخاصة لمتابعة تقدمك خطوة بخطوة`,
    swimmer.phone || ''
  );
  db.prepare('UPDATE swimmers SET user_id = ? WHERE id = ?').run(info.lastInsertRowid, swimmer.id);
  return { userId: Number(info.lastInsertRowid), username: baseUser };
}

function recomputeSwimmerSessions(swimmerId) {
  const count = db.prepare(
    'SELECT COUNT(*) AS c FROM attendance WHERE swimmer_id = ? AND present = 1'
  ).get(swimmerId).c;
  const swimmer = db.prepare('SELECT sessions_total, status FROM swimmers WHERE id = ?').get(swimmerId);
  if (!swimmer) return;
  let newStatus = swimmer.status;
  if (swimmer.status !== 'paused') {
    newStatus = count >= swimmer.sessions_total ? 'completed' : 'active';
  }
  db.prepare('UPDATE swimmers SET sessions_used = ?, status = ? WHERE id = ?').run(count, newStatus, swimmerId);
}

async function handleApi(req, res, urlObj) {
  const method = req.method;
  const pathname = urlObj.pathname;

  // Health
  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      service: 'Aqua Motion API',
      db: path.basename(DB_PATH),
      time: new Date().toISOString()
    });
  }

  // Public overview
  if (method === 'GET' && pathname === '/api/public/overview') {
    const locations = db.prepare('SELECT * FROM locations WHERE active = 1 ORDER BY id').all();
    const packages = db.prepare('SELECT * FROM packages WHERE active = 1 ORDER BY kind, price').all().map(formatPackage);
    const schedules = db.prepare(`
      SELECT sc.*, l.name AS location_name
      FROM schedules sc
      JOIN locations l ON l.id = sc.location_id
      ORDER BY sc.location_id, sc.id
    `).all();
    const coaches = db.prepare(`
      SELECT id, full_name, personal_title, coach_level, personal_theme
      FROM users WHERE role = 'coach' AND active = 1 ORDER BY id
    `).all();
    const totalSwimmers = db.prepare('SELECT COUNT(*) AS c FROM swimmers').get().c;
    const totalSessionsLogged = db.prepare('SELECT COUNT(*) AS c FROM attendance WHERE present = 1').get().c;

    return sendJson(res, 200, {
      academy: {
        name: getSetting('academy_name', 'Aqua Motion Swim Academy'),
        tagline: getSetting('academy_tagline', 'Swim Beyond Your Limits'),
        phone: getSetting('academy_phone', '0100-000-0000'),
        email: getSetting('academy_email', 'hello@aquamotion.eg'),
        hours: getSetting('academy_hours', 'يوميًا من 9 صباحًا حتى 10 مساءً')
      },
      stats: {
        swimmers: totalSwimmers + 440,
        coaches: coaches.length,
        branches: locations.length,
        sessions_logged: totalSessionsLogged + 1200
      },
      locations,
      packages,
      schedules,
      coaches
    });
  }

  // Public registration submission
  if (method === 'POST' && pathname === '/api/public/registrations') {
    const body = await parseBody(req);
    const name = String(body.name || '').trim();
    const age = body.age ? Number(body.age) : null;
    const phone = String(body.phone || '').trim();
    const level = String(body.level || '').trim();
    const locationId = Number(body.location_id);
    const packageId = Number(body.package_id);
    const preferredTime = String(body.preferred_time || '').trim();
    const notes = String(body.notes || '').trim();

    if (name.length < 2 || name.length > 80) {
      return sendJson(res, 400, { error: 'يرجى إدخال اسم صحيح (من 2 إلى 80 حرفًا)' });
    }
    if (!/^01[0125][0-9]{8}$/.test(phone)) {
      return sendJson(res, 400, { error: 'يرجى إدخال رقم موبايل مصري صحيح (01xxxxxxxxx)' });
    }
    if (!level) {
      return sendJson(res, 400, { error: 'يرجى اختيار المستوى' });
    }
    const loc = db.prepare('SELECT id, name FROM locations WHERE id = ?').get(locationId);
    const pkg = db.prepare('SELECT id, name, price FROM packages WHERE id = ?').get(packageId);
    if (!loc || !pkg) {
      return sendJson(res, 400, { error: 'يرجى اختيار فرع وباقة صحيحين' });
    }

    const result = db.prepare(`
      INSERT INTO registrations (name, age, phone, level, location_id, package_id, preferred_time, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(name, age, phone, level, locationId, packageId, preferredTime, notes);

    logActivity(name, 'visitor', `طلب اشتراك جديد: ${name} — ${pkg.name} (${loc.name})`);
    sendTelegramNotification(
      `طلب اشتراك جديد في Aqua Motion\nالاسم: ${name}\nالمستوى: ${level}\nالموبايل: ${phone}\nالفرع: ${loc.name}\nالباقة: ${pkg.name} (${pkg.price} ج)`
    ).catch(() => {});

    return sendJson(res, 201, {
      id: Number(result.lastInsertRowid),
      message: `تم استلام طلبك بنجاح يا ${name}! سيتواصل معك فريق الأكاديمية قريبًا.`
    });
  }

  // Auth: Login
  if (method === 'POST' && pathname === '/api/auth/login') {
    const body = await parseBody(req);
    const identifier = String(body.username || body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!identifier || !password) {
      return sendJson(res, 400, { error: 'يرجى إدخال اسم المستخدم وكلمة المرور' });
    }
    const userRow = db.prepare(
      'SELECT * FROM users WHERE (lower(username) = ? OR lower(email) = ?) AND active = 1'
    ).get(identifier, identifier);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      return sendJson(res, 401, { error: 'بيانات الدخول غير صحيحة' });
    }
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
      token, userRow.id, expiresAt
    );
    const user = sanitizeUser(userRow);
    logActivity(user.full_name, user.role, `تسجيل دخول (${user.username})`);
    return sendJson(res, 200, { token, user });
  }

  // Auth: Logout
  if (method === 'POST' && pathname === '/api/auth/logout') {
    const auth = getAuthUser(req);
    if (auth) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(auth.token);
    }
    return sendJson(res, 200, { ok: true });
  }

  // Auth: Me
  if (method === 'GET' && pathname === '/api/auth/me') {
    const auth = requireAuth(req, res);
    if (!auth) return;
    return sendJson(res, 200, { user: auth.user });
  }

  // Auth: Personal customization (every person can customize their own blue shade & greeting)
  if (method === 'PATCH' && pathname === '/api/auth/me/preferences') {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const body = await parseBody(req);
    const allowedThemes = ['sapphire', 'azure', 'cerulean', 'cobalt', 'deep', 'mist', 'ocean'];
    const theme = allowedThemes.includes(body.personal_theme) ? body.personal_theme : auth.user.personal_theme;
    const greeting = typeof body.personal_greeting === 'string'
      ? body.personal_greeting.trim().slice(0, 140)
      : auth.user.personal_greeting;
    db.prepare('UPDATE users SET personal_theme = ?, personal_greeting = ? WHERE id = ?')
      .run(theme, greeting, auth.user.id);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(auth.user.id);
    return sendJson(res, 200, { user: sanitizeUser(updated) });
  }

  // ============ SWIMMER PERSONAL PORTAL (Site 1) ============
  if (method === 'GET' && pathname === '/api/portal/me') {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const swRow = db.prepare('SELECT id FROM swimmers WHERE user_id = ?').get(auth.user.id);
    const packages = db.prepare('SELECT * FROM packages WHERE active = 1 ORDER BY kind, price').all().map(formatPackage);
    if (!swRow) {
      return sendJson(res, 200, {
        user: auth.user,
        swimmer: null,
        attendance: [],
        evaluations: [],
        payments: [],
        schedules: [],
        renewals: [],
        packages
      });
    }
    const swimmer = getSwimmerFull(swRow.id);
    const attendance = db.prepare(`
      SELECT a.*, c.full_name AS coach_name
      FROM attendance a
      LEFT JOIN users c ON c.id = a.coach_id
      WHERE a.swimmer_id = ?
      ORDER BY a.session_date DESC LIMIT 20
    `).all(swRow.id);
    const evaluations = db.prepare(`
      SELECT e.*, c.full_name AS coach_name, c.personal_title AS coach_title
      FROM evaluations e
      LEFT JOIN users c ON c.id = e.coach_id
      WHERE e.swimmer_id = ?
      ORDER BY e.created_at DESC LIMIT 20
    `).all(swRow.id);
    const payments = db.prepare(`
      SELECT * FROM payments WHERE swimmer_id = ? ORDER BY payment_date DESC, id DESC LIMIT 20
    `).all(swRow.id);
    const schedules = swimmer.location_id
      ? db.prepare('SELECT * FROM schedules WHERE location_id = ? ORDER BY id').all(swimmer.location_id)
      : [];
    const renewals = db.prepare(`
      SELECT r.*, p.name AS package_name, p.price AS package_price
      FROM renewal_requests r
      JOIN packages p ON p.id = r.package_id
      WHERE r.swimmer_id = ?
      ORDER BY r.created_at DESC LIMIT 10
    `).all(swRow.id);

    return sendJson(res, 200, {
      user: auth.user,
      swimmer,
      attendance,
      evaluations,
      payments,
      schedules,
      renewals,
      packages
    });
  }

  if (method === 'PATCH' && pathname === '/api/portal/goal') {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const sw = db.prepare('SELECT id FROM swimmers WHERE user_id = ?').get(auth.user.id);
    if (!sw) return sendJson(res, 404, { error: 'لا يوجد ملف سباح مربوط بهذا الحساب' });
    const body = await parseBody(req);
    const goal = String(body.personal_goal || '').trim().slice(0, 180);
    db.prepare('UPDATE swimmers SET personal_goal = ? WHERE id = ?').run(goal, sw.id);
    logActivity(auth.user.full_name, auth.user.role, 'تحديث الهدف الشخصي للسباح');
    return sendJson(res, 200, { ok: true, personal_goal: goal });
  }

  if (method === 'POST' && pathname === '/api/portal/renewals') {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const sw = db.prepare('SELECT id, full_name FROM swimmers WHERE user_id = ?').get(auth.user.id);
    if (!sw) return sendJson(res, 404, { error: 'لا يوجد ملف سباح مربوط بهذا الحساب' });
    const body = await parseBody(req);
    const packageId = Number(body.package_id);
    const pkg = db.prepare('SELECT * FROM packages WHERE id = ?').get(packageId);
    if (!pkg) return sendJson(res, 400, { error: 'الباقة المختارة غير صحيحة' });
    const note = String(body.note || '').trim().slice(0, 200);
    const info = db.prepare(
      'INSERT INTO renewal_requests (swimmer_id, package_id, note) VALUES (?, ?, ?)'
    ).run(sw.id, packageId, note);
    logActivity(sw.full_name, 'swimmer', `طلب تجديد باقة: ${pkg.name}`);
    sendTelegramNotification(`طلب تجديد باقة\nالسباح: ${sw.full_name}\nالباقة: ${pkg.name} (${pkg.price} ج)\nملاحظة: ${note || '—'}`).catch(() => {});
    return sendJson(res, 201, { id: Number(info.lastInsertRowid), message: 'تم إرسال طلب التجديد لإدارة الأكاديمية بنجاح' });
  }

  // ============ MANAGEMENT & PERSONALIZED STAFF API (Site 2) ============

  // Role-tailored dashboard
  if (method === 'GET' && pathname === '/api/admin/dashboard') {
    const auth = requirePerm(req, res, 'dashboard');
    if (!auth) return;
    const u = auth.user;
    const today = todayStr();

    const pendingRegs = db.prepare("SELECT COUNT(*) AS c FROM registrations WHERE status = 'pending'").get().c;
    const pendingRenewals = db.prepare("SELECT COUNT(*) AS c FROM renewal_requests WHERE status = 'pending'").get().c;
    const totalRevenue = db.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM payments').get().s;
    const totalPaidCoaches = db.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM coach_payouts').get().s;

    const coaches = db.prepare("SELECT * FROM users WHERE role = 'coach' AND active = 1 ORDER BY id").all().map(c => {
      const myCount = db.prepare("SELECT COUNT(*) AS c FROM swimmers WHERE coach_id = ? AND status = 'active'").get(c.id).c;
      const due = Number(c.hourly_rate || 0) * Number(c.hours_worked || 0);
      return { ...sanitizeUser(c), swimmer_count: myCount, due_amount: due };
    });
    const totalCoachesDue = coaches.reduce((s, c) => s + c.due_amount, 0);

    // Coach personalized data slice
    const isCoachOnly = u.role === 'coach';
    const swimmersCount = isCoachOnly
      ? db.prepare('SELECT COUNT(*) AS c FROM swimmers WHERE coach_id = ?').get(u.id).c
      : db.prepare('SELECT COUNT(*) AS c FROM swimmers').get().c;
    const activeSwimmers = isCoachOnly
      ? db.prepare("SELECT COUNT(*) AS c FROM swimmers WHERE coach_id = ? AND status = 'active'").get(u.id).c
      : db.prepare("SELECT COUNT(*) AS c FROM swimmers WHERE status = 'active'").get().c;
    const todayPresent = isCoachOnly
      ? db.prepare(`
          SELECT COUNT(*) AS c FROM attendance a
          JOIN swimmers s ON s.id = a.swimmer_id
          WHERE s.coach_id = ? AND a.session_date = ? AND a.present = 1
        `).get(u.id, today).c
      : db.prepare('SELECT COUNT(*) AS c FROM attendance WHERE session_date = ? AND present = 1').get(today).c;

    // 7-day attendance trend for calm SVG chart
    const attendanceTrend = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const count = isCoachOnly
        ? db.prepare(`
            SELECT COUNT(*) AS c FROM attendance a
            JOIN swimmers s ON s.id = a.swimmer_id
            WHERE s.coach_id = ? AND a.session_date = ? AND a.present = 1
          `).get(u.id, key).c
        : db.prepare('SELECT COUNT(*) AS c FROM attendance WHERE session_date = ? AND present = 1').get(key).c;
      attendanceTrend.push({ date: key, label: d.toLocaleDateString('ar-EG', { weekday: 'short' }), count });
    }

    // Branch breakdown
    const branchStats = db.prepare(`
      SELECT l.id, l.name, COUNT(s.id) AS swimmers_count
      FROM locations l
      LEFT JOIN swimmers s ON s.location_id = l.id
      WHERE l.active = 1
      GROUP BY l.id ORDER BY l.id
    `).all();

    // Financial series (payments by method)
    const paymentMethods = db.prepare(`
      SELECT method, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
      FROM payments GROUP BY method
    `).all();

    // Recent personal evaluations (for coach) or recent logs (for owner/admin)
    const recentLogs = hasRole(u, ['owner', 'admin'])
      ? db.prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT 8').all()
      : [];

    const mySwimmers = isCoachOnly
      ? db.prepare(`
          SELECT s.*, l.name AS location_name, p.name AS package_name
          FROM swimmers s
          LEFT JOIN locations l ON l.id = s.location_id
          LEFT JOIN packages p ON p.id = s.package_id
          WHERE s.coach_id = ?
          ORDER BY s.id DESC
        `).all(u.id)
      : [];

    return sendJson(res, 200, {
      user: u,
      today,
      badges: {
        pending_registrations: pendingRegs,
        pending_renewals: pendingRenewals
      },
      summary: {
        total_swimmers: swimmersCount,
        active_swimmers: activeSwimmers,
        today_present: todayPresent,
        pending_registrations: pendingRegs,
        pending_renewals: pendingRenewals,
        total_revenue: hasRole(u, ['owner', 'accountant']) ? totalRevenue : null,
        total_coaches_due: hasRole(u, ['owner', 'accountant']) ? totalCoachesDue : null,
        total_paid_coaches: hasRole(u, ['owner', 'accountant']) ? totalPaidCoaches : null,
        net_balance: hasRole(u, ['owner', 'accountant']) ? (totalRevenue - totalPaidCoaches) : null,
        my_hours: isCoachOnly ? u.hours_worked : null,
        my_rate: isCoachOnly ? u.hourly_rate : null,
        my_due: isCoachOnly ? u.hours_worked * u.hourly_rate : null
      },
      attendance_trend: attendanceTrend,
      branch_stats: branchStats,
      payment_methods: hasRole(u, ['owner', 'accountant']) ? paymentMethods : [],
      coaches: hasRole(u, ['owner', 'admin', 'accountant']) ? coaches : [],
      my_swimmers: mySwimmers,
      recent_logs: recentLogs
    });
  }

  // Registrations queue
  if (method === 'GET' && pathname === '/api/admin/registrations') {
    const auth = requirePerm(req, res, 'requests');
    if (!auth) return;
    const rows = db.prepare(`
      SELECT r.*, l.name AS location_name, p.name AS package_name, p.price AS package_price, p.sessions AS package_sessions
      FROM registrations r
      JOIN locations l ON l.id = r.location_id
      JOIN packages p ON p.id = r.package_id
      ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.id DESC
    `).all();
    return sendJson(res, 200, { registrations: rows });
  }

  const regApproveMatch = pathname.match(/^\/api\/admin\/registrations\/(\d+)\/approve$/);
  if (method === 'POST' && regApproveMatch) {
    const auth = requirePerm(req, res, 'requests');
    if (!auth) return;
    const id = Number(regApproveMatch[1]);
    const reg = db.prepare(`
      SELECT r.*, p.sessions AS pkg_sessions, p.price AS pkg_price, p.name AS pkg_name
      FROM registrations r JOIN packages p ON p.id = r.package_id WHERE r.id = ?
    `).get(id);
    if (!reg) return sendJson(res, 404, { error: 'الطلب غير موجود' });
    if (reg.status === 'approved') return sendJson(res, 400, { error: 'الطلب مقبول بالفعل' });

    const body = await parseBody(req);
    let coachId = body.coach_id ? Number(body.coach_id) : null;
    if (!coachId) {
      const autoCoach = db.prepare(
        "SELECT id FROM users WHERE role = 'coach' AND active = 1 ORDER BY (coach_level = ?) DESC, id ASC LIMIT 1"
      ).get(reg.level);
      coachId = autoCoach ? autoCoach.id : null;
    }

    const swRes = db.prepare(`
      INSERT INTO swimmers (full_name, age, phone, level, location_id, package_id, coach_id, sessions_total, preferred_time, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
    `).run(reg.name, reg.age, reg.phone, reg.level, reg.location_id, reg.package_id, coachId, reg.pkg_sessions, reg.preferred_time);
    const swimmerId = Number(swRes.lastInsertRowid);

    db.prepare("UPDATE registrations SET status = 'approved', swimmer_id = ? WHERE id = ?").run(swimmerId, id);

    if (body.record_payment !== false && reg.pkg_price > 0) {
      db.prepare(`
        INSERT INTO payments (swimmer_id, swimmer_name, amount, method, note, recorded_by)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(swimmerId, reg.name, reg.pkg_price, String(body.payment_method || 'نقدي'), `تفعيل ${reg.pkg_name}`, auth.user.full_name);
    }

    let portalAccount = null;
    if (body.create_portal_account) {
      const sw = db.prepare('SELECT * FROM swimmers WHERE id = ?').get(swimmerId);
      portalAccount = createPortalUserForSwimmer(sw, body.portal_username || `sw${swimmerId}`, body.portal_password || 'swim1234');
    }

    logActivity(auth.user.full_name, auth.user.role, `قبول وتسكين السباح ${reg.name} (${reg.pkg_name})`);
    return sendJson(res, 200, { ok: true, swimmer_id: swimmerId, portal_account: portalAccount });
  }

  const regRejectMatch = pathname.match(/^\/api\/admin\/registrations\/(\d+)\/reject$/);
  if (method === 'POST' && regRejectMatch) {
    const auth = requirePerm(req, res, 'requests');
    if (!auth) return;
    const id = Number(regRejectMatch[1]);
    const reg = db.prepare('SELECT * FROM registrations WHERE id = ?').get(id);
    if (!reg) return sendJson(res, 404, { error: 'الطلب غير موجود' });
    db.prepare("UPDATE registrations SET status = 'rejected' WHERE id = ?").run(id);
    logActivity(auth.user.full_name, auth.user.role, `رفض/أرشفة طلب ${reg.name}`);
    return sendJson(res, 200, { ok: true });
  }

  // Renewal requests
  if (method === 'GET' && pathname === '/api/admin/renewals') {
    const auth = requirePerm(req, res, 'renewals');
    if (!auth) return;
    const rows = db.prepare(`
      SELECT rr.*, s.full_name AS swimmer_name, s.phone AS swimmer_phone, s.level,
             p.name AS package_name, p.price AS package_price, p.sessions AS package_sessions
      FROM renewal_requests rr
      JOIN swimmers s ON s.id = rr.swimmer_id
      JOIN packages p ON p.id = rr.package_id
      ORDER BY CASE rr.status WHEN 'pending' THEN 0 ELSE 1 END, rr.id DESC
    `).all();
    return sendJson(res, 200, { renewals: rows });
  }

  const renApproveMatch = pathname.match(/^\/api\/admin\/renewals\/(\d+)\/approve$/);
  if (method === 'POST' && renApproveMatch) {
    const auth = requirePerm(req, res, 'renewals');
    if (!auth) return;
    const id = Number(renApproveMatch[1]);
    const rr = db.prepare(`
      SELECT rr.*, s.full_name AS swimmer_name, s.sessions_total, p.name AS pkg_name, p.price AS pkg_price, p.sessions AS pkg_sessions
      FROM renewal_requests rr
      JOIN swimmers s ON s.id = rr.swimmer_id
      JOIN packages p ON p.id = rr.package_id
      WHERE rr.id = ?
    `).get(id);
    if (!rr) return sendJson(res, 404, { error: 'طلب التجديد غير موجود' });
    if (rr.status === 'approved') return sendJson(res, 400, { error: 'تم اعتماد الطلب بالفعل' });

    const body = await parseBody(req);
    db.prepare("UPDATE swimmers SET package_id = ?, sessions_total = sessions_total + ?, status = 'active' WHERE id = ?")
      .run(rr.package_id, rr.pkg_sessions, rr.swimmer_id);
    db.prepare("UPDATE renewal_requests SET status = 'approved' WHERE id = ?").run(id);
    db.prepare(`
      INSERT INTO payments (swimmer_id, swimmer_name, amount, method, note, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(rr.swimmer_id, rr.swimmer_name, rr.pkg_price, String(body.payment_method || 'نقدي'), `تجديد ${rr.pkg_name}`, auth.user.full_name);

    logActivity(auth.user.full_name, auth.user.role, `تجديد باقة ${rr.swimmer_name} (${rr.pkg_name})`);
    return sendJson(res, 200, { ok: true });
  }

  const renRejectMatch = pathname.match(/^\/api\/admin\/renewals\/(\d+)\/reject$/);
  if (method === 'POST' && renRejectMatch) {
    const auth = requirePerm(req, res, 'renewals');
    if (!auth) return;
    const id = Number(renRejectMatch[1]);
    db.prepare("UPDATE renewal_requests SET status = 'rejected' WHERE id = ?").run(id);
    logActivity(auth.user.full_name, auth.user.role, `رفض طلب تجديد رقم #${id}`);
    return sendJson(res, 200, { ok: true });
  }

  // Swimmers (coach sees ONLY their own swimmers!)
  if (method === 'GET' && pathname === '/api/admin/swimmers') {
    const auth = requirePerm(req, res, 'swimmers');
    if (!auth) return;
    const isCoachOnly = auth.user.role === 'coach';
    const sql = `
      SELECT s.*,
             l.name AS location_name,
             p.name AS package_name,
             c.full_name AS coach_name,
             u.username AS portal_username
      FROM swimmers s
      LEFT JOIN locations l ON l.id = s.location_id
      LEFT JOIN packages p ON p.id = s.package_id
      LEFT JOIN users c ON c.id = s.coach_id
      LEFT JOIN users u ON u.id = s.user_id
      ${isCoachOnly ? 'WHERE s.coach_id = ?' : ''}
      ORDER BY s.id DESC
    `;
    const swimmers = isCoachOnly ? db.prepare(sql).all(auth.user.id) : db.prepare(sql).all();
    const coaches = db.prepare("SELECT id, full_name, coach_level FROM users WHERE role = 'coach' AND active = 1 ORDER BY id").all();
    const locations = db.prepare('SELECT id, name FROM locations WHERE active = 1 ORDER BY id').all();
    const packages = db.prepare('SELECT id, name, sessions, price FROM packages WHERE active = 1 ORDER BY price').all();
    return sendJson(res, 200, { swimmers, coaches, locations, packages });
  }

  if (method === 'POST' && pathname === '/api/admin/swimmers') {
    const auth = requirePerm(req, res, 'swimmers');
    if (!auth) return;
    if (!hasRole(auth.user, ['owner', 'admin'])) {
      return sendJson(res, 403, { error: 'إضافة السباحين متاحة للإدارة فقط' });
    }
    const body = await parseBody(req);
    const fullName = String(body.full_name || '').trim();
    const phone = String(body.phone || '').trim();
    const level = String(body.level || 'مبتدئ 1').trim();
    const age = body.age ? Number(body.age) : null;
    const locationId = body.location_id ? Number(body.location_id) : null;
    const packageId = body.package_id ? Number(body.package_id) : null;
    const coachId = body.coach_id ? Number(body.coach_id) : null;
    const pkg = packageId ? db.prepare('SELECT sessions FROM packages WHERE id = ?').get(packageId) : null;
    const sessionsTotal = Number(body.sessions_total || (pkg ? pkg.sessions : 8));
    if (!fullName || !phone) return sendJson(res, 400, { error: 'الاسم ورقم الموبايل مطلوبان' });

    const info = db.prepare(`
      INSERT INTO swimmers (full_name, age, phone, level, location_id, package_id, coach_id, sessions_total, preferred_time, personal_goal)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(fullName, age, phone, level, locationId, packageId, coachId, sessionsTotal, String(body.preferred_time || ''), String(body.personal_goal || ''));
    const swimmerId = Number(info.lastInsertRowid);

    let portalAccount = null;
    if (body.create_portal_account) {
      const sw = db.prepare('SELECT * FROM swimmers WHERE id = ?').get(swimmerId);
      portalAccount = createPortalUserForSwimmer(sw, body.portal_username || `sw${swimmerId}`, body.portal_password || 'swim1234');
    }

    logActivity(auth.user.full_name, auth.user.role, `إضافة السباح ${fullName} (${level})`);
    return sendJson(res, 201, { swimmer: getSwimmerFull(swimmerId), portal_account: portalAccount });
  }

  const swMatch = pathname.match(/^\/api\/admin\/swimmers\/(\d+)$/);
  if (swMatch && method === 'PATCH') {
    const auth = requirePerm(req, res, 'swimmers');
    if (!auth) return;
    if (!hasRole(auth.user, ['owner', 'admin'])) {
      return sendJson(res, 403, { error: 'تعديل بيانات السباحين متاح للإدارة فقط' });
    }
    const id = Number(swMatch[1]);
    const sw = db.prepare('SELECT * FROM swimmers WHERE id = ?').get(id);
    if (!sw) return sendJson(res, 404, { error: 'السباح غير موجود' });
    const body = await parseBody(req);
    const status = ['active', 'paused', 'completed'].includes(body.status) ? body.status : sw.status;
    db.prepare(`
      UPDATE swimmers
      SET full_name = ?, age = ?, phone = ?, level = ?, location_id = ?, package_id = ?,
          coach_id = ?, sessions_total = ?, status = ?, personal_goal = ?
      WHERE id = ?
    `).run(
      String(body.full_name ?? sw.full_name).trim(),
      body.age !== undefined ? (body.age ? Number(body.age) : null) : sw.age,
      String(body.phone ?? sw.phone).trim(),
      String(body.level ?? sw.level).trim(),
      body.location_id !== undefined ? (body.location_id ? Number(body.location_id) : null) : sw.location_id,
      body.package_id !== undefined ? (body.package_id ? Number(body.package_id) : null) : sw.package_id,
      body.coach_id !== undefined ? (body.coach_id ? Number(body.coach_id) : null) : sw.coach_id,
      body.sessions_total !== undefined ? Math.max(1, Number(body.sessions_total)) : sw.sessions_total,
      status,
      String(body.personal_goal ?? sw.personal_goal ?? '').trim(),
      id
    );
    logActivity(auth.user.full_name, auth.user.role, `تعديل بيانات السباح ${body.full_name || sw.full_name}`);
    return sendJson(res, 200, { swimmer: getSwimmerFull(id) });
  }

  if (swMatch && method === 'DELETE') {
    const auth = requirePerm(req, res, 'swimmers');
    if (!auth) return;
    if (!hasRole(auth.user, ['owner', 'admin'])) {
      return sendJson(res, 403, { error: 'حذف السباحين متاح للإدارة فقط' });
    }
    const id = Number(swMatch[1]);
    const sw = db.prepare('SELECT full_name FROM swimmers WHERE id = ?').get(id);
    if (!sw) return sendJson(res, 404, { error: 'السباح غير موجود' });
    db.prepare('DELETE FROM swimmers WHERE id = ?').run(id);
    logActivity(auth.user.full_name, auth.user.role, `حذف السباح ${sw.full_name}`);
    return sendJson(res, 200, { ok: true });
  }

  const swPortalMatch = pathname.match(/^\/api\/admin\/swimmers\/(\d+)\/portal-account$/);
  if (swPortalMatch && method === 'POST') {
    const auth = requirePerm(req, res, 'swimmers');
    if (!auth) return;
    if (!hasRole(auth.user, ['owner', 'admin'])) {
      return sendJson(res, 403, { error: 'إنشاء حسابات السباحين متاح للإدارة فقط' });
    }
    const id = Number(swPortalMatch[1]);
    const sw = db.prepare('SELECT * FROM swimmers WHERE id = ?').get(id);
    if (!sw) return sendJson(res, 404, { error: 'السباح غير موجود' });
    if (sw.user_id) return sendJson(res, 400, { error: 'السباح لديه حساب بوابة بالفعل' });
    const body = await parseBody(req);
    const created = createPortalUserForSwimmer(sw, body.username, body.password);
    logActivity(auth.user.full_name, auth.user.role, `إنشاء حساب بوابة للسباح ${sw.full_name} (${created.username})`);
    return sendJson(res, 201, { ok: true, ...created });
  }

  // Coaches
  if (method === 'GET' && pathname === '/api/admin/coaches') {
    const auth = requirePerm(req, res, 'coaches');
    if (!auth) return;
    const rows = db.prepare("SELECT * FROM users WHERE role = 'coach' ORDER BY id").all().map(c => {
      const mySwimmers = db.prepare(
        'SELECT id, full_name, level, status FROM swimmers WHERE coach_id = ? ORDER BY id DESC'
      ).all(c.id);
      return {
        ...sanitizeUser(c),
        swimmers: mySwimmers,
        swimmer_count: mySwimmers.length,
        active_count: mySwimmers.filter(s => s.status === 'active').length,
        due_amount: Number(c.hourly_rate || 0) * Number(c.hours_worked || 0)
      };
    });
    return sendJson(res, 200, { coaches: rows });
  }

  const coachMatch = pathname.match(/^\/api\/admin\/coaches\/(\d+)$/);
  if (coachMatch && method === 'PATCH') {
    const auth = requirePerm(req, res, 'coaches');
    if (!auth) return;
    if (!hasRole(auth.user, ['owner', 'admin', 'accountant'])) {
      return sendJson(res, 403, { error: 'غير مصرح بالتعديل' });
    }
    const id = Number(coachMatch[1]);
    const c = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'coach'").get(id);
    if (!c) return sendJson(res, 404, { error: 'المدرب غير موجود' });
    const body = await parseBody(req);
    db.prepare('UPDATE users SET coach_level = ?, hourly_rate = ?, hours_worked = ? WHERE id = ?').run(
      String(body.coach_level ?? c.coach_level),
      Math.max(0, Number(body.hourly_rate ?? c.hourly_rate)),
      Math.max(0, Number(body.hours_worked ?? c.hours_worked)),
      id
    );
    logActivity(auth.user.full_name, auth.user.role, `تحديث بيانات وساعات ${c.full_name}`);
    return sendJson(res, 200, { ok: true });
  }

  const coachHoursMatch = pathname.match(/^\/api\/admin\/coaches\/(\d+)\/hours$/);
  if (coachHoursMatch && method === 'POST') {
    const auth = requirePerm(req, res, 'coaches');
    if (!auth) return;
    if (!hasRole(auth.user, ['owner', 'admin', 'accountant'])) {
      return sendJson(res, 403, { error: 'غير مصرح بالتعديل' });
    }
    const id = Number(coachHoursMatch[1]);
    const body = await parseBody(req);
    const delta = Number(body.delta || 1);
    const c = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'coach'").get(id);
    if (!c) return sendJson(res, 404, { error: 'المدرب غير موجود' });
    const next = Math.max(0, Number(c.hours_worked || 0) + delta);
    db.prepare('UPDATE users SET hours_worked = ? WHERE id = ?').run(next, id);
    logActivity(auth.user.full_name, auth.user.role, `إضافة ${delta} ساعة تدريبية لـ ${c.full_name}`);
    return sendJson(res, 200, { ok: true, hours_worked: next });
  }

  // Attendance
  if (method === 'GET' && pathname === '/api/admin/attendance') {
    const auth = requirePerm(req, res, 'attendance');
    if (!auth) return;
    const date = urlObj.searchParams.get('date') || todayStr();
    const isCoachOnly = auth.user.role === 'coach';
    const sql = `
      SELECT s.id, s.full_name, s.level, s.sessions_used, s.sessions_total, s.coach_id,
             c.full_name AS coach_name, l.name AS location_name,
             a.present, a.note AS attendance_note
      FROM swimmers s
      LEFT JOIN users c ON c.id = s.coach_id
      LEFT JOIN locations l ON l.id = s.location_id
      LEFT JOIN attendance a ON a.swimmer_id = s.id AND a.session_date = ?
      WHERE s.status IN ('active', 'completed')
      ${isCoachOnly ? 'AND s.coach_id = ?' : ''}
      ORDER BY s.full_name
    `;
    const rows = isCoachOnly ? db.prepare(sql).all(date, auth.user.id) : db.prepare(sql).all(date);
    return sendJson(res, 200, { date, swimmers: rows });
  }

  if (method === 'POST' && pathname === '/api/admin/attendance') {
    const auth = requirePerm(req, res, 'attendance');
    if (!auth) return;
    const body = await parseBody(req);
    const date = String(body.date || todayStr());
    const records = Array.isArray(body.records) ? body.records : [];
    const isCoachOnly = auth.user.role === 'coach';

    for (const r of records) {
      const sw = db.prepare('SELECT id, coach_id FROM swimmers WHERE id = ?').get(Number(r.swimmer_id));
      if (!sw) continue;
      if (isCoachOnly && sw.coach_id !== auth.user.id) continue;
      const present = r.present ? 1 : 0;
      const note = String(r.note || '').trim().slice(0, 180);
      if (present) {
        db.prepare(`
          INSERT INTO attendance (swimmer_id, coach_id, session_date, present, note)
          VALUES (?, ?, ?, 1, ?)
          ON CONFLICT(swimmer_id, session_date)
          DO UPDATE SET present = 1, note = excluded.note, coach_id = excluded.coach_id
        `).run(sw.id, sw.coach_id || auth.user.id, date, note);
      } else {
        db.prepare('DELETE FROM attendance WHERE swimmer_id = ? AND session_date = ?').run(sw.id, date);
      }
      recomputeSwimmerSessions(sw.id);
    }

    const presentCount = records.filter(x => x.present).length;
    logActivity(auth.user.full_name, auth.user.role, `حفظ حضور يوم ${date} (${presentCount} سباح حاضر)`);
    return sendJson(res, 200, { ok: true, date, present_count: presentCount });
  }

  // Evaluations (Coach personalized feedback visible in swimmer's Site 1 portal!)
  if (method === 'GET' && pathname === '/api/admin/evaluations') {
    const auth = requirePerm(req, res, 'evaluations');
    if (!auth) return;
    const isCoachOnly = auth.user.role === 'coach';
    const swimmers = isCoachOnly
      ? db.prepare('SELECT id, full_name, level FROM swimmers WHERE coach_id = ? ORDER BY full_name').all(auth.user.id)
      : db.prepare('SELECT id, full_name, level FROM swimmers ORDER BY full_name').all();
    const sql = `
      SELECT e.*, s.full_name AS swimmer_name, s.level AS swimmer_level, c.full_name AS coach_name
      FROM evaluations e
      JOIN swimmers s ON s.id = e.swimmer_id
      LEFT JOIN users c ON c.id = e.coach_id
      ${isCoachOnly ? 'WHERE e.coach_id = ? OR s.coach_id = ?' : ''}
      ORDER BY e.id DESC LIMIT 40
    `;
    const evaluations = isCoachOnly
      ? db.prepare(sql).all(auth.user.id, auth.user.id)
      : db.prepare(sql).all();
    return sendJson(res, 200, { swimmers, evaluations });
  }

  if (method === 'POST' && pathname === '/api/admin/evaluations') {
    const auth = requirePerm(req, res, 'evaluations');
    if (!auth) return;
    const body = await parseBody(req);
    const swimmerId = Number(body.swimmer_id);
    const rating = Math.min(5, Math.max(1, Number(body.rating || 5)));
    const strokeFocus = String(body.stroke_focus || 'سباحة حرة').trim();
    const note = String(body.note || '').trim();
    if (!swimmerId || !note) return sendJson(res, 400, { error: 'يرجى اختيار السباح وكتابة ملاحظة التقييم' });
    const sw = db.prepare('SELECT id, full_name, coach_id FROM swimmers WHERE id = ?').get(swimmerId);
    if (!sw) return sendJson(res, 404, { error: 'السباح غير موجود' });
    if (auth.user.role === 'coach' && sw.coach_id !== auth.user.id) {
      return sendJson(res, 403, { error: 'يمكنك تقييم السباحين المسكنين معك فقط' });
    }
    const info = db.prepare(
      'INSERT INTO evaluations (swimmer_id, coach_id, rating, stroke_focus, note) VALUES (?, ?, ?, ?, ?)'
    ).run(swimmerId, auth.user.id, rating, strokeFocus, note);
    logActivity(auth.user.full_name, auth.user.role, `تقييم جديد للسباح ${sw.full_name} (${rating}/5)`);
    return sendJson(res, 201, { id: Number(info.lastInsertRowid), ok: true });
  }

  // Finance
  if (method === 'GET' && pathname === '/api/admin/finance') {
    const auth = requirePerm(req, res, 'finance');
    if (!auth) return;
    const payments = db.prepare('SELECT * FROM payments ORDER BY payment_date DESC, id DESC LIMIT 100').all();
    const payouts = db.prepare('SELECT * FROM coach_payouts ORDER BY payout_date DESC, id DESC LIMIT 100').all();
    const coaches = db.prepare("SELECT id, full_name, hourly_rate, hours_worked FROM users WHERE role = 'coach' ORDER BY id").all()
      .map(c => ({ ...c, due_amount: Number(c.hourly_rate || 0) * Number(c.hours_worked || 0) }));
    const swimmers = db.prepare('SELECT id, full_name FROM swimmers ORDER BY full_name').all();
    const totalRevenue = db.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM payments').get().s;
    const totalPaidCoaches = db.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM coach_payouts').get().s;
    const totalDue = coaches.reduce((s, c) => s + c.due_amount, 0);
    return sendJson(res, 200, {
      summary: {
        total_revenue: totalRevenue,
        total_paid_coaches: totalPaidCoaches,
        total_coaches_due: totalDue,
        net_balance: totalRevenue - totalPaidCoaches
      },
      payments,
      payouts,
      coaches,
      swimmers
    });
  }

  if (method === 'POST' && pathname === '/api/admin/payments') {
    const auth = requirePerm(req, res, 'finance');
    if (!auth) return;
    const body = await parseBody(req);
    const amount = Number(body.amount);
    if (!amount || amount <= 0) return sendJson(res, 400, { error: 'يرجى إدخال مبلغ صحيح' });
    const swimmerId = body.swimmer_id ? Number(body.swimmer_id) : null;
    const sw = swimmerId ? db.prepare('SELECT full_name FROM swimmers WHERE id = ?').get(swimmerId) : null;
    const swimmerName = sw ? sw.full_name : String(body.swimmer_name || 'إيراد عام').trim();
    const methodLabel = String(body.method || 'نقدي').trim();
    const note = String(body.note || '').trim();
    const info = db.prepare(`
      INSERT INTO payments (swimmer_id, swimmer_name, amount, method, note, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(swimmerId, swimmerName, amount, methodLabel, note, auth.user.full_name);
    logActivity(auth.user.full_name, auth.user.role, `تسجيل إيراد ${amount} ج من ${swimmerName}`);
    return sendJson(res, 201, { id: Number(info.lastInsertRowid), ok: true });
  }

  const payDelMatch = pathname.match(/^\/api\/admin\/payments\/(\d+)$/);
  if (payDelMatch && method === 'DELETE') {
    const auth = requirePerm(req, res, 'finance');
    if (!auth) return;
    if (!hasRole(auth.user, ['owner', 'accountant'])) {
      return sendJson(res, 403, { error: 'غير مصرح بحذف الدفعات' });
    }
    const id = Number(payDelMatch[1]);
    db.prepare('DELETE FROM payments WHERE id = ?').run(id);
    logActivity(auth.user.full_name, auth.user.role, `حذف معاملة مالية رقم #${id}`);
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/admin/payouts') {
    const auth = requirePerm(req, res, 'finance');
    if (!auth) return;
    const body = await parseBody(req);
    const coachId = Number(body.coach_id);
    const amount = Number(body.amount);
    const c = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'coach'").get(coachId);
    if (!c || !amount || amount <= 0) return sendJson(res, 400, { error: 'بيانات الصرف غير صحيحة' });
    const resetHours = Boolean(body.reset_hours);
    const info = db.prepare(`
      INSERT INTO coach_payouts (coach_id, coach_name, amount, hours_paid, note, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(coachId, c.full_name, amount, c.hours_worked, String(body.note || `صرف مستحقات (${c.hours_worked} ساعة)`), auth.user.full_name);
    if (resetHours) {
      db.prepare('UPDATE users SET hours_worked = 0 WHERE id = ?').run(coachId);
    }
    logActivity(auth.user.full_name, auth.user.role, `صرف مستحقات للمدرب ${c.full_name} بقيمة ${amount} ج`);
    return sendJson(res, 201, { id: Number(info.lastInsertRowid), ok: true });
  }

  // Catalog (Locations, Packages, Schedules)
  if (method === 'GET' && pathname === '/api/admin/catalog') {
    const auth = requirePerm(req, res, 'catalog');
    if (!auth) return;
    const locations = db.prepare('SELECT * FROM locations ORDER BY id').all();
    const packages = db.prepare('SELECT * FROM packages ORDER BY kind, price').all().map(formatPackage);
    const schedules = db.prepare(`
      SELECT sc.*, l.name AS location_name
      FROM schedules sc JOIN locations l ON l.id = sc.location_id
      ORDER BY sc.location_id, sc.id
    `).all();
    return sendJson(res, 200, { locations, packages, schedules });
  }

  if (method === 'POST' && pathname === '/api/admin/schedules') {
    const auth = requirePerm(req, res, 'catalog');
    if (!auth) return;
    const body = await parseBody(req);
    if (!body.location_id || !body.days || !body.time_text) {
      return sendJson(res, 400, { error: 'يرجى إكمال بيانات الموعد' });
    }
    db.prepare('INSERT INTO schedules (location_id, days, time_text, level_group, coach_name) VALUES (?, ?, ?, ?, ?)')
      .run(Number(body.location_id), String(body.days).trim(), String(body.time_text).trim(), String(body.level_group || 'كل المستويات'), String(body.coach_name || ''));
    logActivity(auth.user.full_name, auth.user.role, `إضافة موعد تدريب جديد: ${body.days}`);
    return sendJson(res, 201, { ok: true });
  }

  const schDelMatch = pathname.match(/^\/api\/admin\/schedules\/(\d+)$/);
  if (schDelMatch && method === 'DELETE') {
    const auth = requirePerm(req, res, 'catalog');
    if (!auth) return;
    db.prepare('DELETE FROM schedules WHERE id = ?').run(Number(schDelMatch[1]));
    logActivity(auth.user.full_name, auth.user.role, `حذف موعد تدريب #${schDelMatch[1]}`);
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/admin/locations') {
    const auth = requirePerm(req, res, 'catalog');
    if (!auth) return;
    const body = await parseBody(req);
    if (!body.name) return sendJson(res, 400, { error: 'اسم الفرع مطلوب' });
    db.prepare('INSERT INTO locations (name, address, pool_type, phone) VALUES (?, ?, ?, ?)')
      .run(String(body.name).trim(), String(body.address || ''), String(body.pool_type || 'حمام سباحة مجهز'), String(body.phone || ''));
    logActivity(auth.user.full_name, auth.user.role, `إضافة فرع جديد: ${body.name}`);
    return sendJson(res, 201, { ok: true });
  }

  // Staff & per-person customization (Owner)
  if (method === 'GET' && pathname === '/api/admin/staff') {
    const auth = requirePerm(req, res, 'staff');
    if (!auth) return;
    const staff = db.prepare('SELECT * FROM users ORDER BY CASE role WHEN \'owner\' THEN 0 WHEN \'admin\' THEN 1 WHEN \'accountant\' THEN 2 WHEN \'coach\' THEN 3 ELSE 4 END, id').all().map(sanitizeUser);
    return sendJson(res, 200, { staff, all_pages: ALL_PAGES });
  }

  if (method === 'POST' && pathname === '/api/admin/staff') {
    const auth = requirePerm(req, res, 'staff');
    if (!auth) return;
    if (auth.user.role !== 'owner') return sendJson(res, 403, { error: 'إضافة الموظفين متاحة للمدير العام فقط' });
    const body = await parseBody(req);
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    const fullName = String(body.full_name || '').trim();
    const role = ['owner', 'admin', 'coach', 'accountant', 'swimmer', 'pending'].includes(body.role) ? body.role : 'coach';
    if (!username || !password || !fullName) return sendJson(res, 400, { error: 'الاسم واسم المستخدم وكلمة المرور مطلوبة' });
    if (db.prepare('SELECT id FROM users WHERE lower(username) = ?').get(username)) {
      return sendJson(res, 409, { error: 'اسم المستخدم مسجل بالفعل' });
    }
    const perms = Array.isArray(body.permissions) ? body.permissions : (ROLE_DEFAULT_PERMS[role] || []);
    const info = db.prepare(`
      INSERT INTO users (username, email, password_hash, full_name, role, permissions_json, personal_theme, personal_title, personal_greeting, coach_level, hourly_rate, hours_worked, phone)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      username,
      String(body.email || '').trim(),
      hashPassword(password),
      fullName,
      role,
      JSON.stringify(perms),
      String(body.personal_theme || 'ocean'),
      String(body.personal_title || ROLE_LABELS[role] || ''),
      String(body.personal_greeting || `أهلاً ${fullName} — مساحتك الخاصة جاهزة`),
      String(body.coach_level || ''),
      Number(body.hourly_rate || 0),
      String(body.phone || '')
    );
    logActivity(auth.user.full_name, auth.user.role, `إنشاء حساب جديد: ${fullName} (${ROLE_LABELS[role]})`);
    return sendJson(res, 201, { id: Number(info.lastInsertRowid), ok: true });
  }

  const staffMatch = pathname.match(/^\/api\/admin\/staff\/(\d+)$/);
  if (staffMatch && method === 'PATCH') {
    const auth = requirePerm(req, res, 'staff');
    if (!auth) return;
    if (auth.user.role !== 'owner') return sendJson(res, 403, { error: 'التعديل متاح للمدير العام فقط' });
    const id = Number(staffMatch[1]);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!u) return sendJson(res, 404, { error: 'المستخدم غير موجود' });
    const body = await parseBody(req);
    const nextPass = body.password && String(body.password).trim() ? hashPassword(body.password) : u.password_hash;
    const perms = Array.isArray(body.permissions) ? JSON.stringify(body.permissions) : u.permissions_json;
    db.prepare(`
      UPDATE users
      SET full_name = ?, password_hash = ?, permissions_json = ?, personal_theme = ?,
          personal_title = ?, personal_greeting = ?, coach_level = ?, hourly_rate = ?, active = ?
      WHERE id = ?
    `).run(
      String(body.full_name ?? u.full_name).trim(),
      nextPass,
      perms,
      String(body.personal_theme ?? u.personal_theme),
      String(body.personal_title ?? u.personal_title ?? ''),
      String(body.personal_greeting ?? u.personal_greeting ?? ''),
      String(body.coach_level ?? u.coach_level ?? ''),
      body.hourly_rate !== undefined ? Math.max(0, Number(body.hourly_rate)) : u.hourly_rate,
      body.active !== undefined ? (body.active ? 1 : 0) : u.active,
      id
    );
    logActivity(auth.user.full_name, auth.user.role, `تعديل صلاحيات وتخصيص ${body.full_name || u.full_name}`);
    return sendJson(res, 200, { ok: true });
  }

  if (staffMatch && method === 'DELETE') {
    const auth = requirePerm(req, res, 'staff');
    if (!auth) return;
    if (auth.user.role !== 'owner') return sendJson(res, 403, { error: 'الحذف متاح للمدير العام فقط' });
    const id = Number(staffMatch[1]);
    const u = db.prepare('SELECT username, full_name FROM users WHERE id = ?').get(id);
    if (!u) return sendJson(res, 404, { error: 'المستخدم غير موجود' });
    if (u.username === 'owner' || id === auth.user.id) {
      return sendJson(res, 400, { error: 'لا يمكن حذف حساب المدير العام الحالي' });
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    logActivity(auth.user.full_name, auth.user.role, `حذف حساب ${u.full_name}`);
    return sendJson(res, 200, { ok: true });
  }

  // Logs
  if (method === 'GET' && pathname === '/api/admin/logs') {
    const auth = requirePerm(req, res, 'logs');
    if (!auth) return;
    const logs = db.prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT 100').all();
    return sendJson(res, 200, { logs });
  }

  // Settings (Owner)
  if (method === 'GET' && pathname === '/api/admin/settings') {
    const auth = requirePerm(req, res, 'settings');
    if (!auth) return;
    const botToken = getSetting('telegram_bot_token', '');
    return sendJson(res, 200, {
      settings: {
        academy_name: getSetting('academy_name', 'Aqua Motion Swim Academy'),
        academy_tagline: getSetting('academy_tagline', 'Swim Beyond Your Limits'),
        academy_phone: getSetting('academy_phone', ''),
        academy_email: getSetting('academy_email', ''),
        academy_hours: getSetting('academy_hours', ''),
        telegram_chat_id: getSetting('telegram_chat_id', ''),
        telegram_configured: Boolean(botToken)
      }
    });
  }

  if (method === 'PATCH' && pathname === '/api/admin/settings') {
    const auth = requirePerm(req, res, 'settings');
    if (!auth) return;
    if (auth.user.role !== 'owner') return sendJson(res, 403, { error: 'متاح للمدير العام فقط' });
    const body = await parseBody(req);
    const keys = ['academy_name', 'academy_tagline', 'academy_phone', 'academy_email', 'academy_hours', 'telegram_chat_id'];
    for (const k of keys) {
      if (body[k] !== undefined) setSetting(k, body[k]);
    }
    if (body.telegram_bot_token && String(body.telegram_bot_token).trim()) {
      setSetting('telegram_bot_token', String(body.telegram_bot_token).trim());
    }
    logActivity(auth.user.full_name, auth.user.role, 'تحديث إعدادات الأكاديمية والتنبيهات');
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: 'المسار غير موجود' });
}

function serveStaticFile(req, res, baseDir, fallbackIndex = 'index.html') {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let reqPath = decodeURIComponent(urlObj.pathname);

  let targetDir = baseDir;
  if (reqPath.startsWith('/shared/')) {
    targetDir = SHARED_DIR;
    reqPath = reqPath.slice('/shared'.length);
  }
  if (reqPath === '/') reqPath = '/' + fallbackIndex;

  const fullPath = path.normalize(path.join(targetDir, reqPath));
  if (!fullPath.startsWith(targetDir)) {
    res.statusCode = 403;
    return res.end('Forbidden');
  }

  if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
    const ext = path.extname(fullPath).toLowerCase();
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    fs.createReadStream(fullPath).pipe(res);
    return;
  }

  // Fallback for extensionless routes like /portal
  const htmlAlt = fullPath + '.html';
  if (fs.existsSync(htmlAlt) && fs.statSync(htmlAlt).isFile()) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    fs.createReadStream(htmlAlt).pipe(res);
    return;
  }

  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end('404 Not Found');
}

const apiServer = http.createServer(async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (urlObj.pathname.startsWith('/api/')) {
    try {
      await handleApi(req, res, urlObj);
    } catch (err) {
      sendJson(res, err.status || 500, { error: err.message || 'حدث خطأ داخلي في الخادم' });
    }
    return;
  }
  sendJson(res, 200, {
    service: 'Aqua Motion Backend API',
    public_site: `http://localhost:${PUBLIC_PORT}`,
    admin_site: `http://localhost:${ADMIN_PORT}`,
    health: '/api/health'
  });
});

const publicServer = http.createServer((req, res) => {
  serveStaticFile(req, res, PUBLIC_SITE_DIR, 'index.html');
});

const adminServer = http.createServer((req, res) => {
  serveStaticFile(req, res, ADMIN_SITE_DIR, 'index.html');
});

apiServer.listen(API_PORT, HOST, () => {
  console.log(`Aqua Motion API      -> http://localhost:${API_PORT}/api/health`);
  console.log(`SQLite Database      -> ${DB_PATH}`);
});
publicServer.listen(PUBLIC_PORT, HOST, () => {
  console.log(`Website 1 (Public)   -> http://localhost:${PUBLIC_PORT}`);
  console.log(`Swimmer Portal       -> http://localhost:${PUBLIC_PORT}/portal.html`);
});
adminServer.listen(ADMIN_PORT, HOST, () => {
  console.log(`Website 2 (Admin)    -> http://localhost:${ADMIN_PORT}`);
});
