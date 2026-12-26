'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.env.AQUA_DB_PATH || path.join(__dirname, 'aqua_motion.db');
const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

const ALL_PAGES = [
  'dashboard',
  'requests',
  'renewals',
  'swimmers',
  'coaches',
  'attendance',
  'evaluations',
  'finance',
  'catalog',
  'staff',
  'logs',
  'settings'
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

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      address TEXT DEFAULT '',
      pool_type TEXT DEFAULT 'حمام سباحة مجهز',
      phone TEXT DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('group', 'private')),
      sessions INTEGER NOT NULL CHECK(sessions > 0),
      price INTEGER NOT NULL CHECK(price >= 0),
      badge TEXT DEFAULT '',
      description TEXT DEFAULT '',
      features_json TEXT NOT NULL DEFAULT '[]',
      featured INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
      days TEXT NOT NULL,
      time_text TEXT NOT NULL,
      level_group TEXT DEFAULT 'كل المستويات',
      coach_name TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      email TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('owner','admin','coach','accountant','swimmer','pending')),
      permissions_json TEXT NOT NULL DEFAULT '[]',
      personal_theme TEXT NOT NULL DEFAULT 'azure',
      personal_title TEXT DEFAULT '',
      personal_greeting TEXT DEFAULT '',
      coach_level TEXT DEFAULT '',
      hourly_rate REAL NOT NULL DEFAULT 0,
      hours_worked REAL NOT NULL DEFAULT 0,
      phone TEXT DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS swimmers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
      full_name TEXT NOT NULL,
      age INTEGER,
      phone TEXT NOT NULL,
      level TEXT NOT NULL,
      location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
      package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL,
      coach_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      sessions_total INTEGER NOT NULL DEFAULT 8,
      sessions_used INTEGER NOT NULL DEFAULT 0,
      preferred_time TEXT DEFAULT '',
      personal_goal TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'paused', 'completed')),
      joined_at TEXT NOT NULL DEFAULT (date('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS registrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      age INTEGER,
      phone TEXT NOT NULL,
      level TEXT NOT NULL,
      location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
      package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
      preferred_time TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      swimmer_id INTEGER REFERENCES swimmers(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      swimmer_id INTEGER NOT NULL REFERENCES swimmers(id) ON DELETE CASCADE,
      coach_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      session_date TEXT NOT NULL,
      present INTEGER NOT NULL DEFAULT 1,
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      UNIQUE(swimmer_id, session_date)
    );

    CREATE TABLE IF NOT EXISTS evaluations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      swimmer_id INTEGER NOT NULL REFERENCES swimmers(id) ON DELETE CASCADE,
      coach_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      stroke_focus TEXT DEFAULT 'سباحة حرة',
      note TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      swimmer_id INTEGER REFERENCES swimmers(id) ON DELETE SET NULL,
      swimmer_name TEXT NOT NULL,
      amount REAL NOT NULL CHECK(amount > 0),
      method TEXT NOT NULL,
      note TEXT DEFAULT '',
      recorded_by TEXT DEFAULT '',
      payment_date TEXT NOT NULL DEFAULT (date('now', 'localtime')),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS coach_payouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      coach_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      coach_name TEXT NOT NULL,
      amount REAL NOT NULL CHECK(amount > 0),
      hours_paid REAL NOT NULL DEFAULT 0,
      note TEXT DEFAULT '',
      recorded_by TEXT DEFAULT '',
      payout_date TEXT NOT NULL DEFAULT (date('now', 'localtime')),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS renewal_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      swimmer_id INTEGER NOT NULL REFERENCES swimmers(id) ON DELETE CASCADE,
      package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
      note TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}

function logActivity(actorName, actorRole, action) {
  db.prepare(
    'INSERT INTO activity_logs (actor_name, actor_role, action) VALUES (?, ?, ?)'
  ).run(actorName || 'النظام', actorRole || 'system', action);
}

// Seed ONLY clean official base structure (ZERO demo accounts, ZERO fake swimmers/payments!)
function seedOfficialDefaults() {
  const locCount = db.prepare('SELECT COUNT(*) AS c FROM locations').get().c;
  if (locCount === 0) {
    const insertLoc = db.prepare(
      'INSERT INTO locations (name, address, pool_type, phone) VALUES (?, ?, ?, ?)'
    );
    insertLoc.run('U Club المحمودية', 'طريق المحمودية — الإسكندرية', 'حمام مغطى ومكيف طوال العام', '');
    insertLoc.run('مركز شباب سموحة', 'سموحة — الإسكندرية', 'حمام نصف أولمبي مجهز بحارات تدريب', '');
  }

  const pkgCount = db.prepare('SELECT COUNT(*) AS c FROM packages').get().c;
  if (pkgCount === 0) {
    const insertPkg = db.prepare(
      `INSERT INTO packages (name, kind, sessions, price, badge, description, features_json, featured)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertPkg.run('جروب 4 حصص', 'group', 4, 500, 'مرنة', 'مجموعة صغيرة لتأسيس المهارات بهدوء.', JSON.stringify(['4 حصص تدريبية شهريًا', 'مجموعات صغيرة العدد', 'تقييم مستوى أولي']), 0);
    insertPkg.run('جروب 8 حصص', 'group', 8, 900, 'الأكثر اختيارًا', 'تدرج متوازن لتحسين السرعة والتكنيك.', JSON.stringify(['حصتان أسبوعيًا', 'بوابة شخصية لكل سباح', 'تقرير تقييم من المدرب']), 1);
    insertPkg.run('برايفت 4 حصص', 'private', 4, 1300, 'تدريب فردي', 'تركيز كامل 1-على-1 لتصحيح التكنيك.', JSON.stringify(['4 حصص فردية خاصة', 'خطة تدريب مخصصة', 'ملاحظات فنية بعد كل حصة']), 0);
    insertPkg.run('برايفت 8 حصص', 'private', 8, 2400, 'احترافي', 'أسرع مسار للتطور وإتقان الـ 4 عومات.', JSON.stringify(['8 حصص فردية مكثفة', 'تحليل حركة وقياس أزمنة', 'مرونة في تحديد المواعيد']), 0);
  }

  const setCount = db.prepare('SELECT COUNT(*) AS c FROM settings').get().c;
  if (setCount === 0) {
    const insertSet = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    insertSet.run('academy_name', 'Aqua Motion Swim Academy');
    insertSet.run('academy_tagline', 'Swim Beyond Your Limits');
    insertSet.run('academy_phone', '');
    insertSet.run('academy_whatsapp', '');
    insertSet.run('academy_email', '');
    insertSet.run('academy_hours', 'يوميًا من 9 صباحًا حتى 10 مساءً');
    insertSet.run('academy_branches_note', 'الإسكندرية');
    insertSet.run('telegram_bot_token', '');
    insertSet.run('telegram_chat_id', '');
    logActivity('النظام', 'system', 'تم تجهيز النظام الرسمي — بانتظار إعداد حساب المدير العام (Owner)');
  }
}

initSchema();
seedOfficialDefaults();

module.exports = {
  db,
  DB_PATH,
  ALL_PAGES,
  ROLE_DEFAULT_PERMS,
  ROLE_LABELS,
  hashPassword,
  verifyPassword,
  logActivity
};
