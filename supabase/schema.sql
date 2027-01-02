-- ============================================================================
-- Aqua Motion Swim Academy — Production Supabase (PostgreSQL) Database & Auth
-- ============================================================================
-- Self-contained database for Website 1 (Public + Swimmer Portal) &
-- Website 2 (Management + Role-Based Workspaces) — ZERO demo accounts.
--
-- Security architecture:
--   * Passwords hashed server-side with pgcrypto bcrypt (gen_salt('bf', 10)).
--   * Sessions stored server-side with 256-bit random tokens & 7-day expiry.
--   * RLS enabled on EVERY table with NO direct anon/authenticated policies.
--   * All access goes exclusively through public.aqua_rpc(), which validates
--     session tokens, active status, role hierarchy, and page permissions.
--   * Zero Service Role key needed in the browser or GitHub Pages.
--
-- Setup:
--   1. Open your Supabase project -> SQL Editor -> New query.
--   2. Paste this entire file and click "Run".
--   3. Copy Project URL & Anon Public Key into shared/supabase-config.js.
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

do $$
begin
  create extension if not exists pg_net;
exception when others then
  -- pg_net is optional (used only for Telegram notifications)
  null;
end $$;

-- ============================================================================
-- TABLES
-- ============================================================================

create table if not exists public.locations (
  id bigint generated always as identity primary key,
  name text not null,
  address text not null default '',
  pool_type text not null default 'حمام سباحة مجهز',
  phone text not null default '',
  active boolean not null default true
);

create table if not exists public.packages (
  id bigint generated always as identity primary key,
  name text not null,
  kind text not null check (kind in ('group', 'private')),
  sessions int not null check (sessions > 0),
  price int not null check (price >= 0),
  badge text not null default '',
  description text not null default '',
  features jsonb not null default '[]'::jsonb,
  featured boolean not null default false,
  active boolean not null default true
);

create table if not exists public.schedules (
  id bigint generated always as identity primary key,
  location_id bigint not null references public.locations(id) on delete cascade,
  days text not null,
  time_text text not null,
  level_group text not null default 'كل المستويات',
  coach_name text not null default ''
);

