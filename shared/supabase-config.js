// إعدادات قاعدة بيانات Supabase السحابية (PostgreSQL) — تعمل على GitHub Pages وكل الأجهزة
// 1. أنشئ مشروعًا مجانيًا على https://supabase.com
// 2. افتح SQL Editor ونفّذ محتوى الملف: supabase/schema.sql
// 3. انسخ Project URL و Publishable Key (أو Anon Key) من (Connect أو Settings > API Keys) والصقهما هنا:
//    (آمن للنشر العام — جميع الجداول محمية بـ RLS وكلمات المرور مشفرة بـ bcrypt داخل الخادم)
//    ⚠️ لا تضع Secret Key (sb_secret_...) أو service_role هنا أبدًا.
window.AQUA_CLOUD_CONFIG = {
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: "",
  // اتركها false ليستخدم الموقع نفس قاعدة بيانات Supabase حتى على localhost بمجرد ملء البيانات أعلاه.
  // غيّرها إلى true إذا أردت إبقاء التشغيل المحلي على SQLite منفصلاً.
  USE_LOCAL_SQLITE_ON_LOCALHOST: false
};
