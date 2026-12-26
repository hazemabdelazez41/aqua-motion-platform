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
      pool_type TEXT DEFAULT 'حمام أولمبي / نصف أولمبي',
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
      personal_theme TEXT NOT NULL DEFAULT 'ocean',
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

function seedIfEmpty() {
  const locCount = db.prepare('SELECT COUNT(*) AS c FROM locations').get().c;
  if (locCount > 0) return;

  const insertLoc = db.prepare(
    'INSERT INTO locations (name, address, pool_type, phone) VALUES (?, ?, ?, ?)'
  );
  const loc1 = insertLoc.run(
    'U Club المحمودية',
    'طريق المحمودية — الإسكندرية',
    'حمام مغطى ومكيف للسباحة طوال العام',
    '0100-000-0001'
  ).lastInsertRowid;
  const loc2 = insertLoc.run(
    'مركز شباب سموحة',
    'سموحة — الإسكندرية',
    'حمام نصف أولمبي مجهز بحارات تدريب',
    '0100-000-0002'
  ).lastInsertRowid;

  const insertPkg = db.prepare(
    `INSERT INTO packages (name, kind, sessions, price, badge, description, features_json, featured)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const pkgG4 = insertPkg.run(
    'جروب 4 حصص',
    'group',
    4,
    500,
    'مرنة للتجربة',
    'مناسبة للبداية الهادئة وكسر رهبة المياه في مجموعة صغيرة.',
    JSON.stringify(['4 حصص تدريبية شهريًا', 'مجموعات صغيرة العدد', 'تقييم مستوى أولي', 'متابعة منقذ ومدرب بالحارة']),
    0
  ).lastInsertRowid;
  const pkgG8 = insertPkg.run(
    'جروب 8 حصص',
    'group',
    8,
    900,
    'الأكثر اختيارًا',
    'الخيار المتوازن لإتقان المهارات الأساسية وتحسين السرعة واللياقة.',
    JSON.stringify(['حصتان أسبوعيًا (60 دقيقة)', 'تدرج واضح بين المستويات', 'بوابة شخصية لمتابعة الحضور', 'تقرير تقييم شهري من الكابتن']),
    1
  ).lastInsertRowid;
  const pkgP4 = insertPkg.run(
    'برايفت 4 حصص',
    'private',
    4,
    1300,
    'تدريب فردي',
    'تركيز كامل 1-على-1 لتصحيح التكنيك أو التجهيز السريع.',
    JSON.stringify(['4 حصص فردية خاصة', 'خطة تدريب مصممة خصيصًا لك', 'تحديد الموعد بالاتفاق مع المدرب', 'ملاحظات فنية بعد كل حصة']),
    0
  ).lastInsertRowid;
  const pkgP8 = insertPkg.run(
    'برايفت 8 حصص',
    'private',
    8,
    2400,
    'احترافي VIP',
    'أسرع مسار للتطور وإتقان الـ 4 عومات والاستعداد للبطولات.',
    JSON.stringify(['8 حصص فردية مكثفة', 'تحليل دقيق للحركة والانطلاق', 'قياس أزمنة أسبوعي', 'أولوية في اختيار الحارة والموعد']),
    0
  ).lastInsertRowid;

  const insertSch = db.prepare(
    'INSERT INTO schedules (location_id, days, time_text, level_group, coach_name) VALUES (?, ?, ?, ?, ?)'
  );
  insertSch.run(loc1, 'السبت والاثنين والأربعاء', '5:00 م — 6:00 م', 'مبتدئ 1 - 2', 'كابتن سارة محمود');
  insertSch.run(loc1, 'السبت والاثنين والأربعاء', '6:15 م — 7:15 م', 'مبتدئ 3 - 4', 'كابتن أحمد طارق');
  insertSch.run(loc1, 'الأحد والثلاثاء والخميس', '7:00 م — 8:00 م', 'متقدم 1 - 3 وبطولات', 'كابتن محمد صلاح');
  insertSch.run(loc2, 'الجمعة والسبت', '10:00 ص — 11:00 ص', 'مبتدئ 1 - 2', 'كابتن سارة محمود');
  insertSch.run(loc2, 'الأحد والثلاثاء', '5:30 م — 6:30 م', 'متوسط ومتقدم', 'كابتن أحمد طارق');

  const insertUser = db.prepare(
    `INSERT INTO users
      (username, email, password_hash, full_name, role, permissions_json, personal_theme, personal_title, personal_greeting, coach_level, hourly_rate, hours_worked, phone)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertUser.run(
    'owner',
    'owner@aquamotion.eg',
    hashPassword('aqua1234'),
    'المدير العام',
    'owner',
    JSON.stringify(ROLE_DEFAULT_PERMS.owner),
    'sapphire',
    'مؤسس ومدير الأكاديمية',
    'نظرة شاملة وهادئة على نبض Aqua Motion اليوم',
    '',
    0,
    0,
    '01000000001'
  );

  insertUser.run(
    'admin',
    'admin@aquamotion.eg',
    hashPassword('aqua1234'),
    'أحمد حسن',
    'admin',
    JSON.stringify(ROLE_DEFAULT_PERMS.admin),
    'azure',
    'منسق العمليات والتسجيل',
    'مساحتك لتنظيم الطلبات والجدول اليومي بسلاسة',
    '',
    0,
    0,
    '01000000002'
  );

  const coachSalah = insertUser.run(
    'coach',
    'salah@aquamotion.eg',
    hashPassword('aqua1234'),
    'كابتن محمد صلاح',
    'coach',
    JSON.stringify(ROLE_DEFAULT_PERMS.coach),
    'deep',
    'مدرب فرق المتقدمين والبطولات',
    'تابع أبطالك، سجل الحضور، واكتب تقييمات الحصة بسهولة',
    'متقدم 3',
    160,
    24,
    '01000000003'
  ).lastInsertRowid;

  const coachSara = insertUser.run(
    'sara',
    'sara@aquamotion.eg',
    hashPassword('aqua1234'),
    'كابتن سارة محمود',
    'coach',
    JSON.stringify(ROLE_DEFAULT_PERMS.coach),
    'mist',
    'مدربة تأسيس المبتدئين والأطفال',
    'خطوة بخطوة لبناء الثقة والمتعة داخل المياه',
    'مبتدئ 1',
    120,
    30,
    '01000000004'
  ).lastInsertRowid;

  const coachTarek = insertUser.run(
    'tarek',
    'tarek@aquamotion.eg',
    hashPassword('aqua1234'),
    'كابتن أحمد طارق',
    'coach',
    JSON.stringify(ROLE_DEFAULT_PERMS.coach),
    'cerulean',
    'مدرب المستوى المتوسط وتطوير التكنيك',
    'الهدوء والتوافق الحركي أساس كل سباح متميز',
    'مبتدئ 4',
    135,
    18,
    '01000000005'
  ).lastInsertRowid;

  insertUser.run(
    'accountant',
    'finance@aquamotion.eg',
    hashPassword('aqua1234'),
    'محمود عادل',
    'accountant',
    JSON.stringify(ROLE_DEFAULT_PERMS.accountant),
    'cobalt',
    'المسؤول المالي والخزينة',
    'لوحة مالية دقيقة للإيرادات ومستحقات المدربين',
    '',
    0,
    0,
    '01000000006'
  );

  // Personalized swimmer accounts (for Site 1 Swimmer Portal!)
  const swUserYoussef = insertUser.run(
    'youssef',
    'youssef@aquamotion.eg',
    hashPassword('swim1234'),
    'يوسف طارق',
    'swimmer',
    JSON.stringify(ROLE_DEFAULT_PERMS.swimmer),
    'azure',
    'سباح — مستوى مبتدئ 4',
    'أهلاً يا يوسف! استمر بنفس الإيقاع الهادئ والمنظم',
    '',
    0,
    0,
    '01012345678'
  ).lastInsertRowid;

  const swUserLaila = insertUser.run(
    'laila',
    'laila@aquamotion.eg',
    hashPassword('swim1234'),
    'ليلى هاني',
    'swimmer',
    JSON.stringify(ROLE_DEFAULT_PERMS.swimmer),
    'mist',
    'سباحة — مستوى مبتدئ 1',
    'أهلاً يا ليلى! كل حصة تقربك أكتر من نجمتك الأولى',
    '',
    0,
    0,
    '01198765432'
  ).lastInsertRowid;

  const swUserHamza = insertUser.run(
    'hamza',
    'hamza@aquamotion.eg',
    hashPassword('swim1234'),
    'حمزة وائل',
    'swimmer',
    JSON.stringify(ROLE_DEFAULT_PERMS.swimmer),
    'sapphire',
    'سباح — مستوى متقدم 3',
    'أهلاً يا حمزة! تركيزنا الشهر ده على الانطلاق والدوران',
    '',
    0,
    0,
    '01234567890'
  ).lastInsertRowid;

  const insertSwimmer = db.prepare(
    `INSERT INTO swimmers
      (user_id, full_name, age, phone, level, location_id, package_id, coach_id, sessions_total, sessions_used, preferred_time, personal_goal, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`
  );

  const sw1 = insertSwimmer.run(
    swUserYoussef,
    'يوسف طارق',
    11,
    '01012345678',
    'مبتدئ 4',
    loc1,
    pkgG8,
    coachTarek,
    8,
    5,
    'فترة مسائية (6 م - 7 م)',
    'إتقان التنفس الجانبي والسباحة الحرة لمسافة 50 متر بهدوء'
  ).lastInsertRowid;

  const sw2 = insertSwimmer.run(
    swUserLaila,
    'ليلى هاني',
    8,
    '01198765432',
    'مبتدئ 1',
    loc2,
    pkgG4,
    coachSara,
    4,
    2,
    'عطلة نهاية الأسبوع (الجمعة والسبت)',
    'الطفو على الظهر بثقة والانزلاق لمسافة 10 أمتار'
  ).lastInsertRowid;

  const sw3 = insertSwimmer.run(
    swUserHamza,
    'حمزة وائل',
    14,
    '01234567890',
    'متقدم 3',
    loc1,
    pkgP8,
    coachSalah,
    8,
    6,
    'فترة مسائية (7 م - 8 م)',
    'تحسين زمن 50م حرة وتجهيز الدوران السريع للبطولات'
  ).lastInsertRowid;

  // Attendance history
  const insertAtt = db.prepare(
    'INSERT INTO attendance (swimmer_id, coach_id, session_date, present, note) VALUES (?, ?, ?, ?, ?)'
  );
  const today = new Date();
  const fmtDate = offsetDays => {
    const d = new Date(today);
    d.setDate(d.getDate() - offsetDays);
    return d.toISOString().slice(0, 10);
  };
  insertAtt.run(sw1, coachTarek, fmtDate(12), 1, 'تحسن واضح في التنفس الجانبي');
  insertAtt.run(sw1, coachTarek, fmtDate(9), 1, 'التزام ممتاز بتمارين الضربات');
  insertAtt.run(sw1, coachTarek, fmtDate(6), 1, 'توازن جسم رائع');
  insertAtt.run(sw1, coachTarek, fmtDate(3), 1, 'سرعة ثابتة ومريحة');
  insertAtt.run(sw1, coachTarek, fmtDate(1), 1, 'جاهز لانتقال قريب لمتقدم 1');

  insertAtt.run(sw2, coachSara, fmtDate(7), 1, 'كسر رهبة المياه بثقة');
  insertAtt.run(sw2, coachSara, fmtDate(1), 1, 'أول طفو حر ناجح بدون مساعدة');

  insertAtt.run(sw3, coachSalah, fmtDate(10), 1, 'دوران حائط سريع');
  insertAtt.run(sw3, coachSalah, fmtDate(5), 1, 'تحمل قوي في مجموعات الفراشة');
  insertAtt.run(sw3, coachSalah, fmtDate(0), 1, 'قياس زمن ممتاز في 50م حرة');

  // Coach evaluations shown directly in each swimmer's personal portal!
  const insertEval = db.prepare(
    'INSERT INTO evaluations (swimmer_id, coach_id, rating, stroke_focus, note) VALUES (?, ?, ?, ?, ?)'
  );
  insertEval.run(
    sw1,
    coachTarek,
    5,
    'سباحة حرة (Freestyle)',
    'أداء هادئ ومتوازن يا يوسف. حاول تركز الحصة الجاية على مدّ الذراع بالكامل قبل الشد.'
  );
  insertEval.run(
    sw1,
    coachTarek,
    4,
    'سباحة الظهر',
    'وضعية الرأس ممتازة، محتاجين بس زيادة إيقاع ضربات الرجلين بشكل ثابت.'
  );
  insertEval.run(
    sw2,
    coachSara,
    5,
    'أساسيات الطفو والثقة',
    'شاطرة جدًا يا ليلى! ابتسامتك وهدوئك في المية خلّوا التطور أسرع بكتير.'
  );
  insertEval.run(
    sw3,
    coachSalah,
    5,
    'الانطلاق والدوران (Starts & Turns)',
    'رد فعل ممتاز على صافرة البداية. هنشتغل الأسبوع الجاي على أول 3 ضربات تحت المياه.'
  );

  // Payments
  const insertPay = db.prepare(
    'INSERT INTO payments (swimmer_id, swimmer_name, amount, method, note, recorded_by, payment_date) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  insertPay.run(sw1, 'يوسف طارق', 900, 'تحويل بنكي / InstaPay', 'جروب 8 حصص — U Club المحمودية', 'محمود عادل', fmtDate(14));
  insertPay.run(sw2, 'ليلى هاني', 500, 'نقدي', 'جروب 4 حصص — مركز شباب سموحة', 'محمود عادل', fmtDate(8));
  insertPay.run(sw3, 'حمزة وائل', 2400, 'تحويل بنكي / InstaPay', 'برايفت 8 حصص — تجهيز بطولات', 'محمود عادل', fmtDate(11));
  insertPay.run(null, 'تجديد مجموعة الشهر الماضي', 1800, 'محفظة إلكترونية', 'إيرادات متفرقة', 'محمود عادل', fmtDate(28));

  // Coach payout sample
  db.prepare(
    'INSERT INTO coach_payouts (coach_id, coach_name, amount, hours_paid, note, recorded_by, payout_date) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(coachSara, 'كابتن سارة محمود', 1200, 10, 'دفعة مقدمة من حساب ساعات الشهر', 'محمود عادل', fmtDate(15));

  // Sample pending registration request from public site
  db.prepare(
    `INSERT INTO registrations (name, age, phone, level, location_id, package_id, preferred_time, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('آدم كريم', 9, '01055443322', 'مبتدئ 1', loc1, pkgG8, 'فترة مسائية (5 م - 6 م)', 'يفضل البدء الأسبوع القادم');

  db.prepare(
    `INSERT INTO registrations (name, age, phone, level, location_id, package_id, preferred_time, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('مريم خالد', 12, '01122334455', 'مبتدئ 3', loc2, pkgP4, 'الأحد والثلاثاء', 'تريد التركيز على سباحة الصدر');

  // Sample renewal request from swimmer
  db.prepare(
    'INSERT INTO renewal_requests (swimmer_id, package_id, note) VALUES (?, ?, ?)'
  ).run(sw3, pkgP8, 'تجديد بنفس الموعد مع كابتن محمد صلاح');

  // Settings
  const insertSet = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
  insertSet.run('academy_name', 'Aqua Motion Swim Academy');
  insertSet.run('academy_tagline', 'Swim Beyond Your Limits');
  insertSet.run('academy_phone', '0100-000-0000');
  insertSet.run('academy_email', 'hello@aquamotion.eg');
  insertSet.run('academy_hours', 'يوميًا من 9 صباحًا حتى 10 مساءً');
  insertSet.run('telegram_bot_token', '');
  insertSet.run('telegram_chat_id', '');

  logActivity('النظام', 'system', 'تم تهيئة قاعدة البيانات بالبيانات الافتراضية لـ Aqua Motion');
}

initSchema();
seedIfEmpty();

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