create table if not exists public.app_users (
  id bigint generated always as identity primary key,
  username text not null,
  email text not null default '',
  password_hash text not null,
  full_name text not null,
  role text not null check (role in ('owner', 'admin', 'coach', 'accountant', 'swimmer', 'pending')),
  permissions jsonb not null default '[]'::jsonb,
  personal_theme text not null default 'azure',
  personal_title text not null default '',
  personal_greeting text not null default '',
  coach_level text not null default '',
  hourly_rate numeric not null default 0,
  hours_worked numeric not null default 0,
  phone text not null default '',
  active boolean not null default true,
  last_login_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_app_users_username_lower
  on public.app_users (lower(username));

create index if not exists idx_app_users_email_lower
  on public.app_users (lower(email)) where email <> '';

create table if not exists public.app_sessions (
  token text primary key,
  user_id bigint not null references public.app_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists idx_app_sessions_user_id on public.app_sessions (user_id);
create index if not exists idx_app_sessions_expires_at on public.app_sessions (expires_at);

create table if not exists public.swimmers (
  id bigint generated always as identity primary key,
  user_id bigint unique references public.app_users(id) on delete set null,
  full_name text not null,
  age int,
  phone text not null default '',
  level text not null default 'مبتدئ 1',
  location_id bigint references public.locations(id) on delete set null,
  package_id bigint references public.packages(id) on delete set null,
  coach_id bigint references public.app_users(id) on delete set null,
  sessions_total int not null default 8,
  sessions_used int not null default 0,
  preferred_time text not null default '',
  personal_goal text not null default '',
  status text not null default 'active' check (status in ('active', 'paused', 'completed')),
  joined_at date not null default current_date
);

create table if not exists public.registrations (
  id bigint generated always as identity primary key,
  name text not null check (length(name) between 2 and 80),
  age int,
  phone text not null check (phone ~ '^01[0125][0-9]{8}$'),
  level text not null,
  location_id bigint not null references public.locations(id) on delete cascade,
  package_id bigint not null references public.packages(id) on delete cascade,
  preferred_time text not null default '',
  notes text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  swimmer_id bigint references public.swimmers(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.attendance (
  id bigint generated always as identity primary key,
  swimmer_id bigint not null references public.swimmers(id) on delete cascade,
  coach_id bigint references public.app_users(id) on delete set null,
  session_date date not null default current_date,
  present boolean not null default true,
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (swimmer_id, session_date)
);

create table if not exists public.evaluations (
  id bigint generated always as identity primary key,
  swimmer_id bigint not null references public.swimmers(id) on delete cascade,
  coach_id bigint references public.app_users(id) on delete set null,
  rating int not null check (rating between 1 and 5),
  stroke_focus text not null default 'سباحة حرة',
  note text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.payments (
  id bigint generated always as identity primary key,
  swimmer_id bigint references public.swimmers(id) on delete set null,
  swimmer_name text not null,
  amount numeric not null check (amount > 0),
  method text not null,
  note text not null default '',
  recorded_by text not null default '',
  payment_date date not null default current_date,
  created_at timestamptz not null default now()
);

create table if not exists public.coach_payouts (
  id bigint generated always as identity primary key,
  coach_id bigint references public.app_users(id) on delete set null,
  coach_name text not null,
  amount numeric not null check (amount > 0),
  hours_paid numeric not null default 0,
  note text not null default '',
  recorded_by text not null default '',
  payout_date date not null default current_date,
  created_at timestamptz not null default now()
);

create table if not exists public.renewal_requests (
  id bigint generated always as identity primary key,
  swimmer_id bigint not null references public.swimmers(id) on delete cascade,
  package_id bigint not null references public.packages(id) on delete cascade,
  note text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

create table if not exists public.activity_logs (
  id bigint generated always as identity primary key,
  actor_name text not null,
  actor_role text not null,
  action text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.settings (
  key text primary key,
  value text not null
);

-- ============================================================================
-- ROW LEVEL SECURITY LOCKDOWN (No direct PostgREST access to any table)
-- ============================================================================

alter table public.locations enable row level security;
alter table public.packages enable row level security;
alter table public.schedules enable row level security;
alter table public.app_users enable row level security;
alter table public.app_sessions enable row level security;
alter table public.swimmers enable row level security;
alter table public.registrations enable row level security;
alter table public.attendance enable row level security;
alter table public.evaluations enable row level security;
alter table public.payments enable row level security;
alter table public.coach_payouts enable row level security;
alter table public.renewal_requests enable row level security;
alter table public.activity_logs enable row level security;
alter table public.settings enable row level security;

revoke all on table
  public.locations,
  public.packages,
  public.schedules,
  public.app_users,
  public.app_sessions,
  public.swimmers,
  public.registrations,
  public.attendance,
  public.evaluations,
  public.payments,
  public.coach_payouts,
  public.renewal_requests,
  public.activity_logs,
  public.settings
from anon, authenticated;

-- ============================================================================
-- INTERNAL HELPERS (NOT callable directly by anon/authenticated)
-- ============================================================================

create or replace function public._aqua_all_pages() returns jsonb
language sql immutable set search_path = public
as $$
  select '["dashboard","requests","renewals","swimmers","coaches","attendance","evaluations","finance","catalog","staff","logs","settings"]'::jsonb;
$$;

create or replace function public._aqua_default_perms(p_role text) returns jsonb
language sql immutable set search_path = public
as $$
  select case p_role
    when 'owner' then public._aqua_all_pages()
    when 'admin' then '["dashboard","requests","renewals","swimmers","coaches","attendance","catalog","staff","logs"]'::jsonb
    when 'coach' then '["dashboard","swimmers","attendance","evaluations","staff"]'::jsonb
    when 'accountant' then '["dashboard","finance","coaches","swimmers","renewals"]'::jsonb
    when 'swimmer' then '["portal"]'::jsonb
    else '[]'::jsonb
  end;
$$;

create or replace function public._aqua_role_label(p_role text) returns text
language sql immutable set search_path = public
as $$
  select case p_role
    when 'owner' then 'المدير العام'
    when 'admin' then 'مسؤول إداري'
    when 'coach' then 'مدرب سباحة'
    when 'accountant' then 'محاسب مالي'
    when 'swimmer' then 'سباح'
    when 'pending' then 'قيد التفعيل'
    else p_role
  end;
$$;

create or replace function public._aqua_allowed_roles(p_actor_role text) returns jsonb
language sql immutable set search_path = public
as $$
  select case p_actor_role
    when 'owner' then '["owner","admin","accountant","coach","swimmer"]'::jsonb
    when 'admin' then '["coach","swimmer"]'::jsonb
    when 'coach' then '["swimmer"]'::jsonb
    else '[]'::jsonb
  end;
$$;

create or replace function public._aqua_clean_username(p_raw text) returns text
language sql immutable set search_path = public
as $$
  select regexp_replace(lower(btrim(coalesce(p_raw, ''))), '[^a-z0-9._-]', '', 'g');
$$;

create or replace function public._aqua_hash_password(p_password text) returns text
language sql volatile security definer set search_path = public, extensions
as $$
  select crypt(coalesce(p_password, ''), gen_salt('bf', 10));
$$;

create or replace function public._aqua_verify_password(p_password text, p_hash text) returns boolean
language sql stable security definer set search_path = public, extensions
as $$
  select coalesce(p_hash, '') <> '' and crypt(coalesce(p_password, ''), p_hash) = p_hash;
$$;

create or replace function public._aqua_sanitize_user(u public.app_users) returns jsonb
language sql immutable set search_path = public
as $$
  select jsonb_build_object(
    'id', u.id,
    'username', u.username,
    'email', coalesce(u.email, ''),
    'full_name', u.full_name,
    'role', u.role,
    'role_label', public._aqua_role_label(u.role),
    'permissions', case when jsonb_typeof(u.permissions) = 'array' then u.permissions else public._aqua_default_perms(u.role) end,
    'personal_theme', coalesce(nullif(u.personal_theme, ''), 'azure'),
    'personal_title', coalesce(u.personal_title, ''),
    'personal_greeting', coalesce(u.personal_greeting, ''),
    'coach_level', coalesce(u.coach_level, ''),
    'hourly_rate', coalesce(u.hourly_rate, 0)::float8,
    'hours_worked', coalesce(u.hours_worked, 0)::float8,
    'phone', coalesce(u.phone, ''),
    'active', u.active,
    'last_login_at', u.last_login_at,
    'created_at', u.created_at
  );
$$;

create or replace function public._aqua_get_setting(p_key text, p_fallback text default '') returns text
language sql stable security definer set search_path = public
as $$
  select coalesce((select value from public.settings where key = p_key), p_fallback);
$$;

create or replace function public._aqua_set_setting(p_key text, p_value text) returns void
language sql volatile security definer set search_path = public
as $$
  insert into public.settings (key, value) values (p_key, coalesce(p_value, ''))
  on conflict (key) do update set value = excluded.value;
$$;

create or replace function public._aqua_log(p_actor text, p_role text, p_action text) returns void
language sql volatile security definer set search_path = public
as $$
  insert into public.activity_logs (actor_name, actor_role, action)
  values (coalesce(nullif(p_actor, ''), 'النظام'), coalesce(nullif(p_role, ''), 'system'), p_action);
$$;

create or replace function public._aqua_has_perm(u public.app_users, p_perm text) returns boolean
language sql immutable set search_path = public
as $$
  select u.role = 'owner' or (jsonb_typeof(u.permissions) = 'array' and u.permissions ? p_perm);
$$;

create or replace function public._aqua_create_session(p_user_id bigint) returns text
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  v_token text;
begin
  delete from public.app_sessions where expires_at < now();
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into public.app_sessions (token, user_id, expires_at)
  values (v_token, p_user_id, now() + interval '7 days');
  return v_token;
end $$;

create or replace function public._aqua_get_auth_user(p_token text) returns public.app_users
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_session record;
  v_user public.app_users;
begin
  if coalesce(btrim(p_token), '') = '' then
    return null;
  end if;
  select token, user_id, expires_at into v_session
  from public.app_sessions
  where token = btrim(p_token);

  if not found then
    return null;
  end if;

  if v_session.expires_at < now() then
    delete from public.app_sessions where token = v_session.token;
    return null;
  end if;

  select * into v_user
  from public.app_users
  where id = v_session.user_id and active = true;

  if not found then
    delete from public.app_sessions where token = v_session.token;
    return null;
  end if;

  return v_user;
end $$;

create or replace function public._aqua_recompute_swimmer_sessions(p_swimmer_id bigint) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_count int;
  v_total int;
  v_status text;
begin
  select count(*)::int into v_count
  from public.attendance where swimmer_id = p_swimmer_id and present = true;

  select sessions_total, status into v_total, v_status
  from public.swimmers where id = p_swimmer_id;

  if not found then return; end if;

  if v_status <> 'paused' then
    v_status := case when v_count >= v_total then 'completed' else 'active' end;
  end if;

  update public.swimmers
  set sessions_used = v_count, status = v_status
  where id = p_swimmer_id;
end $$;

create or replace function public._aqua_swimmer_full(p_swimmer_id bigint) returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', s.id,
    'user_id', s.user_id,
    'full_name', s.full_name,
    'age', s.age,
    'phone', s.phone,
    'level', s.level,
    'location_id', s.location_id,
    'package_id', s.package_id,
    'coach_id', s.coach_id,
    'sessions_total', s.sessions_total,
    'sessions_used', s.sessions_used,
    'preferred_time', s.preferred_time,
    'personal_goal', s.personal_goal,
    'status', s.status,
    'joined_at', s.joined_at,
    'location_name', l.name,
    'location_address', l.address,
    'location_pool', l.pool_type,
    'package_name', p.name,
    'package_kind', p.kind,
    'package_price', p.price,
    'package_sessions', p.sessions,
    'coach_name', c.full_name,
    'coach_phone', c.phone,
    'coach_specialty', c.coach_level,
    'coach_title', c.personal_title,
    'portal_username', u.username
  )
  from public.swimmers s
  left join public.locations l on l.id = s.location_id
  left join public.packages p on p.id = s.package_id
  left join public.app_users c on c.id = s.coach_id
  left join public.app_users u on u.id = s.user_id
  where s.id = p_swimmer_id;
$$;

create or replace function public._aqua_create_portal_user(
  p_swimmer_id bigint,
  p_username_input text,
  p_password_input text
) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  v_sw public.swimmers;
  v_username text;
  v_pass text;
  v_new_id bigint;
  v_first text;
begin
  select * into v_sw from public.swimmers where id = p_swimmer_id;
  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'السباح غير موجود');
  end if;
  if v_sw.user_id is not null then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'السباح لديه حساب بوابة بالفعل');
  end if;

  v_username := public._aqua_clean_username(coalesce(nullif(p_username_input, ''), 'sw_' || v_sw.id::text));
  if length(v_username) < 3 then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'اسم المستخدم يجب أن يكون 3 أحرف إنجليزية على الأقل');
  end if;

  v_pass := coalesce(p_password_input, '');
  if length(v_pass) < 6 then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'كلمة المرور يجب أن تكون 6 أحرف على الأقل');
  end if;

  if exists(select 1 from public.app_users where lower(username) = v_username) then
    return jsonb_build_object('ok', false, 'status', 409, 'error', 'اسم المستخدم مستخدم بالفعل');
  end if;

  v_first := split_part(btrim(v_sw.full_name), ' ', 1);

  insert into public.app_users (
    username, password_hash, full_name, role, permissions,
    personal_theme, personal_title, personal_greeting, phone
  ) values (
    v_username,
    public._aqua_hash_password(v_pass),
    v_sw.full_name,
    'swimmer',
    public._aqua_default_perms('swimmer'),
    'azure',
    'سباح — ' || v_sw.level,
    'أهلاً يا ' || v_first || '! دي مساحتك الخاصة لمتابعة تقدمك خطوة بخطوة',
    coalesce(v_sw.phone, '')
  ) returning id into v_new_id;

  update public.swimmers set user_id = v_new_id where id = v_sw.id;

  return jsonb_build_object('ok', true, 'userId', v_new_id, 'username', v_username);
end $$;

create or replace function public._aqua_ok(p_data jsonb) returns jsonb
language sql immutable set search_path = public
as $$
  select jsonb_build_object('ok', true, 'status', 200, 'data', p_data);
$$;

create or replace function public._aqua_err(p_status int, p_error text) returns jsonb
language sql immutable set search_path = public
as $$
  select jsonb_build_object('ok', false, 'status', p_status, 'error', p_error);
$$;

create or replace function public._aqua_notify_telegram(p_text text) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_token text;
  v_chat text;
begin
  v_token := btrim(public._aqua_get_setting('telegram_bot_token', ''));
  v_chat := btrim(public._aqua_get_setting('telegram_chat_id', ''));
  if v_token = '' or v_chat = '' then return; end if;
  perform net.http_post(
    url := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
    body := jsonb_build_object('chat_id', v_chat, 'text', p_text)
  );
exception when others then
  -- Do not fail registrations if Telegram or pg_net is unavailable
  null;
end $$;

-- ============================================================================
-- SINGLE HARDENED RPC API GATEWAY
-- ============================================================================

create or replace function public.aqua_rpc(
  p_action text,
  p_payload jsonb default '{}'::jsonb,
  p_token text default ''
) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  b jsonb := coalesce(p_payload, '{}'::jsonb);
  v_user public.app_users;
  v_target public.app_users;
  v_sw public.swimmers;
  v_loc public.locations;
  v_pkg public.packages;
  v_reg public.registrations;
  v_ren public.renewal_requests;
  v_sch public.schedules;
  v_count int;
  v_id bigint;
  v_sw_id bigint;
  v_new_uid bigint;
  v_username text;
  v_email text;
  v_password text;
  v_full_name text;
  v_phone text;
  v_role text;
  v_token text;
  v_perms jsonb;
  v_allowed jsonb;
  v_features jsonb;
  v_is_coach boolean;
  v_is_money boolean;
  v_date date;
  v_rec jsonb;
  v_delta numeric;
  v_amount numeric;
  v_portal_res jsonb;
  v_portal_acc jsonb := null;
  v_tmp text;
  v_k text;
  v_total_rev numeric;
  v_total_paid numeric;
  v_total_due numeric;
begin
  -- ── 1. HEALTH ─────────────────────────────────────────────────────────────
  if p_action = 'health' then
    return public._aqua_ok(jsonb_build_object('ok', true, 'service', 'Aqua Motion Supabase API', 'mode', 'supabase'));
  end if;

  -- ── 2. FIRST-TIME OWNER SETUP ─────────────────────────────────────────────
  if p_action = 'auth_setup_status' then
    select count(*)::int into v_count from public.app_users;
    return public._aqua_ok(jsonb_build_object('needs_setup', v_count = 0));
  end if;

  if p_action = 'auth_setup_owner' then
    -- Prevent race condition where two visitors submit owner setup at the exact same moment
    perform pg_advisory_xact_lock(982341201);
    select count(*)::int into v_count from public.app_users;
    if v_count > 0 then
      return public._aqua_err(403, 'تم إعداد حساب المدير العام بالفعل — يرجى تسجيل الدخول');
    end if;

    v_full_name := btrim(coalesce(b->>'full_name', ''));
    v_username := public._aqua_clean_username(b->>'username');
    v_password := coalesce(b->>'password', '');
    v_phone := btrim(coalesce(b->>'phone', ''));
    v_email := lower(btrim(coalesce(b->>'email', '')));

    if length(v_full_name) < 2 then
      return public._aqua_err(400, 'يرجى إدخال اسم المدير العام');
    end if;
    if length(v_username) < 3 then
      return public._aqua_err(400, 'اسم المستخدم يجب أن يكون 3 أحرف إنجليزية على الأقل');
    end if;
    if length(v_password) < 6 then
      return public._aqua_err(400, 'كلمة المرور يجب أن تكون 6 أحرف على الأقل');
    end if;

    insert into public.app_users (
      username, email, password_hash, full_name, role, permissions,
      personal_theme, personal_title, personal_greeting, phone, last_login_at
    ) values (
      v_username, v_email, public._aqua_hash_password(v_password), v_full_name, 'owner',
      public._aqua_default_perms('owner'), 'sapphire',
      'المدير العام للأكاديمية',
      'أهلاً ' || v_full_name || ' — تحكم كامل في منصة Aqua Motion',
      v_phone, now()
    ) returning * into v_target;

    v_token := public._aqua_create_session(v_target.id);
    perform public._aqua_log(v_full_name, 'owner', 'تم إنشاء حساب المدير العام الرسمي وبدء تشغيل المنصة');
    return public._aqua_ok(jsonb_build_object('token', v_token, 'user', public._aqua_sanitize_user(v_target)));
  end if;

  -- ── 3. AUTH: LOGIN / LOGOUT ───────────────────────────────────────────────
  if p_action = 'auth_login' then
    v_tmp := lower(btrim(coalesce(nullif(b->>'username', ''), b->>'email', '')));
    v_password := coalesce(b->>'password', '');
    if v_tmp = '' or v_password = '' then
      return public._aqua_err(400, 'يرجى إدخال اسم المستخدم وكلمة المرور');
    end if;

    select * into v_target
    from public.app_users
    where active = true
      and (lower(username) = v_tmp or (email <> '' and lower(email) = v_tmp))
    limit 1;

    if not found or not public._aqua_verify_password(v_password, v_target.password_hash) then
      return public._aqua_err(401, 'بيانات الدخول غير صحيحة');
    end if;

    update public.app_users set last_login_at = now() where id = v_target.id;
    v_target.last_login_at := now();
    v_token := public._aqua_create_session(v_target.id);
    perform public._aqua_log(v_target.full_name, v_target.role, 'تسجيل دخول (' || v_target.username || ')');
    return public._aqua_ok(jsonb_build_object('token', v_token, 'user', public._aqua_sanitize_user(v_target)));
  end if;

  if p_action = 'auth_logout' then
    if coalesce(btrim(p_token), '') <> '' then
      delete from public.app_sessions where token = btrim(p_token);
    end if;
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  -- ── 4. PUBLIC OVERVIEW & REGISTRATION ─────────────────────────────────────
  if p_action = 'public_overview' then
    return public._aqua_ok(jsonb_build_object(
      'academy', jsonb_build_object(
        'name', public._aqua_get_setting('academy_name', 'Aqua Motion Swim Academy'),
        'tagline', public._aqua_get_setting('academy_tagline', 'Swim Beyond Your Limits'),
        'phone', public._aqua_get_setting('academy_phone', ''),
        'whatsapp', public._aqua_get_setting('academy_whatsapp', ''),
        'email', public._aqua_get_setting('academy_email', ''),
        'hours', public._aqua_get_setting('academy_hours', ''),
        'branches_note', public._aqua_get_setting('academy_branches_note', 'الإسكندرية')
      ),
      'stats', jsonb_build_object(
        'swimmers', (select count(*)::int from public.swimmers),
        'coaches', (select count(*)::int from public.app_users where role = 'coach' and active = true),
        'branches', (select count(*)::int from public.locations where active = true),
        'sessions_logged', (select count(*)::int from public.attendance where present = true)
      ),
      'locations', coalesce((select jsonb_agg(to_jsonb(l) order by l.id) from public.locations l where l.active = true), '[]'::jsonb),
      'packages', coalesce((select jsonb_agg(to_jsonb(p) order by p.kind, p.price) from public.packages p where p.active = true), '[]'::jsonb),
      'schedules', coalesce((
        select jsonb_agg(to_jsonb(sc) || jsonb_build_object('location_name', l.name) order by sc.location_id, sc.id)
        from public.schedules sc join public.locations l on l.id = sc.location_id
        where l.active = true
      ), '[]'::jsonb),
      'coaches', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', u.id, 'full_name', u.full_name, 'personal_title', u.personal_title,
          'coach_level', u.coach_level, 'personal_theme', u.personal_theme
        ) order by u.id)
        from public.app_users u where u.role = 'coach' and u.active = true
      ), '[]'::jsonb)
    ));
  end if;

  if p_action = 'public_register' then
    v_full_name := btrim(coalesce(b->>'name', ''));
    v_phone := btrim(coalesce(b->>'phone', ''));
    if length(v_full_name) < 2 or length(v_full_name) > 80 then
      return public._aqua_err(400, 'يرجى إدخال اسم صحيح');
    end if;
    if v_phone !~ '^01[0125][0-9]{8}$' then
      return public._aqua_err(400, 'يرجى إدخال رقم موبايل مصري صحيح (01xxxxxxxxx)');
    end if;

    select * into v_loc from public.locations where id = nullif(b->>'location_id', '')::bigint and active = true;
    select * into v_pkg from public.packages where id = nullif(b->>'package_id', '')::bigint and active = true;
    if v_loc.id is null or v_pkg.id is null then
      return public._aqua_err(400, 'يرجى اختيار فرع وباقة صحيحين');
    end if;

    insert into public.registrations (name, age, phone, level, location_id, package_id, preferred_time, notes)
    values (
      v_full_name,
      nullif(b->>'age', '')::int,
      v_phone,
      coalesce(nullif(btrim(b->>'level'), ''), 'مبتدئ 1'),
      v_loc.id,
      v_pkg.id,
      btrim(coalesce(b->>'preferred_time', '')),
      btrim(coalesce(b->>'notes', ''))
    ) returning id into v_id;

    perform public._aqua_log(v_full_name, 'visitor', 'طلب اشتراك جديد: ' || v_full_name || ' — ' || v_pkg.name || ' (' || v_loc.name || ')');
    perform public._aqua_notify_telegram(
      E'طلب اشتراك جديد في Aqua Motion\nالاسم: ' || v_full_name ||
      E'\nالمستوى: ' || coalesce(nullif(btrim(b->>'level'), ''), 'مبتدئ 1') ||
      E'\nالموبايل: ' || v_phone ||
      E'\nالفرع: ' || v_loc.name ||
      E'\nالباقة: ' || v_pkg.name || ' (' || v_pkg.price::text || ' ج)'
    );

    return public._aqua_ok(jsonb_build_object(
      'id', v_id,
      'message', 'تم استلام طلبك بنجاح يا ' || v_full_name || '! سيتواصل معك فريق الأكاديمية قريبًا.'
    ));
  end if;

  -- ── 5. AUTHENTICATION GUARD FOR ALL REMAINING ACTIONS ─────────────────────
  v_user := public._aqua_get_auth_user(p_token);
  if v_user.id is null then
    return public._aqua_err(401, 'يرجى تسجيل الدخول أولاً');
  end if;

  v_is_coach := (v_user.role = 'coach');
  v_is_money := (v_user.role in ('owner', 'accountant'));

  -- ── 6. CURRENT USER PROFILE ───────────────────────────────────────────────
  if p_action = 'auth_me' then
    return public._aqua_ok(jsonb_build_object('user', public._aqua_sanitize_user(v_user)));
  end if;

  if p_action = 'auth_preferences' then
    v_tmp := case when coalesce(b->>'personal_theme', '') in ('sapphire','azure','cerulean','cobalt','deep','mist')
      then b->>'personal_theme' else v_user.personal_theme end;
    update public.app_users
    set personal_theme = v_tmp,
        personal_greeting = case when b ? 'personal_greeting' then left(btrim(coalesce(b->>'personal_greeting', '')), 140) else personal_greeting end
    where id = v_user.id
    returning * into v_target;
    return public._aqua_ok(jsonb_build_object('user', public._aqua_sanitize_user(v_target)));
  end if;

  if p_action = 'auth_change_password' then
    v_password := coalesce(b->>'new_password', '');
    if length(v_password) < 6 then
      return public._aqua_err(400, 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل');
    end if;
    if not public._aqua_verify_password(coalesce(b->>'current_password', ''), v_user.password_hash) then
      return public._aqua_err(400, 'كلمة المرور الحالية غير صحيحة');
    end if;
    update public.app_users set password_hash = public._aqua_hash_password(v_password) where id = v_user.id;
    -- Revoke all other sessions on password change
    delete from public.app_sessions where user_id = v_user.id and token <> btrim(p_token);
    perform public._aqua_log(v_user.full_name, v_user.role, 'تغيير كلمة المرور الخاصة');
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  -- ── 7. SWIMMER PORTAL ─────────────────────────────────────────────────────
  if p_action = 'portal_me' then
    select * into v_sw from public.swimmers where user_id = v_user.id;
    if not found then
      return public._aqua_ok(jsonb_build_object(
        'user', public._aqua_sanitize_user(v_user),
        'swimmer', null,
        'attendance', '[]'::jsonb,
        'evaluations', '[]'::jsonb,
        'payments', '[]'::jsonb,
        'schedules', '[]'::jsonb,
        'renewals', '[]'::jsonb,
        'packages', coalesce((select jsonb_agg(to_jsonb(p) order by p.kind, p.price) from public.packages p where p.active = true), '[]'::jsonb)
      ));
    end if;

    return public._aqua_ok(jsonb_build_object(
      'user', public._aqua_sanitize_user(v_user),
      'swimmer', public._aqua_swimmer_full(v_sw.id),
      'attendance', coalesce((
        select jsonb_agg(to_jsonb(a) || jsonb_build_object('coach_name', c.full_name) order by a.session_date desc)
        from (select * from public.attendance where swimmer_id = v_sw.id order by session_date desc limit 30) a
        left join public.app_users c on c.id = a.coach_id
      ), '[]'::jsonb),
      'evaluations', coalesce((
        select jsonb_agg(to_jsonb(e) || jsonb_build_object('coach_name', c.full_name, 'coach_title', c.personal_title) order by e.created_at desc)
        from (select * from public.evaluations where swimmer_id = v_sw.id order by created_at desc limit 30) e
        left join public.app_users c on c.id = e.coach_id
      ), '[]'::jsonb),
      'payments', coalesce((
        select jsonb_agg(to_jsonb(p) order by p.payment_date desc, p.id desc)
        from (select * from public.payments where swimmer_id = v_sw.id order by payment_date desc, id desc limit 30) p
      ), '[]'::jsonb),
      'schedules', coalesce((
        select jsonb_agg(to_jsonb(sc) order by sc.id)
        from public.schedules sc where sc.location_id = v_sw.location_id
      ), '[]'::jsonb),
      'renewals', coalesce((
        select jsonb_agg(to_jsonb(r) || jsonb_build_object('package_name', p.name, 'package_price', p.price) order by r.created_at desc)
        from (select * from public.renewal_requests where swimmer_id = v_sw.id order by created_at desc limit 10) r
        join public.packages p on p.id = r.package_id
      ), '[]'::jsonb),
      'packages', coalesce((select jsonb_agg(to_jsonb(p) order by p.kind, p.price) from public.packages p where p.active = true), '[]'::jsonb)
    ));
  end if;

  if p_action = 'portal_goal' then
    select * into v_sw from public.swimmers where user_id = v_user.id;
    if not found then return public._aqua_err(404, 'لا يوجد ملف سباح مربوط بهذا الحساب'); end if;
    v_tmp := left(btrim(coalesce(b->>'personal_goal', '')), 180);
    update public.swimmers set personal_goal = v_tmp where id = v_sw.id;
    return public._aqua_ok(jsonb_build_object('ok', true, 'personal_goal', v_tmp));
  end if;

  if p_action = 'portal_renewals_create' then
    select * into v_sw from public.swimmers where user_id = v_user.id;
    if not found then return public._aqua_err(404, 'لا يوجد ملف سباح مربوط بهذا الحساب'); end if;
    select * into v_pkg from public.packages where id = nullif(b->>'package_id', '')::bigint and active = true;
    if not found then return public._aqua_err(400, 'الباقة المختارة غير صحيحة'); end if;
    insert into public.renewal_requests (swimmer_id, package_id, note)
    values (v_sw.id, v_pkg.id, left(btrim(coalesce(b->>'note', '')), 200))
    returning id into v_id;
    perform public._aqua_log(v_sw.full_name, 'swimmer', 'طلب تجديد باقة: ' || v_pkg.name);
    return public._aqua_ok(jsonb_build_object('id', v_id, 'message', 'تم إرسال طلب التجديد للإدارة بنجاح'));
  end if;

  -- ── 8. ADMIN DASHBOARD ────────────────────────────────────────────────────
  if p_action = 'admin_dashboard' then
    if not public._aqua_has_perm(v_user, 'dashboard') then
      return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم');
    end if;

    select coalesce(sum(amount), 0) into v_total_rev from public.payments;
    select coalesce(sum(amount), 0) into v_total_paid from public.coach_payouts;
    select coalesce(sum(coalesce(hourly_rate, 0) * coalesce(hours_worked, 0)), 0) into v_total_due
    from public.app_users where role = 'coach' and active = true;

    return public._aqua_ok(jsonb_build_object(
      'user', public._aqua_sanitize_user(v_user),
      'today', current_date::text,
      'badges', jsonb_build_object(
        'pending_registrations', (select count(*)::int from public.registrations where status = 'pending'),
        'pending_renewals', (select count(*)::int from public.renewal_requests where status = 'pending')
      ),
      'summary', jsonb_build_object(
        'total_swimmers', (select count(*)::int from public.swimmers where not v_is_coach or coach_id = v_user.id),
        'active_swimmers', (select count(*)::int from public.swimmers where status = 'active' and (not v_is_coach or coach_id = v_user.id)),
        'today_present', (
          select count(*)::int from public.attendance a
          join public.swimmers s on s.id = a.swimmer_id
          where a.session_date = current_date and a.present = true and (not v_is_coach or s.coach_id = v_user.id)
        ),
        'pending_registrations', (select count(*)::int from public.registrations where status = 'pending'),
        'pending_renewals', (select count(*)::int from public.renewal_requests where status = 'pending'),
        'total_revenue', case when v_is_money then v_total_rev::float8 else null end,
        'total_coaches_due', case when v_is_money then v_total_due::float8 else null end,
        'total_paid_coaches', case when v_is_money then v_total_paid::float8 else null end,
        'net_balance', case when v_is_money then (v_total_rev - v_total_paid)::float8 else null end,
        'my_hours', case when v_is_coach then v_user.hours_worked::float8 else null end,
        'my_rate', case when v_is_coach then v_user.hourly_rate::float8 else null end,
        'my_due', case when v_is_coach then (v_user.hours_worked * v_user.hourly_rate)::float8 else null end
      ),
      'attendance_trend', coalesce((
        select jsonb_agg(jsonb_build_object(
          'date', d::date::text,
          'label', (array['الأحد','الإثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'])[extract(dow from d)::int + 1],
          'count', (
            select count(*)::int from public.attendance a
            join public.swimmers s on s.id = a.swimmer_id
            where a.session_date = d::date and a.present = true and (not v_is_coach or s.coach_id = v_user.id)
          )
        ) order by d)
        from generate_series(current_date - interval '6 days', current_date, interval '1 day') as d
      ), '[]'::jsonb),
      'branch_stats', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', l.id, 'name', l.name,
          'swimmers_count', (select count(*)::int from public.swimmers s where s.location_id = l.id)
        ) order by l.id)
        from public.locations l where l.active = true
      ), '[]'::jsonb),
      'payment_methods', case when v_is_money then coalesce((
        select jsonb_agg(jsonb_build_object('method', method, 'total', total::float8, 'count', cnt))
        from (select method, sum(amount) as total, count(*)::int as cnt from public.payments group by method) pm
      ), '[]'::jsonb) else '[]'::jsonb end,
      'coaches', case when v_user.role in ('owner','admin','accountant') then coalesce((
        select jsonb_agg(
          public._aqua_sanitize_user(c) || jsonb_build_object(
            'swimmer_count', (select count(*)::int from public.swimmers s where s.coach_id = c.id and s.status = 'active'),
            'due_amount', (coalesce(c.hourly_rate, 0) * coalesce(c.hours_worked, 0))::float8
          ) order by c.id
        ) from public.app_users c where c.role = 'coach' and c.active = true
      ), '[]'::jsonb) else '[]'::jsonb end,
      'my_swimmers', case when v_is_coach then coalesce((
        select jsonb_agg(public._aqua_swimmer_full(s.id) order by s.id desc)
        from public.swimmers s where s.coach_id = v_user.id
      ), '[]'::jsonb) else '[]'::jsonb end,
      'recent_logs', case when v_user.role in ('owner','admin') then coalesce((
        select jsonb_agg(to_jsonb(al) order by al.id desc)
        from (select * from public.activity_logs order by id desc limit 8) al
      ), '[]'::jsonb) else '[]'::jsonb end
    ));
  end if;

  -- ── 9. REGISTRATIONS ──────────────────────────────────────────────────────
  if p_action = 'admin_registrations_list' then
    if not public._aqua_has_perm(v_user, 'requests') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    return public._aqua_ok(jsonb_build_object('registrations', coalesce((
      select jsonb_agg(to_jsonb(r) || jsonb_build_object(
        'location_name', l.name, 'package_name', p.name, 'package_price', p.price, 'package_sessions', p.sessions
      ) order by case r.status when 'pending' then 0 else 1 end, r.id desc)
      from public.registrations r
      join public.locations l on l.id = r.location_id
      join public.packages p on p.id = r.package_id
    ), '[]'::jsonb)));
  end if;

  if p_action = 'admin_registrations_approve' then
    if not public._aqua_has_perm(v_user, 'requests') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    v_id := nullif(b->>'id', '')::bigint;
    select * into v_reg from public.registrations where id = v_id;
    if not found then return public._aqua_err(404, 'الطلب غير موجود'); end if;
    if v_reg.status = 'approved' then return public._aqua_err(400, 'الطلب مقبول بالفعل'); end if;
    select * into v_pkg from public.packages where id = v_reg.package_id;

    insert into public.swimmers (full_name, age, phone, level, location_id, package_id, coach_id, sessions_total, preferred_time, status)
    values (v_reg.name, v_reg.age, v_reg.phone, v_reg.level, v_reg.location_id, v_reg.package_id, nullif(b->>'coach_id', '')::bigint, coalesce(v_pkg.sessions, 8), v_reg.preferred_time, 'active')
    returning id into v_sw_id;

    update public.registrations set status = 'approved', swimmer_id = v_sw_id where id = v_id;

    if coalesce((b->>'record_payment')::boolean, true) and coalesce(v_pkg.price, 0) > 0 then
      insert into public.payments (swimmer_id, swimmer_name, amount, method, note, recorded_by)
      values (v_sw_id, v_reg.name, v_pkg.price, coalesce(nullif(b->>'payment_method', ''), 'نقدي'), 'تفعيل ' || v_pkg.name, v_user.full_name);
    end if;

    if coalesce((b->>'create_portal_account')::boolean, false) then
      v_portal_res := public._aqua_create_portal_user(v_sw_id, coalesce(nullif(b->>'portal_username', ''), 'sw' || v_sw_id::text), b->>'portal_password');
      if not coalesce((v_portal_res->>'ok')::boolean, false) then
        raise exception '%', v_portal_res->>'error';
      end if;
      v_portal_acc := jsonb_build_object('userId', (v_portal_res->>'userId')::bigint, 'username', v_portal_res->>'username');
    end if;

    perform public._aqua_log(v_user.full_name, v_user.role, 'قبول وتسكين السباح ' || v_reg.name);
    return public._aqua_ok(jsonb_build_object('ok', true, 'swimmer_id', v_sw_id, 'portal_account', v_portal_acc));
  end if;

  if p_action = 'admin_registrations_reject' then
    if not public._aqua_has_perm(v_user, 'requests') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    v_id := nullif(b->>'id', '')::bigint;
    update public.registrations set status = 'rejected' where id = v_id;
    perform public._aqua_log(v_user.full_name, v_user.role, 'أرشفة طلب #' || coalesce(v_id::text, ''));
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  -- ── 10. RENEWALS ──────────────────────────────────────────────────────────
  if p_action = 'admin_renewals_list' then
    if not public._aqua_has_perm(v_user, 'renewals') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    return public._aqua_ok(jsonb_build_object('renewals', coalesce((
      select jsonb_agg(to_jsonb(rr) || jsonb_build_object(
        'swimmer_name', s.full_name, 'swimmer_phone', s.phone, 'level', s.level,
        'package_name', p.name, 'package_price', p.price, 'package_sessions', p.sessions
      ) order by case rr.status when 'pending' then 0 else 1 end, rr.id desc)
      from public.renewal_requests rr
      join public.swimmers s on s.id = rr.swimmer_id
      join public.packages p on p.id = rr.package_id
    ), '[]'::jsonb)));
  end if;

  if p_action = 'admin_renewals_approve' then
    if not public._aqua_has_perm(v_user, 'renewals') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    v_id := nullif(b->>'id', '')::bigint;
    select * into v_ren from public.renewal_requests where id = v_id;
    if not found then return public._aqua_err(404, 'طلب التجديد غير موجود'); end if;
    select * into v_sw from public.swimmers where id = v_ren.swimmer_id;
    select * into v_pkg from public.packages where id = v_ren.package_id;

    update public.swimmers
    set package_id = v_ren.package_id, sessions_total = sessions_total + coalesce(v_pkg.sessions, 0), status = 'active'
    where id = v_ren.swimmer_id;
    update public.renewal_requests set status = 'approved' where id = v_id;

    if v_pkg.price > 0 then
      insert into public.payments (swimmer_id, swimmer_name, amount, method, note, recorded_by)
      values (v_ren.swimmer_id, v_sw.full_name, v_pkg.price, coalesce(nullif(b->>'payment_method', ''), 'نقدي'), 'تجديد ' || v_pkg.name, v_user.full_name);
    end if;

    perform public._aqua_log(v_user.full_name, v_user.role, 'تجديد باقة ' || v_sw.full_name);
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  if p_action = 'admin_renewals_reject' then
    if not public._aqua_has_perm(v_user, 'renewals') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    update public.renewal_requests set status = 'rejected' where id = nullif(b->>'id', '')::bigint;
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  -- ── 11. SWIMMERS ──────────────────────────────────────────────────────────
  if p_action = 'admin_swimmers_list' then
    if not public._aqua_has_perm(v_user, 'swimmers') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    return public._aqua_ok(jsonb_build_object(
      'swimmers', coalesce((
        select jsonb_agg(public._aqua_swimmer_full(s.id) order by s.id desc)
        from public.swimmers s where not v_is_coach or s.coach_id = v_user.id
      ), '[]'::jsonb),
      'coaches', coalesce((
        select jsonb_agg(jsonb_build_object('id', u.id, 'full_name', u.full_name, 'coach_level', u.coach_level) order by u.id)
        from public.app_users u where u.role = 'coach' and u.active = true
      ), '[]'::jsonb),
      'locations', coalesce((
        select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.id)
        from public.locations l where l.active = true
      ), '[]'::jsonb),
      'packages', coalesce((
        select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'sessions', p.sessions, 'price', p.price) order by p.price)
        from public.packages p where p.active = true
      ), '[]'::jsonb)
    ));
  end if;

  if p_action = 'admin_swimmers_create' then
    if not public._aqua_has_perm(v_user, 'swimmers') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    if v_user.role not in ('owner','admin','coach') then return public._aqua_err(403, 'إضافة السباحين متاحة للمدير العام والإداري والمدرب فقط'); end if;

    v_full_name := btrim(coalesce(b->>'full_name', ''));
    v_phone := btrim(coalesce(b->>'phone', ''));
    if v_full_name = '' or v_phone = '' then return public._aqua_err(400, 'الاسم ورقم الموبايل مطلوبان'); end if;

    select * into v_pkg from public.packages where id = nullif(b->>'package_id', '')::bigint;

    insert into public.swimmers (full_name, age, phone, level, location_id, package_id, coach_id, sessions_total, preferred_time, personal_goal)
    values (
      v_full_name,
      nullif(b->>'age', '')::int,
      v_phone,
      coalesce(nullif(btrim(b->>'level'), ''), 'مبتدئ 1'),
      nullif(b->>'location_id', '')::bigint,
      nullif(b->>'package_id', '')::bigint,
      case when v_is_coach then v_user.id else nullif(b->>'coach_id', '')::bigint end,
      coalesce(nullif(b->>'sessions_total', '')::int, v_pkg.sessions, 8),
      btrim(coalesce(b->>'preferred_time', '')),
      btrim(coalesce(b->>'personal_goal', ''))
    ) returning id into v_sw_id;

    if coalesce((b->>'create_portal_account')::boolean, false) or btrim(coalesce(b->>'portal_username', '')) <> '' then
      v_portal_res := public._aqua_create_portal_user(v_sw_id, b->>'portal_username', b->>'portal_password');
      if not coalesce((v_portal_res->>'ok')::boolean, false) then
        raise exception '%', v_portal_res->>'error';
      end if;
      v_portal_acc := jsonb_build_object('userId', (v_portal_res->>'userId')::bigint, 'username', v_portal_res->>'username');
    end if;

    perform public._aqua_log(v_user.full_name, v_user.role, 'إضافة السباح ' || v_full_name);
    return public._aqua_ok(jsonb_build_object('swimmer', public._aqua_swimmer_full(v_sw_id), 'portal_account', v_portal_acc));
  end if;

  if p_action = 'admin_swimmers_update' then
    if not public._aqua_has_perm(v_user, 'swimmers') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    if v_user.role not in ('owner','admin','coach') then return public._aqua_err(403, 'غير مصرح بالتعديل'); end if;
    v_id := nullif(b->>'id', '')::bigint;
    select * into v_sw from public.swimmers where id = v_id;
    if not found then return public._aqua_err(404, 'السباح غير موجود'); end if;
    if v_is_coach and v_sw.coach_id is distinct from v_user.id then return public._aqua_err(403, 'يمكنك تعديل سباحيك فقط'); end if;

    update public.swimmers set
      full_name = case when b ? 'full_name' then btrim(b->>'full_name') else full_name end,
      age = case when b ? 'age' then nullif(b->>'age', '')::int else age end,
      phone = case when b ? 'phone' then btrim(coalesce(b->>'phone', '')) else phone end,
      level = case when b ? 'level' then btrim(b->>'level') else level end,
      location_id = case when b ? 'location_id' then nullif(b->>'location_id', '')::bigint else location_id end,
      package_id = case when b ? 'package_id' then nullif(b->>'package_id', '')::bigint else package_id end,
      coach_id = case when v_is_coach then coach_id when b ? 'coach_id' then nullif(b->>'coach_id', '')::bigint else coach_id end,
      sessions_total = case when b ? 'sessions_total' then greatest(1, coalesce(nullif(b->>'sessions_total', '')::int, sessions_total)) else sessions_total end,
      sessions_used = case when b ? 'sessions_used' then greatest(0, coalesce(nullif(b->>'sessions_used', '')::int, sessions_used)) else sessions_used end,
      status = case when coalesce(b->>'status', '') in ('active','paused','completed') then b->>'status' else status end,
      personal_goal = case when b ? 'personal_goal' then btrim(coalesce(b->>'personal_goal', '')) else personal_goal end
    where id = v_id;

    perform public._aqua_log(v_user.full_name, v_user.role, 'تعديل بيانات السباح ' || coalesce(b->>'full_name', v_sw.full_name));
    return public._aqua_ok(jsonb_build_object('swimmer', public._aqua_swimmer_full(v_id)));
  end if;

  if p_action = 'admin_swimmers_delete' then
    if not public._aqua_has_perm(v_user, 'swimmers') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    if v_user.role not in ('owner','admin') then return public._aqua_err(403, 'حذف السباحين متاح للإدارة فقط'); end if;
    v_id := nullif(b->>'id', '')::bigint;
    select * into v_sw from public.swimmers where id = v_id;
    if not found then return public._aqua_err(404, 'السباح غير موجود'); end if;
    delete from public.swimmers where id = v_id;
    perform public._aqua_log(v_user.full_name, v_user.role, 'حذف السباح ' || v_sw.full_name);
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  if p_action = 'admin_swimmers_portal' then
    if not public._aqua_has_perm(v_user, 'swimmers') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    if v_user.role not in ('owner','admin','coach') then return public._aqua_err(403, 'غير مصرح بإنشاء الحسابات'); end if;
    v_id := nullif(b->>'id', '')::bigint;
    select * into v_sw from public.swimmers where id = v_id;
    if not found then return public._aqua_err(404, 'السباح غير موجود'); end if;
    if v_is_coach and v_sw.coach_id is distinct from v_user.id then return public._aqua_err(403, 'يمكنك إنشاء حساب لسباحيك فقط'); end if;

    v_portal_res := public._aqua_create_portal_user(v_id, b->>'username', b->>'password');
    if not coalesce((v_portal_res->>'ok')::boolean, false) then
      return public._aqua_err(coalesce((v_portal_res->>'status')::int, 400), v_portal_res->>'error');
    end if;
    perform public._aqua_log(v_user.full_name, v_user.role, 'إنشاء حساب بوابة للسباح ' || v_sw.full_name || ' (' || (v_portal_res->>'username') || ')');
    return public._aqua_ok(v_portal_res);
  end if;

  -- ── 12. COACHES ───────────────────────────────────────────────────────────
  if p_action = 'admin_coaches_list' then
    if not public._aqua_has_perm(v_user, 'coaches') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    return public._aqua_ok(jsonb_build_object('coaches', coalesce((
      select jsonb_agg(
        public._aqua_sanitize_user(c) || jsonb_build_object(
          'swimmers', coalesce((
            select jsonb_agg(jsonb_build_object('id', s.id, 'full_name', s.full_name, 'level', s.level, 'status', s.status) order by s.id desc)
            from public.swimmers s where s.coach_id = c.id
          ), '[]'::jsonb),
          'swimmer_count', (select count(*)::int from public.swimmers s where s.coach_id = c.id),
          'active_count', (select count(*)::int from public.swimmers s where s.coach_id = c.id and s.status = 'active'),
          'due_amount', (coalesce(c.hourly_rate, 0) * coalesce(c.hours_worked, 0))::float8
        ) order by c.id
      ) from public.app_users c where c.role = 'coach'
    ), '[]'::jsonb)));
  end if;

  if p_action = 'admin_coaches_update' then
    if not public._aqua_has_perm(v_user, 'coaches') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    if v_user.role not in ('owner','admin','accountant') then return public._aqua_err(403, 'غير مصرح بالتعديل'); end if;
    v_id := nullif(b->>'id', '')::bigint;
    select * into v_target from public.app_users where id = v_id and role = 'coach';
    if not found then return public._aqua_err(404, 'المدرب غير موجود'); end if;

    update public.app_users set
      full_name = case when v_user.role = 'owner' and b ? 'full_name' then btrim(b->>'full_name') else full_name end,
      phone = case when v_user.role = 'owner' and b ? 'phone' then btrim(coalesce(b->>'phone', '')) else phone end,
      personal_title = case when v_user.role = 'owner' and b ? 'personal_title' then btrim(coalesce(b->>'personal_title', '')) else personal_title end,
      coach_level = case when b ? 'coach_level' then coalesce(b->>'coach_level', '') else coach_level end,
      hourly_rate = case when b ? 'hourly_rate' then greatest(0, coalesce(nullif(b->>'hourly_rate', '')::numeric, hourly_rate)) else hourly_rate end,
      hours_worked = case when b ? 'hours_worked' then greatest(0, coalesce(nullif(b->>'hours_worked', '')::numeric, hours_worked)) else hours_worked end,
      active = case when v_user.role = 'owner' and b ? 'active' then (b->>'active')::boolean else active end,
      password_hash = case when length(btrim(coalesce(b->>'password', ''))) >= 6 then public._aqua_hash_password(b->>'password') else password_hash end
    where id = v_id;

    if (v_user.role = 'owner' and b ? 'active' and not (b->>'active')::boolean) or length(btrim(coalesce(b->>'password', ''))) >= 6 then
      delete from public.app_sessions where user_id = v_id;
    end if;

    perform public._aqua_log(v_user.full_name, v_user.role, 'تحديث بيانات وساعات ' || coalesce(b->>'full_name', v_target.full_name));
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  if p_action = 'admin_coaches_hours' then
    if not public._aqua_has_perm(v_user, 'coaches') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    if v_user.role not in ('owner','admin','accountant') then return public._aqua_err(403, 'غير مصرح بالتعديل'); end if;
    v_id := nullif(b->>'id', '')::bigint;
    v_delta := coalesce(nullif(b->>'delta', '')::numeric, 1);
    select * into v_target from public.app_users where id = v_id and role = 'coach';
    if not found then return public._aqua_err(404, 'المدرب غير موجود'); end if;
    update public.app_users set hours_worked = greatest(0, coalesce(hours_worked, 0) + v_delta) where id = v_id
    returning hours_worked into v_amount;
    perform public._aqua_log(v_user.full_name, v_user.role, 'تعديل ساعات ' || v_target.full_name || ' بمقدار ' || v_delta::text);
    return public._aqua_ok(jsonb_build_object('ok', true, 'hours_worked', v_amount::float8));
  end if;

  -- ── 13. ATTENDANCE ────────────────────────────────────────────────────────
  if p_action = 'admin_attendance_get' then
    if not public._aqua_has_perm(v_user, 'attendance') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    v_date := coalesce(nullif(b->>'date', '')::date, current_date);
    return public._aqua_ok(jsonb_build_object(
      'date', v_date::text,
      'swimmers', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', s.id, 'full_name', s.full_name, 'level', s.level,
          'sessions_used', s.sessions_used, 'sessions_total', s.sessions_total, 'coach_id', s.coach_id,
          'coach_name', c.full_name, 'location_name', l.name,
          'present', coalesce(a.present, false), 'attendance_note', coalesce(a.note, '')
        ) order by s.full_name)
        from public.swimmers s
        left join public.app_users c on c.id = s.coach_id
        left join public.locations l on l.id = s.location_id
        left join public.attendance a on a.swimmer_id = s.id and a.session_date = v_date
        where s.status in ('active','completed') and (not v_is_coach or s.coach_id = v_user.id)
      ), '[]'::jsonb)
    ));
  end if;

  if p_action = 'admin_attendance_save' then
    if not public._aqua_has_perm(v_user, 'attendance') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    v_date := coalesce(nullif(b->>'date', '')::date, current_date);
    v_count := 0;
    for v_rec in select * from jsonb_array_elements(coalesce(b->'records', '[]'::jsonb)) loop
      select * into v_sw from public.swimmers where id = nullif(v_rec->>'swimmer_id', '')::bigint;
      if not found then continue; end if;
      if v_is_coach and v_sw.coach_id is distinct from v_user.id then continue; end if;

      if coalesce((v_rec->>'present')::boolean, false) then
        v_count := v_count + 1;
        insert into public.attendance (swimmer_id, coach_id, session_date, present, note)
        values (v_sw.id, coalesce(v_sw.coach_id, v_user.id), v_date, true, left(btrim(coalesce(v_rec->>'note', '')), 180))
        on conflict (swimmer_id, session_date) do update
          set present = true, note = excluded.note, coach_id = excluded.coach_id;
      else
        delete from public.attendance where swimmer_id = v_sw.id and session_date = v_date;
      end if;
      perform public._aqua_recompute_swimmer_sessions(v_sw.id);
    end loop;
    perform public._aqua_log(v_user.full_name, v_user.role, 'حفظ حضور يوم ' || v_date::text || ' (' || v_count::text || ' حاضر)');
    return public._aqua_ok(jsonb_build_object('ok', true, 'date', v_date::text, 'present_count', v_count));
  end if;

  -- ── 14. EVALUATIONS ───────────────────────────────────────────────────────
  if p_action = 'admin_evaluations_list' then
    if not public._aqua_has_perm(v_user, 'evaluations') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    return public._aqua_ok(jsonb_build_object(
      'swimmers', coalesce((
        select jsonb_agg(jsonb_build_object('id', s.id, 'full_name', s.full_name, 'level', s.level) order by s.full_name)
        from public.swimmers s where not v_is_coach or s.coach_id = v_user.id
      ), '[]'::jsonb),
      'evaluations', coalesce((
        select jsonb_agg(to_jsonb(e) || jsonb_build_object(
          'swimmer_name', s.full_name, 'swimmer_level', s.level, 'coach_name', c.full_name
        ) order by e.id desc)
        from (
          select e2.* from public.evaluations e2
          join public.swimmers s2 on s2.id = e2.swimmer_id
          where not v_is_coach or e2.coach_id = v_user.id or s2.coach_id = v_user.id
          order by e2.id desc limit 50
        ) e
        join public.swimmers s on s.id = e.swimmer_id
        left join public.app_users c on c.id = e.coach_id
      ), '[]'::jsonb)
    ));
  end if;

  if p_action = 'admin_evaluations_create' then
    if not public._aqua_has_perm(v_user, 'evaluations') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    select * into v_sw from public.swimmers where id = nullif(b->>'swimmer_id', '')::bigint;
    if not found or btrim(coalesce(b->>'note', '')) = '' then
      return public._aqua_err(400, 'يرجى اختيار السباح وكتابة ملاحظة');
    end if;
    if v_is_coach and v_sw.coach_id is distinct from v_user.id then
      return public._aqua_err(403, 'يمكنك تقييم سباحيك فقط');
    end if;
    insert into public.evaluations (swimmer_id, coach_id, rating, stroke_focus, note)
    values (
      v_sw.id, v_user.id,
      least(5, greatest(1, coalesce(nullif(b->>'rating', '')::int, 5))),
      coalesce(nullif(btrim(b->>'stroke_focus'), ''), 'سباحة حرة'),
      btrim(b->>'note')
    );
    perform public._aqua_log(v_user.full_name, v_user.role, 'تقييم للسباح ' || v_sw.full_name);
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  -- ── 15. FINANCE ───────────────────────────────────────────────────────────
  if p_action = 'admin_finance_get' then
    if not public._aqua_has_perm(v_user, 'finance') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    select coalesce(sum(amount), 0) into v_total_rev from public.payments;
    select coalesce(sum(amount), 0) into v_total_paid from public.coach_payouts;
    select coalesce(sum(coalesce(hourly_rate, 0) * coalesce(hours_worked, 0)), 0) into v_total_due
    from public.app_users where role = 'coach';

    return public._aqua_ok(jsonb_build_object(
      'summary', jsonb_build_object(
        'total_revenue', v_total_rev::float8,
        'total_paid_coaches', v_total_paid::float8,
        'total_coaches_due', v_total_due::float8,
        'net_balance', (v_total_rev - v_total_paid)::float8
      ),
      'payments', coalesce((select jsonb_agg(to_jsonb(p) order by p.payment_date desc, p.id desc) from (select * from public.payments order by payment_date desc, id desc limit 100) p), '[]'::jsonb),
      'payouts', coalesce((select jsonb_agg(to_jsonb(po) order by po.payout_date desc, po.id desc) from (select * from public.coach_payouts order by payout_date desc, id desc limit 100) po), '[]'::jsonb),
      'coaches', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', c.id, 'full_name', c.full_name,
          'hourly_rate', c.hourly_rate::float8, 'hours_worked', c.hours_worked::float8,
          'due_amount', (coalesce(c.hourly_rate, 0) * coalesce(c.hours_worked, 0))::float8
        ) order by c.id) from public.app_users c where c.role = 'coach'
      ), '[]'::jsonb),
      'swimmers', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'full_name', s.full_name) order by s.full_name) from public.swimmers s), '[]'::jsonb)
    ));
  end if;

  if p_action = 'admin_payments_create' then
    if not public._aqua_has_perm(v_user, 'finance') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    v_amount := coalesce(nullif(b->>'amount', '')::numeric, 0);
    if v_amount <= 0 then return public._aqua_err(400, 'أدخل مبلغًا صحيحًا'); end if;
    v_sw_id := nullif(b->>'swimmer_id', '')::bigint;
    v_full_name := coalesce((select full_name from public.swimmers where id = v_sw_id), nullif(btrim(b->>'swimmer_name'), ''), 'إيراد عام');
    insert into public.payments (swimmer_id, swimmer_name, amount, method, note, recorded_by)
    values (v_sw_id, v_full_name, v_amount, coalesce(nullif(b->>'method', ''), 'نقدي'), coalesce(b->>'note', ''), v_user.full_name);
    perform public._aqua_log(v_user.full_name, v_user.role, 'تسجيل إيراد ' || v_amount::text || ' ج');
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  if p_action = 'admin_payments_delete' then
    if not public._aqua_has_perm(v_user, 'finance') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    delete from public.payments where id = nullif(b->>'id', '')::bigint;
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  if p_action = 'admin_payouts_create' then
    if not public._aqua_has_perm(v_user, 'finance') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    select * into v_target from public.app_users where id = nullif(b->>'coach_id', '')::bigint and role = 'coach';
    v_amount := coalesce(nullif(b->>'amount', '')::numeric, 0);
    if not found or v_amount <= 0 then return public._aqua_err(400, 'بيانات الصرف غير صحيحة'); end if;
    insert into public.coach_payouts (coach_id, coach_name, amount, hours_paid, note, recorded_by)
    values (v_target.id, v_target.full_name, v_amount, coalesce(v_target.hours_worked, 0), coalesce(nullif(b->>'note', ''), 'صرف مستحقات (' || v_target.hours_worked::text || ' س)'), v_user.full_name);
    if coalesce((b->>'reset_hours')::boolean, false) then
      update public.app_users set hours_worked = 0 where id = v_target.id;
    end if;
    perform public._aqua_log(v_user.full_name, v_user.role, 'صرف مستحقات ' || v_target.full_name || ' (' || v_amount::text || ' ج)');
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  -- ── 16. CATALOG (PACKAGES, LOCATIONS, SCHEDULES) ──────────────────────────
  if p_action = 'admin_catalog_get' then
    if not public._aqua_has_perm(v_user, 'catalog') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    return public._aqua_ok(jsonb_build_object(
      'locations', coalesce((select jsonb_agg(to_jsonb(l) order by l.id) from public.locations l), '[]'::jsonb),
      'packages', coalesce((select jsonb_agg(to_jsonb(p) order by p.kind, p.price) from public.packages p), '[]'::jsonb),
      'schedules', coalesce((
        select jsonb_agg(to_jsonb(sc) || jsonb_build_object('location_name', l.name) order by sc.location_id, sc.id)
        from public.schedules sc join public.locations l on l.id = sc.location_id
      ), '[]'::jsonb)
    ));
  end if;

  if p_action = 'admin_packages_create' then
    if not public._aqua_has_perm(v_user, 'catalog') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    if v_user.role <> 'owner' then return public._aqua_err(403, 'تعديل وإضافة الباقات متاح للمدير العام فقط'); end if;
    if jsonb_typeof(b->'features') = 'array' then
      v_features := b->'features';
    else
      v_features := coalesce((
        select jsonb_agg(btrim(line)) from unnest(string_to_array(coalesce(b->>'features_text', ''), E'\n')) as line
        where btrim(line) <> ''
      ), '[]'::jsonb);
    end if;
    insert into public.packages (name, kind, sessions, price, badge, description, features, featured, active)
    values (
      btrim(coalesce(b->>'name', '')),
      case when b->>'kind' = 'private' then 'private' else 'group' end,
      greatest(1, coalesce(nullif(b->>'sessions', '')::int, 4)),
      greatest(0, coalesce(nullif(b->>'price', '')::int, 0)),
      coalesce(b->>'badge', ''),
      coalesce(b->>'description', ''),
      v_features,
      coalesce((b->>'featured')::boolean, false),
      case when b ? 'active' then (b->>'active')::boolean else true end
    );
    perform public._aqua_log(v_user.full_name, v_user.role, 'إضافة باقة جديدة: ' || coalesce(b->>'name', ''));
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  if p_action = 'admin_packages_update' then
    if not public._aqua_has_perm(v_user, 'catalog') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    if v_user.role <> 'owner' then return public._aqua_err(403, 'تعديل الباقات متاح للمدير العام فقط'); end if;
    v_id := nullif(b->>'id', '')::bigint;
    select * into v_pkg from public.packages where id = v_id;
    if not found then return public._aqua_err(404, 'الباقة غير موجودة'); end if;
    v_features := case
      when b ? 'features_text' then coalesce((
        select jsonb_agg(btrim(line)) from unnest(string_to_array(coalesce(b->>'features_text', ''), E'\n')) as line
        where btrim(line) <> ''
      ), '[]'::jsonb)
      when jsonb_typeof(b->'features') = 'array' then b->'features'
      else v_pkg.features
    end;
    update public.packages set
      name = case when b ? 'name' then btrim(b->>'name') else name end,
      kind = case when b ? 'kind' then (case when b->>'kind' = 'private' then 'private' else 'group' end) else kind end,
      sessions = case when b ? 'sessions' then greatest(1, coalesce(nullif(b->>'sessions', '')::int, sessions)) else sessions end,
      price = case when b ? 'price' then greatest(0, coalesce(nullif(b->>'price', '')::int, price)) else price end,
      badge = case when b ? 'badge' then coalesce(b->>'badge', '') else badge end,
      description = case when b ? 'description' then coalesce(b->>'description', '') else description end,
      features = v_features,
      featured = case when b ? 'featured' then (b->>'featured')::boolean else featured end,
      active = case when b ? 'active' then (b->>'active')::boolean else active end
    where id = v_id;
    perform public._aqua_log(v_user.full_name, v_user.role, 'تعديل باقة: ' || coalesce(b->>'name', v_pkg.name));
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  if p_action = 'admin_packages_delete' then
    if not public._aqua_has_perm(v_user, 'catalog') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    if v_user.role <> 'owner' then return public._aqua_err(403, 'حذف الباقات متاح للمدير العام فقط'); end if;
    update public.packages set active = false where id = nullif(b->>'id', '')::bigint;
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  if p_action = 'admin_locations_create' then
    if not public._aqua_has_perm(v_user, 'catalog') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    if v_user.role not in ('owner','admin') then return public._aqua_err(403, 'غير مصرح'); end if;
    if btrim(coalesce(b->>'name', '')) = '' then return public._aqua_err(400, 'اسم الفرع مطلوب'); end if;
    insert into public.locations (name, address, pool_type, phone, active)
    values (btrim(b->>'name'), coalesce(b->>'address', ''), coalesce(nullif(b->>'pool_type', ''), 'حمام سباحة مجهز'), coalesce(b->>'phone', ''), true);
    perform public._aqua_log(v_user.full_name, v_user.role, 'إضافة فرع: ' || btrim(b->>'name'));
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  if p_action = 'admin_locations_update' then
    if not public._aqua_has_perm(v_user, 'catalog') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    if v_user.role <> 'owner' then return public._aqua_err(403, 'تعديل الفروع متاح للمدير العام فقط'); end if;
    v_id := nullif(b->>'id', '')::bigint;
    select * into v_loc from public.locations where id = v_id;
    if not found then return public._aqua_err(404, 'الفرع غير موجود'); end if;
    update public.locations set
      name = case when b ? 'name' then btrim(b->>'name') else name end,
      address = case when b ? 'address' then coalesce(b->>'address', '') else address end,
      pool_type = case when b ? 'pool_type' then coalesce(b->>'pool_type', '') else pool_type end,
      phone = case when b ? 'phone' then coalesce(b->>'phone', '') else phone end,
      active = case when b ? 'active' then (b->>'active')::boolean else active end
    where id = v_id;
    perform public._aqua_log(v_user.full_name, v_user.role, 'تعديل فرع: ' || coalesce(b->>'name', v_loc.name));
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  if p_action = 'admin_locations_delete' then
    if not public._aqua_has_perm(v_user, 'catalog') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    if v_user.role <> 'owner' then return public._aqua_err(403, 'حذف الفروع متاح للمدير العام فقط'); end if;
    update public.locations set active = false where id = nullif(b->>'id', '')::bigint;
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  if p_action = 'admin_schedules_create' then
    if not public._aqua_has_perm(v_user, 'catalog') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    if nullif(b->>'location_id', '') is null or btrim(coalesce(b->>'days', '')) = '' or btrim(coalesce(b->>'time_text', '')) = '' then
      return public._aqua_err(400, 'يرجى إكمال بيانات الموعد');
    end if;
    insert into public.schedules (location_id, days, time_text, level_group, coach_name)
    values ((b->>'location_id')::bigint, btrim(b->>'days'), btrim(b->>'time_text'), coalesce(nullif(btrim(b->>'level_group'), ''), 'كل المستويات'), btrim(coalesce(b->>'coach_name', '')));
    perform public._aqua_log(v_user.full_name, v_user.role, 'إضافة موعد تدريب: ' || btrim(b->>'days'));
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  if p_action = 'admin_schedules_update' then
    if not public._aqua_has_perm(v_user, 'catalog') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    v_id := nullif(b->>'id', '')::bigint;
    select * into v_sch from public.schedules where id = v_id;
    if not found then return public._aqua_err(404, 'الموعد غير موجود'); end if;
    update public.schedules set
      location_id = case when b ? 'location_id' then coalesce(nullif(b->>'location_id', '')::bigint, location_id) else location_id end,
      days = case when b ? 'days' then btrim(b->>'days') else days end,
      time_text = case when b ? 'time_text' then btrim(b->>'time_text') else time_text end,
      level_group = case when b ? 'level_group' then coalesce(b->>'level_group', '') else level_group end,
      coach_name = case when b ? 'coach_name' then coalesce(b->>'coach_name', '') else coach_name end
    where id = v_id;
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  if p_action = 'admin_schedules_delete' then
    if not public._aqua_has_perm(v_user, 'catalog') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    delete from public.schedules where id = nullif(b->>'id', '')::bigint;
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  -- ── 17. STAFF & ACCOUNTS (Strict Role Hierarchy) ──────────────────────────
  if p_action = 'admin_staff_list' then
    if not public._aqua_has_perm(v_user, 'staff') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    v_allowed := public._aqua_allowed_roles(v_user.role);
    return public._aqua_ok(jsonb_build_object(
      'staff', case
        when v_user.role = 'owner' then coalesce((
          select jsonb_agg(public._aqua_sanitize_user(u) order by case u.role when 'owner' then 0 when 'admin' then 1 when 'accountant' then 2 when 'coach' then 3 else 4 end, u.id)
          from public.app_users u
        ), '[]'::jsonb)
        when v_user.role = 'admin' then coalesce((
          select jsonb_agg(public._aqua_sanitize_user(u) order by u.role, u.id)
          from public.app_users u where u.role in ('coach','swimmer')
        ), '[]'::jsonb)
        when v_user.role = 'coach' then coalesce((
          select jsonb_agg(public._aqua_sanitize_user(u) order by u.id desc)
          from public.app_users u join public.swimmers s on s.user_id = u.id where s.coach_id = v_user.id
        ), '[]'::jsonb)
        else '[]'::jsonb
      end,
      'all_pages', public._aqua_all_pages(),
      'creatable_roles', v_allowed
    ));
  end if;

  if p_action = 'admin_staff_create' then
    if not public._aqua_has_perm(v_user, 'staff') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    v_allowed := public._aqua_allowed_roles(v_user.role);
    if jsonb_array_length(v_allowed) = 0 then return public._aqua_err(403, 'ليست لديك صلاحية إنشاء حسابات'); end if;

    v_role := coalesce(b->>'role', '');
    if not (v_allowed ? v_role) then return public._aqua_err(403, 'لا يمكنك إنشاء حساب بصلاحية (' || v_role || ')'); end if;

    v_username := public._aqua_clean_username(b->>'username');
    v_password := coalesce(b->>'password', '');
    v_full_name := btrim(coalesce(b->>'full_name', ''));
    v_email := lower(btrim(coalesce(b->>'email', '')));
    if v_full_name = '' or length(v_username) < 3 or length(v_password) < 6 then
      return public._aqua_err(400, 'الاسم، اسم مستخدم إنجليزي (3+ أحرف)، وكلمة مرور (6+ أحرف) مطلوبة');
    end if;
    if exists(select 1 from public.app_users where lower(username) = v_username) then
      return public._aqua_err(409, 'اسم المستخدم مسجل بالفعل');
    end if;

    v_perms := case when v_user.role = 'owner' and jsonb_typeof(b->'permissions') = 'array'
      then b->'permissions' else public._aqua_default_perms(v_role) end;

    insert into public.app_users (
      username, email, password_hash, full_name, role, permissions,
      personal_theme, personal_title, personal_greeting, coach_level, hourly_rate, hours_worked, phone
    ) values (
      v_username, v_email, public._aqua_hash_password(v_password), v_full_name, v_role, v_perms,
      coalesce(nullif(b->>'personal_theme', ''), 'azure'),
      coalesce(nullif(b->>'personal_title', ''), public._aqua_role_label(v_role)),
      coalesce(nullif(b->>'personal_greeting', ''), 'أهلاً ' || v_full_name || ' — مساحتك الخاصة جاهزة'),
      coalesce(b->>'coach_level', ''),
      greatest(0, coalesce(nullif(b->>'hourly_rate', '')::numeric, 0)),
      0,
      btrim(coalesce(b->>'phone', ''))
    ) returning id into v_new_uid;

    if v_role = 'swimmer' then
      select * into v_loc from public.locations
      where (nullif(b->>'location_id', '') is not null and id = (b->>'location_id')::bigint)
         or (nullif(b->>'location_id', '') is null and active = true)
      order by id limit 1;

      select * into v_pkg from public.packages
      where (nullif(b->>'package_id', '') is not null and id = (b->>'package_id')::bigint)
         or (nullif(b->>'package_id', '') is null and active = true)
      order by id limit 1;

      insert into public.swimmers (user_id, full_name, age, phone, level, location_id, package_id, coach_id, sessions_total, status)
      values (
        v_new_uid, v_full_name, nullif(b->>'age', '')::int, btrim(coalesce(b->>'phone', '')),
        coalesce(nullif(btrim(b->>'level'), ''), 'مبتدئ 1'),
        v_loc.id, v_pkg.id,
        case when v_is_coach then v_user.id else nullif(b->>'coach_id', '')::bigint end,
        coalesce(v_pkg.sessions, 8), 'active'
      );
    end if;

    perform public._aqua_log(v_user.full_name, v_user.role, 'إنشاء حساب ' || public._aqua_role_label(v_role) || ': ' || v_full_name || ' (' || v_username || ')');
    return public._aqua_ok(jsonb_build_object('id', v_new_uid, 'ok', true));
  end if;

  if p_action = 'admin_staff_update' then
    if not public._aqua_has_perm(v_user, 'staff') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    v_id := nullif(b->>'id', '')::bigint;
    select * into v_target from public.app_users where id = v_id;
    if not found then return public._aqua_err(404, 'المستخدم غير موجود'); end if;
    if v_user.role <> 'owner' then
      v_allowed := public._aqua_allowed_roles(v_user.role);
      if not (v_allowed ? v_target.role) then return public._aqua_err(403, 'غير مصرح بتعديل هذا الحساب'); end if;
      if v_is_coach and not exists(select 1 from public.swimmers s where s.user_id = v_id and s.coach_id = v_user.id) then
        return public._aqua_err(403, 'يمكنك تعديل حسابات سباحيك فقط');
      end if;
    end if;

    update public.app_users set
      full_name = case when b ? 'full_name' then btrim(b->>'full_name') else full_name end,
      phone = case when b ? 'phone' then btrim(coalesce(b->>'phone', '')) else phone end,
      password_hash = case when length(btrim(coalesce(b->>'password', ''))) >= 6 then public._aqua_hash_password(b->>'password') else password_hash end,
      permissions = case when v_user.role = 'owner' and jsonb_typeof(b->'permissions') = 'array' then b->'permissions' else permissions end,
      personal_theme = case when b ? 'personal_theme' then coalesce(nullif(b->>'personal_theme', ''), personal_theme) else personal_theme end,
      personal_title = case when b ? 'personal_title' then coalesce(b->>'personal_title', '') else personal_title end,
      personal_greeting = case when b ? 'personal_greeting' then coalesce(b->>'personal_greeting', '') else personal_greeting end,
      coach_level = case when b ? 'coach_level' then coalesce(b->>'coach_level', '') else coach_level end,
      hourly_rate = case when b ? 'hourly_rate' then greatest(0, coalesce(nullif(b->>'hourly_rate', '')::numeric, hourly_rate)) else hourly_rate end,
      active = case when b ? 'active' then (b->>'active')::boolean else active end
    where id = v_id;

    -- Immediately revoke sessions if deactivated or password reset
    if (b ? 'active' and not (b->>'active')::boolean) or length(btrim(coalesce(b->>'password', ''))) >= 6 then
      delete from public.app_sessions where user_id = v_id;
    end if;

    perform public._aqua_log(v_user.full_name, v_user.role, 'تعديل حساب ' || coalesce(b->>'full_name', v_target.full_name));
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  if p_action = 'admin_staff_delete' then
    if not public._aqua_has_perm(v_user, 'staff') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    if v_user.role <> 'owner' then return public._aqua_err(403, 'حذف الحسابات متاح للمدير العام فقط'); end if;
    v_id := nullif(b->>'id', '')::bigint;
    if v_id = v_user.id then return public._aqua_err(400, 'لا يمكنك حذف حسابك الحالي'); end if;
    select * into v_target from public.app_users where id = v_id;
    if not found then return public._aqua_err(404, 'المستخدم غير موجود'); end if;
    delete from public.app_users where id = v_id;
    perform public._aqua_log(v_user.full_name, v_user.role, 'حذف حساب ' || v_target.full_name);
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  -- ── 18. LOGS & SETTINGS ───────────────────────────────────────────────────
  if p_action = 'admin_logs_list' then
    if not public._aqua_has_perm(v_user, 'logs') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    return public._aqua_ok(jsonb_build_object('logs', coalesce((
      select jsonb_agg(to_jsonb(al) order by al.id desc)
      from (select * from public.activity_logs order by id desc limit 100) al
    ), '[]'::jsonb)));
  end if;

  if p_action = 'admin_settings_get' then
    if not public._aqua_has_perm(v_user, 'settings') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    return public._aqua_ok(jsonb_build_object('settings', jsonb_build_object(
      'academy_name', public._aqua_get_setting('academy_name', 'Aqua Motion Swim Academy'),
      'academy_tagline', public._aqua_get_setting('academy_tagline', 'Swim Beyond Your Limits'),
      'academy_phone', public._aqua_get_setting('academy_phone', ''),
      'academy_whatsapp', public._aqua_get_setting('academy_whatsapp', ''),
      'academy_email', public._aqua_get_setting('academy_email', ''),
      'academy_hours', public._aqua_get_setting('academy_hours', ''),
      'academy_branches_note', public._aqua_get_setting('academy_branches_note', 'الإسكندرية'),
      'telegram_chat_id', public._aqua_get_setting('telegram_chat_id', ''),
      'telegram_configured', btrim(public._aqua_get_setting('telegram_bot_token', '')) <> ''
    )));
  end if;

  if p_action = 'admin_settings_update' then
    if not public._aqua_has_perm(v_user, 'settings') then return public._aqua_err(403, 'ليست لديك صلاحية للوصول إلى هذا القسم'); end if;
    if v_user.role <> 'owner' then return public._aqua_err(403, 'متاح للمدير العام فقط'); end if;
    foreach v_k in array array['academy_name','academy_tagline','academy_phone','academy_whatsapp','academy_email','academy_hours','academy_branches_note','telegram_chat_id'] loop
      if b ? v_k then
        perform public._aqua_set_setting(v_k, coalesce(b->>v_k, ''));
      end if;
    end loop;
    if btrim(coalesce(b->>'telegram_bot_token', '')) <> '' then
      perform public._aqua_set_setting('telegram_bot_token', btrim(b->>'telegram_bot_token'));
    end if;
    perform public._aqua_log(v_user.full_name, v_user.role, 'تحديث بيانات وأرقام الأكاديمية');
    return public._aqua_ok(jsonb_build_object('ok', true));
  end if;

  return public._aqua_err(404, 'المسار غير موجود');
