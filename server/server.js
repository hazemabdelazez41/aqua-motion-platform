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
function todayStr() { return new Date().toISOString().slice(0, 10); }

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
    personal_theme: u.personal_theme || 'azure',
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
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('صيغة JSON غير صالحة'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function setCors(req, res) {
  const origin = req.headers.origin;
  res.setHeader('Access-Control-Allow-Origin', origin || '*');
  if (origin) res.setHeader('Vary', 'Origin');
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
  const session = db.prepare(`
    SELECT s.token, s.expires_at, u.*
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND u.active = 1
  `).get(token);
  if (!session) return null;
  if (new Date(session.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return { token: session.token, user: sanitizeUser(session) };
}

function requireAuth(req, res) {
  const auth = getAuthUser(req);
  if (!auth) { sendJson(res, 401, { error: 'يرجى تسجيل الدخول أولاً' }); return null; }
  return auth;
}

function hasRole(user, roles) { return user && roles.includes(user.role); }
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

function allowedRolesToCreate(actorRole) {
  if (actorRole === 'owner') return ['owner', 'admin', 'accountant', 'coach', 'swimmer'];
  if (actorRole === 'admin') return ['coach', 'swimmer'];
  if (actorRole === 'coach') return ['swimmer'];
  return [];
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
  } catch { return false; }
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
  const baseUser = String(usernameInput || `sw_${swimmer.id}`).trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  if (!baseUser || baseUser.length < 3) {
    throw Object.assign(new Error('اسم المستخدم يجب أن يكون 3 أحرف إنجليزية على الأقل'), { status: 400 });
  }
  const pass = String(passwordInput || '');
  if (pass.length < 6) {
    throw Object.assign(new Error('كلمة المرور يجب أن تكون 6 أحرف على الأقل'), { status: 400 });
  }
  if (db.prepare('SELECT id FROM users WHERE lower(username) = ?').get(baseUser)) {
    throw Object.assign(new Error('اسم المستخدم مستخدم بالفعل'), { status: 409 });
  }
  const info = db.prepare(`
    INSERT INTO users
      (username, password_hash, full_name, role, permissions_json, personal_theme, personal_title, personal_greeting, phone)
    VALUES (?, ?, ?, 'swimmer', ?, 'azure', ?, ?, ?)
  `).run(
    baseUser, hashPassword(pass), swimmer.full_name, JSON.stringify(ROLE_DEFAULT_PERMS.swimmer),
    `سباح — ${swimmer.level}`,
    `أهلاً يا ${swimmer.full_name.split(' ')[0]}! دي مساحتك الخاصة لمتابعة تقدمك خطوة بخطوة`,
    swimmer.phone || ''
  );
  db.prepare('UPDATE swimmers SET user_id = ? WHERE id = ?').run(info.lastInsertRowid, swimmer.id);
  return { userId: Number(info.lastInsertRowid), username: baseUser };
}

function recomputeSwimmerSessions(swimmerId) {
  const count = db.prepare('SELECT COUNT(*) AS c FROM attendance WHERE swimmer_id = ? AND present = 1').get(swimmerId).c;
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

  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, service: 'Aqua Motion API', db: path.basename(DB_PATH) });
  }

  // First-time official Owner setup status
  if (method === 'GET' && pathname === '/api/auth/setup-status') {
    const count = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
    return sendJson(res, 200, { needs_setup: count === 0 });
  }

  // First-time official Owner creation (permanently locked once ANY user exists!)
  if (method === 'POST' && pathname === '/api/auth/setup-owner') {
    const count = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
    if (count > 0) {
      return sendJson(res, 403, { error: 'تم إعداد حساب المدير العام بالفعل — يرجى تسجيل الدخول' });
    }
    const body = await parseBody(req);
    const fullName = String(body.full_name || '').trim();
    const username = String(body.username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const password = String(body.password || '');
    const phone = String(body.phone || '').trim();

    if (fullName.length < 2) return sendJson(res, 400, { error: 'يرجى إدخال اسم المدير العام' });
    if (username.length < 3) return sendJson(res, 400, { error: 'اسم المستخدم يجب أن يكون 3 أحرف إنجليزية على الأقل' });
    if (password.length < 6) return sendJson(res, 400, { error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' });

    const info = db.prepare(`
      INSERT INTO users
        (username, password_hash, full_name, role, permissions_json, personal_theme, personal_title, personal_greeting, phone)
      VALUES (?, ?, ?, 'owner', ?, 'sapphire', 'المدير العام للأكاديمية', ?, ?)
    `).run(username, hashPassword(password), fullName, JSON.stringify(ROLE_DEFAULT_PERMS.owner), `أهلاً ${fullName} — تحكم كامل في منصة Aqua Motion`, phone);

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, info.lastInsertRowid, expiresAt);
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    logActivity(fullName, 'owner', 'تم إنشاء حساب المدير العام الرسمي وبدء تشغيل المنصة');
    return sendJson(res, 201, { token, user: sanitizeUser(userRow) });
  }

  // Public overview (100% live from DB — zero fake numbers!)
  if (method === 'GET' && pathname === '/api/public/overview') {
    const locations = db.prepare('SELECT * FROM locations WHERE active = 1 ORDER BY id').all();
    const packages = db.prepare('SELECT * FROM packages WHERE active = 1 ORDER BY kind, price').all().map(formatPackage);
    const schedules = db.prepare(`
      SELECT sc.*, l.name AS location_name
      FROM schedules sc JOIN locations l ON l.id = sc.location_id
      WHERE l.active = 1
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
        phone: getSetting('academy_phone', ''),
        whatsapp: getSetting('academy_whatsapp', ''),
        email: getSetting('academy_email', ''),
        hours: getSetting('academy_hours', ''),
        branches_note: getSetting('academy_branches_note', 'الإسكندرية')
      },
      stats: {
        swimmers: totalSwimmers,
        coaches: coaches.length,
        branches: locations.length,
        sessions_logged: totalSessionsLogged
      },
      locations,
      packages,
      schedules,
      coaches
    });
  }

  // Public registration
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

    if (name.length < 2 || name.length > 80) return sendJson(res, 400, { error: 'يرجى إدخال اسم صحيح' });
    if (!/^01[0125][0-9]{8}$/.test(phone)) return sendJson(res, 400, { error: 'يرجى إدخال رقم موبايل مصري صحيح (01xxxxxxxxx)' });
    const loc = db.prepare('SELECT id, name FROM locations WHERE id = ? AND active = 1').get(locationId);
    const pkg = db.prepare('SELECT id, name, price FROM packages WHERE id = ? AND active = 1').get(packageId);
    if (!loc || !pkg) return sendJson(res, 400, { error: 'يرجى اختيار فرع وباقة صحيحين' });

    const result = db.prepare(`
      INSERT INTO registrations (name, age, phone, level, location_id, package_id, preferred_time, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(name, age, phone, level || 'مبتدئ 1', locationId, packageId, preferredTime, notes);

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
    if (!identifier || !password) return sendJson(res, 400, { error: 'يرجى إدخال اسم المستخدم وكلمة المرور' });
    const userRow = db.prepare(
      'SELECT * FROM users WHERE (lower(username) = ? OR (email <> \'\' AND lower(email) = ?)) AND active = 1'
    ).get(identifier, identifier);
    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      return sendJson(res, 401, { error: 'بيانات الدخول غير صحيحة' });
    }
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
    db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userRow.id, expiresAt);
    const user = sanitizeUser(userRow);
    logActivity(user.full_name, user.role, `تسجيل دخول (${user.username})`);
    return sendJson(res, 200, { token, user });
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    const auth = getAuthUser(req);
    if (auth) db.prepare('DELETE FROM sessions WHERE token = ?').run(auth.token);
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'GET' && pathname === '/api/auth/me') {
    const auth = requireAuth(req, res);
    if (!auth) return;
    return sendJson(res, 200, { user: auth.user });
  }

  if (method === 'PATCH' && pathname === '/api/auth/me/preferences') {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const body = await parseBody(req);
    const allowedThemes = ['sapphire', 'azure', 'cerulean', 'cobalt', 'deep', 'mist'];
    const theme = allowedThemes.includes(body.personal_theme) ? body.personal_theme : auth.user.personal_theme;
    const greeting = typeof body.personal_greeting === 'string'
      ? body.personal_greeting.trim().slice(0, 140)
      : auth.user.personal_greeting;
    db.prepare('UPDATE users SET personal_theme = ?, personal_greeting = ? WHERE id = ?').run(theme, greeting, auth.user.id);
    return sendJson(res, 200, { user: sanitizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(auth.user.id)) });
  }

  if (method === 'PATCH' && pathname === '/api/auth/me/password') {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const body = await parseBody(req);
    const current = String(body.current_password || '');
    const nextPass = String(body.new_password || '');
    if (nextPass.length < 6) return sendJson(res, 400, { error: 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل' });
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(auth.user.id);
    if (!verifyPassword(current, row.password_hash)) return sendJson(res, 400, { error: 'كلمة المرور الحالية غير صحيحة' });
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(nextPass), auth.user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(auth.user.id, auth.token);
    logActivity(auth.user.full_name, auth.user.role, 'تغيير كلمة المرور الخاصة');
    return sendJson(res, 200, { ok: true });
  }

  // ============ SWIMMER PORTAL ============
  if (method === 'GET' && pathname === '/api/portal/me') {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const swRow = db.prepare('SELECT id FROM swimmers WHERE user_id = ?').get(auth.user.id);
    const packages = db.prepare('SELECT * FROM packages WHERE active = 1 ORDER BY kind, price').all().map(formatPackage);
    if (!swRow) {
      return sendJson(res, 200, { user: auth.user, swimmer: null, attendance: [], evaluations: [], payments: [], schedules: [], renewals: [], packages });
    }
    const swimmer = getSwimmerFull(swRow.id);
    return sendJson(res, 200, {
      user: auth.user,
      swimmer,
      attendance: db.prepare('SELECT a.*, c.full_name AS coach_name FROM attendance a LEFT JOIN users c ON c.id = a.coach_id WHERE a.swimmer_id = ? ORDER BY a.session_date DESC LIMIT 30').all(swRow.id),
      evaluations: db.prepare('SELECT e.*, c.full_name AS coach_name, c.personal_title AS coach_title FROM evaluations e LEFT JOIN users c ON c.id = e.coach_id WHERE e.swimmer_id = ? ORDER BY e.created_at DESC LIMIT 30').all(swRow.id),
      payments: db.prepare('SELECT * FROM payments WHERE swimmer_id = ? ORDER BY payment_date DESC, id DESC LIMIT 30').all(swRow.id),
      schedules: swimmer.location_id ? db.prepare('SELECT * FROM schedules WHERE location_id = ? ORDER BY id').all(swimmer.location_id) : [],
      renewals: db.prepare('SELECT r.*, p.name AS package_name, p.price AS package_price FROM renewal_requests r JOIN packages p ON p.id = r.package_id WHERE r.swimmer_id = ? ORDER BY r.created_at DESC LIMIT 10').all(swRow.id),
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
    return sendJson(res, 200, { ok: true, personal_goal: goal });
  }

  if (method === 'POST' && pathname === '/api/portal/renewals') {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const sw = db.prepare('SELECT id, full_name FROM swimmers WHERE user_id = ?').get(auth.user.id);
    if (!sw) return sendJson(res, 404, { error: 'لا يوجد ملف سباح مربوط بهذا الحساب' });
    const body = await parseBody(req);
    const pkg = db.prepare('SELECT * FROM packages WHERE id = ? AND active = 1').get(Number(body.package_id));
    if (!pkg) return sendJson(res, 400, { error: 'الباقة المختارة غير صحيحة' });
    const note = String(body.note || '').trim().slice(0, 200);
    const info = db.prepare('INSERT INTO renewal_requests (swimmer_id, package_id, note) VALUES (?, ?, ?)').run(sw.id, pkg.id, note);
    logActivity(sw.full_name, 'swimmer', `طلب تجديد باقة: ${pkg.name}`);
    return sendJson(res, 201, { id: Number(info.lastInsertRowid), message: 'تم إرسال طلب التجديد للإدارة بنجاح' });
  }

  // ============ DASHBOARD ============
  if (method === 'GET' && pathname === '/api/admin/dashboard') {
    const auth = requirePerm(req, res, 'dashboard');
    if (!auth) return;
    const u = auth.user;
    const today = todayStr();
    const pendingRegs = db.prepare("SELECT COUNT(*) AS c FROM registrations WHERE status = 'pending'").get().c;
    const pendingRenewals = db.prepare("SELECT COUNT(*) AS c FROM renewal_requests WHERE status = 'pending'").get().c;
    const totalRevenue = db.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM payments').get().s;
    const totalPaidCoaches = db.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM coach_payouts').get().s;

    const coaches = db.prepare("SELECT * FROM users WHERE role = 'coach' AND active = 1 ORDER BY id").all().map(c => ({
      ...sanitizeUser(c),
      swimmer_count: db.prepare("SELECT COUNT(*) AS c FROM swimmers WHERE coach_id = ? AND status = 'active'").get(c.id).c,
      due_amount: Number(c.hourly_rate || 0) * Number(c.hours_worked || 0)
    }));
    const totalCoachesDue = coaches.reduce((s, c) => s + c.due_amount, 0);
    const isCoachOnly = u.role === 'coach';

    const swimmersCount = isCoachOnly
      ? db.prepare('SELECT COUNT(*) AS c FROM swimmers WHERE coach_id = ?').get(u.id).c
      : db.prepare('SELECT COUNT(*) AS c FROM swimmers').get().c;
    const activeSwimmers = isCoachOnly
      ? db.prepare("SELECT COUNT(*) AS c FROM swimmers WHERE coach_id = ? AND status = 'active'").get(u.id).c
      : db.prepare("SELECT COUNT(*) AS c FROM swimmers WHERE status = 'active'").get().c;
    const todayPresent = isCoachOnly
      ? db.prepare('SELECT COUNT(*) AS c FROM attendance a JOIN swimmers s ON s.id = a.swimmer_id WHERE s.coach_id = ? AND a.session_date = ? AND a.present = 1').get(u.id, today).c
      : db.prepare('SELECT COUNT(*) AS c FROM attendance WHERE session_date = ? AND present = 1').get(today).c;

    const attendanceTrend = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const count = isCoachOnly
        ? db.prepare('SELECT COUNT(*) AS c FROM attendance a JOIN swimmers s ON s.id = a.swimmer_id WHERE s.coach_id = ? AND a.session_date = ? AND a.present = 1').get(u.id, key).c
        : db.prepare('SELECT COUNT(*) AS c FROM attendance WHERE session_date = ? AND present = 1').get(key).c;
      attendanceTrend.push({ date: key, label: d.toLocaleDateString('ar-EG', { weekday: 'short' }), count });
    }

    return sendJson(res, 200, {
      user: u,
      today,
      badges: { pending_registrations: pendingRegs, pending_renewals: pendingRenewals },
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
      branch_stats: db.prepare('SELECT l.id, l.name, COUNT(s.id) AS swimmers_count FROM locations l LEFT JOIN swimmers s ON s.location_id = l.id WHERE l.active = 1 GROUP BY l.id ORDER BY l.id').all(),
      payment_methods: hasRole(u, ['owner', 'accountant']) ? db.prepare('SELECT method, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count FROM payments GROUP BY method').all() : [],
      coaches: hasRole(u, ['owner', 'admin', 'accountant']) ? coaches : [],
      my_swimmers: isCoachOnly ? db.prepare('SELECT s.*, l.name AS location_name, p.name AS package_name FROM swimmers s LEFT JOIN locations l ON l.id = s.location_id LEFT JOIN packages p ON p.id = s.package_id WHERE s.coach_id = ? ORDER BY s.id DESC').all(u.id) : [],
      recent_logs: hasRole(u, ['owner', 'admin']) ? db.prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT 8').all() : []
    });
  }

  // ============ REGISTRATIONS ============
  if (method === 'GET' && pathname === '/api/admin/registrations') {
    const auth = requirePerm(req, res, 'requests');
    if (!auth) return;
    const rows = db.prepare(`
      SELECT r.*, l.name AS location_name, p.name AS package_name, p.price AS package_price, p.sessions AS package_sessions
      FROM registrations r JOIN locations l ON l.id = r.location_id JOIN packages p ON p.id = r.package_id
      ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.id DESC
    `).all();
    return sendJson(res, 200, { registrations: rows });
  }

  const regApproveMatch = pathname.match(/^\/api\/admin\/registrations\/(\d+)\/approve$/);
  if (method === 'POST' && regApproveMatch) {
    const auth = requirePerm(req, res, 'requests');
    if (!auth) return;
    const id = Number(regApproveMatch[1]);
    const reg = db.prepare('SELECT r.*, p.sessions AS pkg_sessions, p.price AS pkg_price, p.name AS pkg_name FROM registrations r JOIN packages p ON p.id = r.package_id WHERE r.id = ?').get(id);
    if (!reg) return sendJson(res, 404, { error: 'الطلب غير موجود' });
    if (reg.status === 'approved') return sendJson(res, 400, { error: 'الطلب مقبول بالفعل' });
    const body = await parseBody(req);
    const coachId = body.coach_id ? Number(body.coach_id) : null;
    const swRes = db.prepare(`
      INSERT INTO swimmers (full_name, age, phone, level, location_id, package_id, coach_id, sessions_total, preferred_time, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
    `).run(reg.name, reg.age, reg.phone, reg.level, reg.location_id, reg.package_id, coachId, reg.pkg_sessions, reg.preferred_time);
    const swimmerId = Number(swRes.lastInsertRowid);
    db.prepare("UPDATE registrations SET status = 'approved', swimmer_id = ? WHERE id = ?").run(swimmerId, id);
    if (body.record_payment !== false && reg.pkg_price > 0) {
      db.prepare('INSERT INTO payments (swimmer_id, swimmer_name, amount, method, note, recorded_by) VALUES (?, ?, ?, ?, ?, ?)')
        .run(swimmerId, reg.name, reg.pkg_price, String(body.payment_method || 'نقدي'), `تفعيل ${reg.pkg_name}`, auth.user.full_name);
    }
    let portalAccount = null;
    if (body.create_portal_account) {
      portalAccount = createPortalUserForSwimmer(db.prepare('SELECT * FROM swimmers WHERE id = ?').get(swimmerId), body.portal_username || `sw${swimmerId}`, body.portal_password);
    }
    logActivity(auth.user.full_name, auth.user.role, `قبول وتسكين السباح ${reg.name}`);
    return sendJson(res, 200, { ok: true, swimmer_id: swimmerId, portal_account: portalAccount });
  }

  const regRejectMatch = pathname.match(/^\/api\/admin\/registrations\/(\d+)\/reject$/);
  if (method === 'POST' && regRejectMatch) {
    const auth = requirePerm(req, res, 'requests');
    if (!auth) return;
    db.prepare("UPDATE registrations SET status = 'rejected' WHERE id = ?").run(Number(regRejectMatch[1]));
    logActivity(auth.user.full_name, auth.user.role, `أرشفة طلب #${regRejectMatch[1]}`);
    return sendJson(res, 200, { ok: true });
  }

  // ============ RENEWALS ============
  if (method === 'GET' && pathname === '/api/admin/renewals') {
    const auth = requirePerm(req, res, 'renewals');
    if (!auth) return;
    const rows = db.prepare(`
      SELECT rr.*, s.full_name AS swimmer_name, s.phone AS swimmer_phone, s.level,
             p.name AS package_name, p.price AS package_price, p.sessions AS package_sessions
      FROM renewal_requests rr JOIN swimmers s ON s.id = rr.swimmer_id JOIN packages p ON p.id = rr.package_id
      ORDER BY CASE rr.status WHEN 'pending' THEN 0 ELSE 1 END, rr.id DESC
    `).all();
    return sendJson(res, 200, { renewals: rows });
  }

  const renApproveMatch = pathname.match(/^\/api\/admin\/renewals\/(\d+)\/approve$/);
  if (method === 'POST' && renApproveMatch) {
    const auth = requirePerm(req, res, 'renewals');
    if (!auth) return;
    const id = Number(renApproveMatch[1]);
    const rr = db.prepare('SELECT rr.*, s.full_name AS swimmer_name, p.name AS pkg_name, p.price AS pkg_price, p.sessions AS pkg_sessions FROM renewal_requests rr JOIN swimmers s ON s.id = rr.swimmer_id JOIN packages p ON p.id = rr.package_id WHERE rr.id = ?').get(id);
    if (!rr) return sendJson(res, 404, { error: 'طلب التجديد غير موجود' });
    const body = await parseBody(req);
    db.prepare("UPDATE swimmers SET package_id = ?, sessions_total = sessions_total + ?, status = 'active' WHERE id = ?").run(rr.package_id, rr.pkg_sessions, rr.swimmer_id);
    db.prepare("UPDATE renewal_requests SET status = 'approved' WHERE id = ?").run(id);
    db.prepare('INSERT INTO payments (swimmer_id, swimmer_name, amount, method, note, recorded_by) VALUES (?, ?, ?, ?, ?, ?)')
      .run(rr.swimmer_id, rr.swimmer_name, rr.pkg_price, String(body.payment_method || 'نقدي'), `تجديد ${rr.pkg_name}`, auth.user.full_name);
    logActivity(auth.user.full_name, auth.user.role, `تجديد باقة ${rr.swimmer_name}`);
    return sendJson(res, 200, { ok: true });
  }

  const renRejectMatch = pathname.match(/^\/api\/admin\/renewals\/(\d+)\/reject$/);
  if (method === 'POST' && renRejectMatch) {
    const auth = requirePerm(req, res, 'renewals');
    if (!auth) return;
    db.prepare("UPDATE renewal_requests SET status = 'rejected' WHERE id = ?").run(Number(renRejectMatch[1]));
    return sendJson(res, 200, { ok: true });
  }

  // ============ SWIMMERS (Owner, Admin, AND Coach can create swimmer + portal account!) ============
  if (method === 'GET' && pathname === '/api/admin/swimmers') {
    const auth = requirePerm(req, res, 'swimmers');
    if (!auth) return;
    const isCoachOnly = auth.user.role === 'coach';
    const sql = `
      SELECT s.*, l.name AS location_name, p.name AS package_name, c.full_name AS coach_name, u.username AS portal_username
      FROM swimmers s
      LEFT JOIN locations l ON l.id = s.location_id
      LEFT JOIN packages p ON p.id = s.package_id
      LEFT JOIN users c ON c.id = s.coach_id
      LEFT JOIN users u ON u.id = s.user_id
      ${isCoachOnly ? 'WHERE s.coach_id = ?' : ''}
      ORDER BY s.id DESC
    `;
    return sendJson(res, 200, {
      swimmers: isCoachOnly ? db.prepare(sql).all(auth.user.id) : db.prepare(sql).all(),
      coaches: db.prepare("SELECT id, full_name, coach_level FROM users WHERE role = 'coach' AND active = 1 ORDER BY id").all(),
      locations: db.prepare('SELECT id, name FROM locations WHERE active = 1 ORDER BY id').all(),
      packages: db.prepare('SELECT id, name, sessions, price FROM packages WHERE active = 1 ORDER BY price').all()
    });
  }

  if (method === 'POST' && pathname === '/api/admin/swimmers') {
    const auth = requirePerm(req, res, 'swimmers');
    if (!auth) return;
    if (!hasRole(auth.user, ['owner', 'admin', 'coach'])) {
      return sendJson(res, 403, { error: 'إضافة السباحين متاحة للمدير العام والإداري والمدرب فقط' });
    }
    const body = await parseBody(req);
    const fullName = String(body.full_name || '').trim();
    const phone = String(body.phone || '').trim();
    const level = String(body.level || 'مبتدئ 1').trim();
    const age = body.age ? Number(body.age) : null;
    const locationId = body.location_id ? Number(body.location_id) : null;
    const packageId = body.package_id ? Number(body.package_id) : null;
    // Coaches automatically own the swimmer they create!
    const coachId = auth.user.role === 'coach' ? auth.user.id : (body.coach_id ? Number(body.coach_id) : null);
    const pkg = packageId ? db.prepare('SELECT sessions FROM packages WHERE id = ?').get(packageId) : null;
    const sessionsTotal = Number(body.sessions_total || (pkg ? pkg.sessions : 8));
    if (!fullName || !phone) return sendJson(res, 400, { error: 'الاسم ورقم الموبايل مطلوبان' });

    const info = db.prepare(`
      INSERT INTO swimmers (full_name, age, phone, level, location_id, package_id, coach_id, sessions_total, preferred_time, personal_goal)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(fullName, age, phone, level, locationId, packageId, coachId, sessionsTotal, String(body.preferred_time || ''), String(body.personal_goal || ''));
    const swimmerId = Number(info.lastInsertRowid);

    let portalAccount = null;
    if (body.create_portal_account || (body.portal_username && String(body.portal_username).trim())) {
      portalAccount = createPortalUserForSwimmer(db.prepare('SELECT * FROM swimmers WHERE id = ?').get(swimmerId), body.portal_username, body.portal_password);
    }

    logActivity(auth.user.full_name, auth.user.role, `إضافة السباح ${fullName} (${level})`);
    return sendJson(res, 201, { swimmer: getSwimmerFull(swimmerId), portal_account: portalAccount });
  }

  const swMatch = pathname.match(/^\/api\/admin\/swimmers\/(\d+)$/);
  if (swMatch && method === 'PATCH') {
    const auth = requirePerm(req, res, 'swimmers');
    if (!auth) return;
    if (!hasRole(auth.user, ['owner', 'admin', 'coach'])) return sendJson(res, 403, { error: 'غير مصرح بالتعديل' });
    const id = Number(swMatch[1]);
    const sw = db.prepare('SELECT * FROM swimmers WHERE id = ?').get(id);
    if (!sw) return sendJson(res, 404, { error: 'السباح غير موجود' });
    if (auth.user.role === 'coach' && sw.coach_id !== auth.user.id) return sendJson(res, 403, { error: 'يمكنك تعديل سباحيك فقط' });
    const body = await parseBody(req);
    const status = ['active', 'paused', 'completed'].includes(body.status) ? body.status : sw.status;
    db.prepare(`
      UPDATE swimmers
      SET full_name = ?, age = ?, phone = ?, level = ?, location_id = ?, package_id = ?,
          coach_id = ?, sessions_total = ?, sessions_used = ?, status = ?, personal_goal = ?
      WHERE id = ?
    `).run(
      String(body.full_name ?? sw.full_name).trim(),
      body.age !== undefined ? (body.age ? Number(body.age) : null) : sw.age,
      String(body.phone ?? sw.phone).trim(),
      String(body.level ?? sw.level).trim(),
      body.location_id !== undefined ? (body.location_id ? Number(body.location_id) : null) : sw.location_id,
      body.package_id !== undefined ? (body.package_id ? Number(body.package_id) : null) : sw.package_id,
      auth.user.role === 'coach' ? sw.coach_id : (body.coach_id !== undefined ? (body.coach_id ? Number(body.coach_id) : null) : sw.coach_id),
      body.sessions_total !== undefined ? Math.max(1, Number(body.sessions_total)) : sw.sessions_total,
      body.sessions_used !== undefined ? Math.max(0, Number(body.sessions_used)) : sw.sessions_used,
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
    if (!hasRole(auth.user, ['owner', 'admin'])) return sendJson(res, 403, { error: 'حذف السباحين متاح للإدارة فقط' });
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
    if (!hasRole(auth.user, ['owner', 'admin', 'coach'])) return sendJson(res, 403, { error: 'غير مصرح بإنشاء الحسابات' });
    const id = Number(swPortalMatch[1]);
    const sw = db.prepare('SELECT * FROM swimmers WHERE id = ?').get(id);
    if (!sw) return sendJson(res, 404, { error: 'السباح غير موجود' });
    if (auth.user.role === 'coach' && sw.coach_id !== auth.user.id) return sendJson(res, 403, { error: 'يمكنك إنشاء حساب لسباحيك فقط' });
    if (sw.user_id) return sendJson(res, 400, { error: 'السباح لديه حساب بوابة بالفعل' });
    const body = await parseBody(req);
    const created = createPortalUserForSwimmer(sw, body.username, body.password);
    logActivity(auth.user.full_name, auth.user.role, `إنشاء حساب بوابة للسباح ${sw.full_name} (${created.username})`);
    return sendJson(res, 201, { ok: true, ...created });
  }

  // ============ COACHES (Owner can create, edit ALL details, and delete!) ============
  if (method === 'GET' && pathname === '/api/admin/coaches') {
    const auth = requirePerm(req, res, 'coaches');
    if (!auth) return;
    const rows = db.prepare("SELECT * FROM users WHERE role = 'coach' ORDER BY id").all().map(c => {
      const mySwimmers = db.prepare('SELECT id, full_name, level, status FROM swimmers WHERE coach_id = ? ORDER BY id DESC').all(c.id);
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
    if (!hasRole(auth.user, ['owner', 'admin', 'accountant'])) return sendJson(res, 403, { error: 'غير مصرح بالتعديل' });
    const id = Number(coachMatch[1]);
    const c = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'coach'").get(id);
    if (!c) return sendJson(res, 404, { error: 'المدرب غير موجود' });
    const body = await parseBody(req);
    const nextPass = body.password && String(body.password).trim().length >= 6 ? hashPassword(body.password) : c.password_hash;
    db.prepare(`
      UPDATE users SET full_name = ?, phone = ?, personal_title = ?, coach_level = ?, hourly_rate = ?, hours_worked = ?, active = ?, password_hash = ?
      WHERE id = ?
    `).run(
      auth.user.role === 'owner' ? String(body.full_name ?? c.full_name).trim() : c.full_name,
      auth.user.role === 'owner' ? String(body.phone ?? c.phone ?? '').trim() : c.phone,
      auth.user.role === 'owner' ? String(body.personal_title ?? c.personal_title ?? '').trim() : c.personal_title,
      String(body.coach_level ?? c.coach_level),
      Math.max(0, Number(body.hourly_rate ?? c.hourly_rate)),
      Math.max(0, Number(body.hours_worked ?? c.hours_worked)),
      body.active !== undefined && auth.user.role === 'owner' ? (body.active ? 1 : 0) : c.active,
      nextPass,
      id
    );
    if (nextPass !== c.password_hash || (body.active !== undefined && auth.user.role === 'owner' && !body.active)) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    logActivity(auth.user.full_name, auth.user.role, `تحديث بيانات وساعات ${body.full_name || c.full_name}`);
    return sendJson(res, 200, { ok: true });
  }

  const coachHoursMatch = pathname.match(/^\/api\/admin\/coaches\/(\d+)\/hours$/);
  if (coachHoursMatch && method === 'POST') {
    const auth = requirePerm(req, res, 'coaches');
    if (!auth) return;
    if (!hasRole(auth.user, ['owner', 'admin', 'accountant'])) return sendJson(res, 403, { error: 'غير مصرح بالتعديل' });
    const id = Number(coachHoursMatch[1]);
    const body = await parseBody(req);
    const delta = Number(body.delta || 1);
    const c = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'coach'").get(id);
    if (!c) return sendJson(res, 404, { error: 'المدرب غير موجود' });
    const next = Math.max(0, Number(c.hours_worked || 0) + delta);
    db.prepare('UPDATE users SET hours_worked = ? WHERE id = ?').run(next, id);
    logActivity(auth.user.full_name, auth.user.role, `تعديل ساعات ${c.full_name} بمقدار ${delta}`);
    return sendJson(res, 200, { ok: true, hours_worked: next });
  }

  // ============ ATTENDANCE ============
  if (method === 'GET' && pathname === '/api/admin/attendance') {
    const auth = requirePerm(req, res, 'attendance');
    if (!auth) return;
    const date = urlObj.searchParams.get('date') || todayStr();
    const isCoachOnly = auth.user.role === 'coach';
    const sql = `
      SELECT s.id, s.full_name, s.level, s.sessions_used, s.sessions_total, s.coach_id,
             c.full_name AS coach_name, l.name AS location_name, a.present, a.note AS attendance_note
      FROM swimmers s
      LEFT JOIN users c ON c.id = s.coach_id
      LEFT JOIN locations l ON l.id = s.location_id
      LEFT JOIN attendance a ON a.swimmer_id = s.id AND a.session_date = ?
      WHERE s.status IN ('active', 'completed')
      ${isCoachOnly ? 'AND s.coach_id = ?' : ''}
      ORDER BY s.full_name
    `;
    return sendJson(res, 200, { date, swimmers: isCoachOnly ? db.prepare(sql).all(date, auth.user.id) : db.prepare(sql).all(date) });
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
      if (r.present) {
        db.prepare(`
          INSERT INTO attendance (swimmer_id, coach_id, session_date, present, note) VALUES (?, ?, ?, 1, ?)
          ON CONFLICT(swimmer_id, session_date) DO UPDATE SET present = 1, note = excluded.note, coach_id = excluded.coach_id
        `).run(sw.id, sw.coach_id || auth.user.id, date, String(r.note || '').trim().slice(0, 180));
      } else {
        db.prepare('DELETE FROM attendance WHERE swimmer_id = ? AND session_date = ?').run(sw.id, date);
      }
      recomputeSwimmerSessions(sw.id);
    }
    const presentCount = records.filter(x => x.present).length;
    logActivity(auth.user.full_name, auth.user.role, `حفظ حضور يوم ${date} (${presentCount} حاضر)`);
    return sendJson(res, 200, { ok: true, date, present_count: presentCount });
  }

  // ============ EVALUATIONS ============
  if (method === 'GET' && pathname === '/api/admin/evaluations') {
    const auth = requirePerm(req, res, 'evaluations');
    if (!auth) return;
    const isCoachOnly = auth.user.role === 'coach';
    const swimmers = isCoachOnly
      ? db.prepare('SELECT id, full_name, level FROM swimmers WHERE coach_id = ? ORDER BY full_name').all(auth.user.id)
      : db.prepare('SELECT id, full_name, level FROM swimmers ORDER BY full_name').all();
    const sql = `
      SELECT e.*, s.full_name AS swimmer_name, s.level AS swimmer_level, c.full_name AS coach_name
      FROM evaluations e JOIN swimmers s ON s.id = e.swimmer_id LEFT JOIN users c ON c.id = e.coach_id
      ${isCoachOnly ? 'WHERE e.coach_id = ? OR s.coach_id = ?' : ''}
      ORDER BY e.id DESC LIMIT 50
    `;
    return sendJson(res, 200, { swimmers, evaluations: isCoachOnly ? db.prepare(sql).all(auth.user.id, auth.user.id) : db.prepare(sql).all() });
  }

  if (method === 'POST' && pathname === '/api/admin/evaluations') {
    const auth = requirePerm(req, res, 'evaluations');
    if (!auth) return;
    const body = await parseBody(req);
    const sw = db.prepare('SELECT id, full_name, coach_id FROM swimmers WHERE id = ?').get(Number(body.swimmer_id));
    if (!sw || !String(body.note || '').trim()) return sendJson(res, 400, { error: 'يرجى اختيار السباح وكتابة ملاحظة' });
    if (auth.user.role === 'coach' && sw.coach_id !== auth.user.id) return sendJson(res, 403, { error: 'يمكنك تقييم سباحيك فقط' });
    db.prepare('INSERT INTO evaluations (swimmer_id, coach_id, rating, stroke_focus, note) VALUES (?, ?, ?, ?, ?)')
      .run(sw.id, auth.user.id, Math.min(5, Math.max(1, Number(body.rating || 5))), String(body.stroke_focus || 'سباحة حرة').trim(), String(body.note).trim());
    logActivity(auth.user.full_name, auth.user.role, `تقييم للسباح ${sw.full_name}`);
    return sendJson(res, 201, { ok: true });
  }

  // ============ FINANCE ============
  if (method === 'GET' && pathname === '/api/admin/finance') {
    const auth = requirePerm(req, res, 'finance');
    if (!auth) return;
    const coaches = db.prepare("SELECT id, full_name, hourly_rate, hours_worked FROM users WHERE role = 'coach' ORDER BY id").all()
      .map(c => ({ ...c, due_amount: Number(c.hourly_rate || 0) * Number(c.hours_worked || 0) }));
    const totalRevenue = db.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM payments').get().s;
    const totalPaidCoaches = db.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM coach_payouts').get().s;
    return sendJson(res, 200, {
      summary: { total_revenue: totalRevenue, total_paid_coaches: totalPaidCoaches, total_coaches_due: coaches.reduce((s, c) => s + c.due_amount, 0), net_balance: totalRevenue - totalPaidCoaches },
      payments: db.prepare('SELECT * FROM payments ORDER BY payment_date DESC, id DESC LIMIT 100').all(),
      payouts: db.prepare('SELECT * FROM coach_payouts ORDER BY payout_date DESC, id DESC LIMIT 100').all(),
      coaches,
      swimmers: db.prepare('SELECT id, full_name FROM swimmers ORDER BY full_name').all()
    });
  }

  if (method === 'POST' && pathname === '/api/admin/payments') {
    const auth = requirePerm(req, res, 'finance');
    if (!auth) return;
    const body = await parseBody(req);
    const amount = Number(body.amount);
    if (!amount || amount <= 0) return sendJson(res, 400, { error: 'أدخل مبلغًا صحيحًا' });
    const swId = body.swimmer_id ? Number(body.swimmer_id) : null;
    const sw = swId ? db.prepare('SELECT full_name FROM swimmers WHERE id = ?').get(swId) : null;
    db.prepare('INSERT INTO payments (swimmer_id, swimmer_name, amount, method, note, recorded_by) VALUES (?, ?, ?, ?, ?, ?)')
      .run(swId, sw ? sw.full_name : String(body.swimmer_name || 'إيراد عام').trim(), amount, String(body.method || 'نقدي'), String(body.note || ''), auth.user.full_name);
    logActivity(auth.user.full_name, auth.user.role, `تسجيل إيراد ${amount} ج`);
    return sendJson(res, 201, { ok: true });
  }

  const payDelMatch = pathname.match(/^\/api\/admin\/payments\/(\d+)$/);
  if (payDelMatch && method === 'DELETE') {
    const auth = requirePerm(req, res, 'finance');
    if (!auth) return;
    db.prepare('DELETE FROM payments WHERE id = ?').run(Number(payDelMatch[1]));
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/admin/payouts') {
    const auth = requirePerm(req, res, 'finance');
    if (!auth) return;
    const body = await parseBody(req);
    const c = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'coach'").get(Number(body.coach_id));
    const amount = Number(body.amount);
    if (!c || !amount || amount <= 0) return sendJson(res, 400, { error: 'بيانات الصرف غير صحيحة' });
    db.prepare('INSERT INTO coach_payouts (coach_id, coach_name, amount, hours_paid, note, recorded_by) VALUES (?, ?, ?, ?, ?, ?)')
      .run(c.id, c.full_name, amount, c.hours_worked, String(body.note || `صرف مستحقات (${c.hours_worked} س)`), auth.user.full_name);
    if (body.reset_hours) db.prepare('UPDATE users SET hours_worked = 0 WHERE id = ?').run(c.id);
    logActivity(auth.user.full_name, auth.user.role, `صرف مستحقات ${c.full_name} (${amount} ج)`);
    return sendJson(res, 201, { ok: true });
  }

  // ============ FULL OWNER CRUD: CATALOG (Packages, Locations, Schedules) ============
  if (method === 'GET' && pathname === '/api/admin/catalog') {
    const auth = requirePerm(req, res, 'catalog');
    if (!auth) return;
    return sendJson(res, 200, {
      locations: db.prepare('SELECT * FROM locations ORDER BY id').all(),
      packages: db.prepare('SELECT * FROM packages ORDER BY kind, price').all().map(formatPackage),
      schedules: db.prepare('SELECT sc.*, l.name AS location_name FROM schedules sc JOIN locations l ON l.id = sc.location_id ORDER BY sc.location_id, sc.id').all()
    });
  }

  // Packages CRUD
  if (method === 'POST' && pathname === '/api/admin/packages') {
    const auth = requirePerm(req, res, 'catalog');
    if (!auth) return;
    if (auth.user.role !== 'owner') return sendJson(res, 403, { error: 'تعديل وإضافة الباقات متاح للمدير العام فقط' });
    const b = await parseBody(req);
    const features = Array.isArray(b.features) ? b.features : String(b.features_text || '').split('\n').map(x => x.trim()).filter(Boolean);
    db.prepare('INSERT INTO packages (name, kind, sessions, price, badge, description, features_json, featured, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(String(b.name || '').trim(), b.kind === 'private' ? 'private' : 'group', Math.max(1, Number(b.sessions || 4)), Math.max(0, Number(b.price || 0)), String(b.badge || ''), String(b.description || ''), JSON.stringify(features), b.featured ? 1 : 0, b.active === false ? 0 : 1);
    logActivity(auth.user.full_name, auth.user.role, `إضافة باقة جديدة: ${b.name} (${b.price} ج)`);
    return sendJson(res, 201, { ok: true });
  }
  const pkgMatch = pathname.match(/^\/api\/admin\/packages\/(\d+)$/);
  if (pkgMatch && method === 'PATCH') {
    const auth = requirePerm(req, res, 'catalog');
    if (!auth) return;
    if (auth.user.role !== 'owner') return sendJson(res, 403, { error: 'تعديل الباقات متاح للمدير العام فقط' });
    const id = Number(pkgMatch[1]);
    const p = db.prepare('SELECT * FROM packages WHERE id = ?').get(id);
    if (!p) return sendJson(res, 404, { error: 'الباقة غير موجودة' });
    const b = await parseBody(req);
    const featuresJson = b.features_text !== undefined
      ? JSON.stringify(String(b.features_text).split('\n').map(x => x.trim()).filter(Boolean))
      : (Array.isArray(b.features) ? JSON.stringify(b.features) : p.features_json);
    db.prepare('UPDATE packages SET name = ?, kind = ?, sessions = ?, price = ?, badge = ?, description = ?, features_json = ?, featured = ?, active = ? WHERE id = ?')
      .run(String(b.name ?? p.name).trim(), b.kind ? (b.kind === 'private' ? 'private' : 'group') : p.kind, Math.max(1, Number(b.sessions ?? p.sessions)), Math.max(0, Number(b.price ?? p.price)), String(b.badge ?? p.badge), String(b.description ?? p.description), featuresJson, b.featured !== undefined ? (b.featured ? 1 : 0) : p.featured, b.active !== undefined ? (b.active ? 1 : 0) : p.active, id);
    logActivity(auth.user.full_name, auth.user.role, `تعديل باقة: ${b.name || p.name} (${b.price ?? p.price} ج)`);
    return sendJson(res, 200, { ok: true });
  }
  if (pkgMatch && method === 'DELETE') {
    const auth = requirePerm(req, res, 'catalog');
    if (!auth) return;
    if (auth.user.role !== 'owner') return sendJson(res, 403, { error: 'حذف الباقات متاح للمدير العام فقط' });
    db.prepare('UPDATE packages SET active = 0 WHERE id = ?').run(Number(pkgMatch[1]));
    logActivity(auth.user.full_name, auth.user.role, `إخفاء باقة #${pkgMatch[1]}`);
    return sendJson(res, 200, { ok: true });
  }

  // Locations CRUD
  if (method === 'POST' && pathname === '/api/admin/locations') {
    const auth = requirePerm(req, res, 'catalog');
    if (!auth) return;
    if (!hasRole(auth.user, ['owner', 'admin'])) return sendJson(res, 403, { error: 'غير مصرح' });
    const b = await parseBody(req);
    if (!b.name) return sendJson(res, 400, { error: 'اسم الفرع مطلوب' });
    db.prepare('INSERT INTO locations (name, address, pool_type, phone, active) VALUES (?, ?, ?, ?, 1)')
      .run(String(b.name).trim(), String(b.address || ''), String(b.pool_type || 'حمام سباحة مجهز'), String(b.phone || ''));
    logActivity(auth.user.full_name, auth.user.role, `إضافة فرع: ${b.name}`);
    return sendJson(res, 201, { ok: true });
  }
  const locMatch = pathname.match(/^\/api\/admin\/locations\/(\d+)$/);
  if (locMatch && method === 'PATCH') {
    const auth = requirePerm(req, res, 'catalog');
    if (!auth) return;
    if (auth.user.role !== 'owner') return sendJson(res, 403, { error: 'تعديل الفروع متاح للمدير العام فقط' });
    const id = Number(locMatch[1]);
    const l = db.prepare('SELECT * FROM locations WHERE id = ?').get(id);
    if (!l) return sendJson(res, 404, { error: 'الفرع غير موجود' });
    const b = await parseBody(req);
    db.prepare('UPDATE locations SET name = ?, address = ?, pool_type = ?, phone = ?, active = ? WHERE id = ?')
      .run(String(b.name ?? l.name).trim(), String(b.address ?? l.address), String(b.pool_type ?? l.pool_type), String(b.phone ?? l.phone), b.active !== undefined ? (b.active ? 1 : 0) : l.active, id);
    logActivity(auth.user.full_name, auth.user.role, `تعديل فرع: ${b.name || l.name}`);
    return sendJson(res, 200, { ok: true });
  }
  if (locMatch && method === 'DELETE') {
    const auth = requirePerm(req, res, 'catalog');
    if (!auth) return;
    if (auth.user.role !== 'owner') return sendJson(res, 403, { error: 'حذف الفروع متاح للمدير العام فقط' });
    db.prepare('UPDATE locations SET active = 0 WHERE id = ?').run(Number(locMatch[1]));
    return sendJson(res, 200, { ok: true });
  }

  // Schedules CRUD
  if (method === 'POST' && pathname === '/api/admin/schedules') {
    const auth = requirePerm(req, res, 'catalog');
    if (!auth) return;
    const b = await parseBody(req);
    if (!b.location_id || !b.days || !b.time_text) return sendJson(res, 400, { error: 'يرجى إكمال بيانات الموعد' });
    db.prepare('INSERT INTO schedules (location_id, days, time_text, level_group, coach_name) VALUES (?, ?, ?, ?, ?)')
      .run(Number(b.location_id), String(b.days).trim(), String(b.time_text).trim(), String(b.level_group || 'كل المستويات'), String(b.coach_name || ''));
    logActivity(auth.user.full_name, auth.user.role, `إضافة موعد تدريب: ${b.days}`);
    return sendJson(res, 201, { ok: true });
  }
  const schMatch = pathname.match(/^\/api\/admin\/schedules\/(\d+)$/);
  if (schMatch && method === 'PATCH') {
    const auth = requirePerm(req, res, 'catalog');
    if (!auth) return;
    const id = Number(schMatch[1]);
    const sc = db.prepare('SELECT * FROM schedules WHERE id = ?').get(id);
    if (!sc) return sendJson(res, 404, { error: 'الموعد غير موجود' });
    const b = await parseBody(req);
    db.prepare('UPDATE schedules SET location_id = ?, days = ?, time_text = ?, level_group = ?, coach_name = ? WHERE id = ?')
      .run(Number(b.location_id ?? sc.location_id), String(b.days ?? sc.days).trim(), String(b.time_text ?? sc.time_text).trim(), String(b.level_group ?? sc.level_group), String(b.coach_name ?? sc.coach_name), id);
    return sendJson(res, 200, { ok: true });
  }
  if (schMatch && method === 'DELETE') {
    const auth = requirePerm(req, res, 'catalog');
    if (!auth) return;
    db.prepare('DELETE FROM schedules WHERE id = ?').run(Number(schMatch[1]));
    return sendJson(res, 200, { ok: true });
  }

  // ============ STAFF & ACCOUNTS (OWNER, ADMIN, AND COACH with strict hierarchy!) ============
  if (method === 'GET' && pathname === '/api/admin/staff') {
    const auth = requirePerm(req, res, 'staff');
    if (!auth) return;
    const allowed = allowedRolesToCreate(auth.user.role);
    let rows;
    if (auth.user.role === 'owner') {
      rows = db.prepare("SELECT * FROM users ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'accountant' THEN 2 WHEN 'coach' THEN 3 ELSE 4 END, id").all();
    } else if (auth.user.role === 'admin') {
      rows = db.prepare("SELECT * FROM users WHERE role IN ('coach','swimmer') ORDER BY role, id").all();
    } else if (auth.user.role === 'coach') {
      rows = db.prepare("SELECT u.* FROM users u JOIN swimmers s ON s.user_id = u.id WHERE s.coach_id = ? ORDER BY u.id DESC").all(auth.user.id);
    } else {
      rows = [];
    }
    return sendJson(res, 200, { staff: rows.map(sanitizeUser), all_pages: ALL_PAGES, creatable_roles: allowed });
  }

  if (method === 'POST' && pathname === '/api/admin/staff') {
    const auth = requirePerm(req, res, 'staff');
    if (!auth) return;
    const allowed = allowedRolesToCreate(auth.user.role);
    if (!allowed.length) return sendJson(res, 403, { error: 'ليست لديك صلاحية إنشاء حسابات' });
    const b = await parseBody(req);
    const role = allowed.includes(b.role) ? b.role : null;
    if (!role) return sendJson(res, 403, { error: `لا يمكنك إنشاء حساب بصلاحية (${b.role})` });

    const username = String(b.username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const password = String(b.password || '');
    const fullName = String(b.full_name || '').trim();
    if (!fullName || username.length < 3 || password.length < 6) {
      return sendJson(res, 400, { error: 'الاسم، اسم مستخدم إنجليزي (3+ أحرف)، وكلمة مرور (6+ أحرف) مطلوبة' });
    }
    if (db.prepare('SELECT id FROM users WHERE lower(username) = ?').get(username)) {
      return sendJson(res, 409, { error: 'اسم المستخدم مسجل بالفعل' });
    }
    const perms = (auth.user.role === 'owner' && Array.isArray(b.permissions))
      ? b.permissions
      : (ROLE_DEFAULT_PERMS[role] || []);

    const info = db.prepare(`
      INSERT INTO users (username, email, password_hash, full_name, role, permissions_json, personal_theme, personal_title, personal_greeting, coach_level, hourly_rate, hours_worked, phone)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      username, String(b.email || '').trim(), hashPassword(password), fullName, role, JSON.stringify(perms),
      String(b.personal_theme || 'azure'), String(b.personal_title || ROLE_LABELS[role] || ''),
      String(b.personal_greeting || `أهلاً ${fullName} — مساحتك الخاصة جاهزة`),
      String(b.coach_level || ''), Number(b.hourly_rate || 0), String(b.phone || '')
    );
    const newUserId = Number(info.lastInsertRowid);

    // If a swimmer account is created from here, automatically create their swimmer profile too!
    if (role === 'swimmer') {
      const locId = b.location_id ? Number(b.location_id) : (db.prepare('SELECT id FROM locations WHERE active = 1 LIMIT 1').get()?.id || null);
      const pkg = b.package_id ? db.prepare('SELECT id, sessions FROM packages WHERE id = ?').get(Number(b.package_id)) : db.prepare('SELECT id, sessions FROM packages WHERE active = 1 LIMIT 1').get();
      const coachId = auth.user.role === 'coach' ? auth.user.id : (b.coach_id ? Number(b.coach_id) : null);
      db.prepare(`
        INSERT INTO swimmers (user_id, full_name, age, phone, level, location_id, package_id, coach_id, sessions_total, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
      `).run(newUserId, fullName, b.age ? Number(b.age) : null, String(b.phone || '').trim(), String(b.level || 'مبتدئ 1'), locId, pkg?.id || null, coachId, pkg?.sessions || 8);
    }

    logActivity(auth.user.full_name, auth.user.role, `إنشاء حساب ${ROLE_LABELS[role]}: ${fullName} (${username})`);
    return sendJson(res, 201, { id: newUserId, ok: true });
  }

  const staffMatch = pathname.match(/^\/api\/admin\/staff\/(\d+)$/);
  if (staffMatch && method === 'PATCH') {
    const auth = requirePerm(req, res, 'staff');
    if (!auth) return;
    const id = Number(staffMatch[1]);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!u) return sendJson(res, 404, { error: 'المستخدم غير موجود' });
    if (auth.user.role !== 'owner') {
      const allowed = allowedRolesToCreate(auth.user.role);
      if (!allowed.includes(u.role)) return sendJson(res, 403, { error: 'غير مصرح بتعديل هذا الحساب' });
    }
    const b = await parseBody(req);
    const nextPass = b.password && String(b.password).trim().length >= 6 ? hashPassword(b.password) : u.password_hash;
    const perms = (auth.user.role === 'owner' && Array.isArray(b.permissions)) ? JSON.stringify(b.permissions) : u.permissions_json;
    db.prepare(`
      UPDATE users SET full_name = ?, phone = ?, password_hash = ?, permissions_json = ?, personal_theme = ?,
        personal_title = ?, personal_greeting = ?, coach_level = ?, hourly_rate = ?, active = ?
      WHERE id = ?
    `).run(
      String(b.full_name ?? u.full_name).trim(), String(b.phone ?? u.phone ?? '').trim(), nextPass, perms,
      String(b.personal_theme ?? u.personal_theme), String(b.personal_title ?? u.personal_title ?? ''),
      String(b.personal_greeting ?? u.personal_greeting ?? ''), String(b.coach_level ?? u.coach_level ?? ''),
      b.hourly_rate !== undefined ? Math.max(0, Number(b.hourly_rate)) : u.hourly_rate,
      b.active !== undefined ? (b.active ? 1 : 0) : u.active, id
    );
    if (nextPass !== u.password_hash || (b.active !== undefined && !b.active)) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    logActivity(auth.user.full_name, auth.user.role, `تعديل حساب ${b.full_name || u.full_name}`);
    return sendJson(res, 200, { ok: true });
  }

  if (staffMatch && method === 'DELETE') {
    const auth = requirePerm(req, res, 'staff');
    if (!auth) return;
    if (auth.user.role !== 'owner') return sendJson(res, 403, { error: 'حذف الحسابات متاح للمدير العام فقط' });
    const id = Number(staffMatch[1]);
    if (id === auth.user.id) return sendJson(res, 400, { error: 'لا يمكنك حذف حسابك الحالي' });
    const u = db.prepare('SELECT full_name FROM users WHERE id = ?').get(id);
    if (!u) return sendJson(res, 404, { error: 'المستخدم غير موجود' });
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    logActivity(auth.user.full_name, auth.user.role, `حذف حساب ${u.full_name}`);
    return sendJson(res, 200, { ok: true });
  }

  // ============ LOGS & SETTINGS ============
  if (method === 'GET' && pathname === '/api/admin/logs') {
    const auth = requirePerm(req, res, 'logs');
    if (!auth) return;
    return sendJson(res, 200, { logs: db.prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT 100').all() });
  }

  if (method === 'GET' && pathname === '/api/admin/settings') {
    const auth = requirePerm(req, res, 'settings');
    if (!auth) return;
    return sendJson(res, 200, {
      settings: {
        academy_name: getSetting('academy_name', 'Aqua Motion Swim Academy'),
        academy_tagline: getSetting('academy_tagline', 'Swim Beyond Your Limits'),
        academy_phone: getSetting('academy_phone', ''),
        academy_whatsapp: getSetting('academy_whatsapp', ''),
        academy_email: getSetting('academy_email', ''),
        academy_hours: getSetting('academy_hours', ''),
        academy_branches_note: getSetting('academy_branches_note', 'الإسكندرية'),
        telegram_chat_id: getSetting('telegram_chat_id', ''),
        telegram_configured: Boolean(getSetting('telegram_bot_token', ''))
      }
    });
  }

  if (method === 'PATCH' && pathname === '/api/admin/settings') {
    const auth = requirePerm(req, res, 'settings');
    if (!auth) return;
    if (auth.user.role !== 'owner') return sendJson(res, 403, { error: 'متاح للمدير العام فقط' });
    const body = await parseBody(req);
    const keys = ['academy_name', 'academy_tagline', 'academy_phone', 'academy_whatsapp', 'academy_email', 'academy_hours', 'academy_branches_note', 'telegram_chat_id'];
    for (const k of keys) { if (body[k] !== undefined) setSetting(k, body[k]); }
    if (body.telegram_bot_token && String(body.telegram_bot_token).trim()) {
      setSetting('telegram_bot_token', String(body.telegram_bot_token).trim());
    }
    logActivity(auth.user.full_name, auth.user.role, 'تحديث بيانات وأرقام الأكاديمية');
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: 'المسار غير موجود' });
}

function serveStaticFile(req, res, baseDir, fallbackIndex = 'index.html') {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let reqPath = decodeURIComponent(urlObj.pathname);
  let targetDir = baseDir;
  if (reqPath.startsWith('/shared/')) { targetDir = SHARED_DIR; reqPath = reqPath.slice('/shared'.length); }
  if (reqPath === '/') reqPath = '/' + fallbackIndex;
  const fullPath = path.normalize(path.join(targetDir, reqPath));
  if (!fullPath.startsWith(targetDir)) { res.statusCode = 403; return res.end('Forbidden'); }
  if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
    const ext = path.extname(fullPath).toLowerCase();
    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    fs.createReadStream(fullPath).pipe(res);
    return;
  }
  const htmlAlt = fullPath + '.html';
  if (fs.existsSync(htmlAlt) && fs.statSync(htmlAlt).isFile()) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    fs.createReadStream(htmlAlt).pipe(res);
    return;
  }
  res.statusCode = 404; res.end('404 Not Found');
}

http.createServer(async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (urlObj.pathname.startsWith('/api/')) {
    try { await handleApi(req, res, urlObj); }
    catch (err) { sendJson(res, err.status || 500, { error: err.message || 'خطأ في الخادم' }); }
    return;
  }
  sendJson(res, 200, { service: 'Aqua Motion Official API', health: '/api/health' });
}).listen(API_PORT, HOST, () => console.log(`API -> http://localhost:${API_PORT}/api/health`));

http.createServer((req, res) => serveStaticFile(req, res, PUBLIC_SITE_DIR, 'index.html'))
  .listen(PUBLIC_PORT, HOST, () => console.log(`Website 1 -> http://localhost:${PUBLIC_PORT}`));

http.createServer((req, res) => serveStaticFile(req, res, ADMIN_SITE_DIR, 'index.html'))
  .listen(ADMIN_PORT, HOST, () => console.log(`Website 2 -> http://localhost:${ADMIN_PORT}`));