end $$;

-- Lock down internal helper functions & expose ONLY public.aqua_rpc
revoke all on function public._aqua_all_pages() from public, anon, authenticated;
revoke all on function public._aqua_default_perms(text) from public, anon, authenticated;
revoke all on function public._aqua_role_label(text) from public, anon, authenticated;
revoke all on function public._aqua_allowed_roles(text) from public, anon, authenticated;
revoke all on function public._aqua_clean_username(text) from public, anon, authenticated;
revoke all on function public._aqua_hash_password(text) from public, anon, authenticated;
revoke all on function public._aqua_verify_password(text, text) from public, anon, authenticated;
revoke all on function public._aqua_sanitize_user(public.app_users) from public, anon, authenticated;
revoke all on function public._aqua_get_setting(text, text) from public, anon, authenticated;
revoke all on function public._aqua_set_setting(text, text) from public, anon, authenticated;
revoke all on function public._aqua_log(text, text, text) from public, anon, authenticated;
revoke all on function public._aqua_has_perm(public.app_users, text) from public, anon, authenticated;
revoke all on function public._aqua_create_session(bigint) from public, anon, authenticated;
revoke all on function public._aqua_get_auth_user(text) from public, anon, authenticated;
revoke all on function public._aqua_recompute_swimmer_sessions(bigint) from public, anon, authenticated;
revoke all on function public._aqua_swimmer_full(bigint) from public, anon, authenticated;
revoke all on function public._aqua_create_portal_user(bigint, text, text) from public, anon, authenticated;
revoke all on function public._aqua_ok(jsonb) from public, anon, authenticated;
revoke all on function public._aqua_err(int, text) from public, anon, authenticated;
revoke all on function public._aqua_notify_telegram(text) from public, anon, authenticated;

revoke all on function public.aqua_rpc(text, jsonb, text) from public;
grant execute on function public.aqua_rpc(text, jsonb, text) to anon, authenticated;

-- ============================================================================
-- OFFICIAL BASE SEED (Idempotent — ZERO demo accounts, ZERO fake swimmers!)
-- ============================================================================

do $$
begin
  if (select count(*) from public.locations) = 0 then
    insert into public.locations (name, address, pool_type, phone) values
      ('U Club المحمودية', 'طريق المحمودية — الإسكندرية', 'حمام مغطى ومكيف طوال العام', ''),
      ('مركز شباب سموحة', 'سموحة — الإسكندرية', 'حمام نصف أولمبي مجهز بحارات تدريب', '');
  end if;

  if (select count(*) from public.packages) = 0 then
    insert into public.packages (name, kind, sessions, price, badge, description, features, featured) values
      ('جروب 4 حصص', 'group', 4, 500, 'مرنة', 'مجموعة صغيرة لتأسيس المهارات بهدوء.', '["4 حصص تدريبية شهريًا","مجموعات صغيرة العدد","تقييم مستوى أولي"]'::jsonb, false),
      ('جروب 8 حصص', 'group', 8, 900, 'الأكثر اختيارًا', 'تدرج متوازن لتحسين السرعة والتكنيك.', '["حصتان أسبوعيًا","بوابة شخصية لكل سباح","تقرير تقييم من المدرب"]'::jsonb, true),
      ('برايفت 4 حصص', 'private', 4, 1300, 'تدريب فردي', 'تركيز كامل 1-على-1 لتصحيح التكنيك.', '["4 حصص فردية خاصة","خطة تدريب مخصصة","ملاحظات فنية بعد كل حصة"]'::jsonb, false),
      ('برايفت 8 حصص', 'private', 8, 2400, 'احترافي', 'أسرع مسار للتطور وإتقان الـ 4 عومات.', '["8 حصص فردية مكثفة","تحليل حركة وقياس أزمنة","مرونة في تحديد المواعيد"]'::jsonb, false);
  end if;

  if (select count(*) from public.settings) = 0 then
    insert into public.settings (key, value) values
      ('academy_name', 'Aqua Motion Swim Academy'),
      ('academy_tagline', 'Swim Beyond Your Limits'),
      ('academy_phone', ''),
      ('academy_whatsapp', ''),
      ('academy_email', ''),
      ('academy_hours', 'يوميًا من 9 صباحًا حتى 10 مساءً'),
      ('academy_branches_note', 'الإسكندرية'),
      ('telegram_bot_token', ''),
      ('telegram_chat_id', '');
    perform public._aqua_log('النظام', 'system', 'تم تجهيز قاعدة البيانات السحابية الرسمية — بانتظار إعداد حساب المدير العام (Owner)');
  end if;
end $$;

notify pgrst, 'reload schema';
