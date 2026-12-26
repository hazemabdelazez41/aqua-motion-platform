-- Aqua Motion Dual-Website Platform — Production Supabase (PostgreSQL) Schema
-- Compatible with Website 1 (Public + Swimmer Portal) & Website 2 (Management + Personal Workspaces)

create extension if not exists pg_net;

create table if not exists locations (
  id int generated always as identity primary key,
  name text not null,
  address text default '',
  pool_type text default 'حمام سباحة مجهز',
  phone text default '',
  active boolean not null default true
);

create table if not exists packages (
  id int generated always as identity primary key,
  name text not null,
  kind text not null check (kind in ('group', 'private')),
  sessions int not null check (sessions > 0),
  price int not null check (price >= 0),
  badge text default '',
  description text default '',
  features jsonb not null default '[]'::jsonb,
  featured boolean not null default false,
  active boolean not null default true
);

create table if not exists schedules (
  id int generated always as identity primary key,
  location_id int not null references locations on delete cascade,
  days text not null,
  time_text text not null,
  level_group text default 'كل المستويات',
  coach_name text default ''
);

create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text not null default '',
  role text not null default 'pending' check (role in ('owner', 'admin', 'coach', 'accountant', 'swimmer', 'pending')),
  permissions jsonb not null default '[]'::jsonb,
  personal_theme text not null default 'azure',
  personal_title text default '',
  personal_greeting text default '',
  coach_level text default '',
  hourly_rate numeric not null default 0,
  hours_worked numeric not null default 0,
  phone text default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists swimmers (
  id bigint generated always as identity primary key,
  user_id uuid unique references profiles(id) on delete set null,
  full_name text not null,
  age int,
  phone text not null check (phone ~ '^01[0125][0-9]{8}$'),
  level text not null check (level ~ '^(مبتدئ [1-4]|متقدم [1-3])$'),
  location_id int references locations on delete set null,
  package_id int references packages on delete set null,
  coach_id uuid references profiles(id) on delete set null,
  sessions_total int not null default 8,
  sessions_used int not null default 0,
  preferred_time text default '',
  personal_goal text default '',
  status text not null default 'active' check (status in ('active', 'paused', 'completed')),
  joined_at date not null default current_date
);

create table if not exists registrations (
  id bigint generated always as identity primary key,
  name text not null check (length(name) between 2 and 80),
  age int,
  level text not null check (level ~ '^(مبتدئ [1-4]|متقدم [1-3])$'),
  phone text not null check (phone ~ '^01[0125][0-9]{8}$'),
  location_id int not null references locations,
  package_id int not null references packages,
  preferred_time text default '',
  notes text default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  swimmer_id bigint references swimmers on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists attendance (
  id bigint generated always as identity primary key,
  swimmer_id bigint not null references swimmers on delete cascade,
  coach_id uuid references profiles(id) on delete set null,
  session_date date not null default current_date,
  present boolean not null default true,
  note text default '',
  created_at timestamptz not null default now(),
  unique (swimmer_id, session_date)
);

create table if not exists evaluations (
  id bigint generated always as identity primary key,
  swimmer_id bigint not null references swimmers on delete cascade,
  coach_id uuid references profiles(id) on delete set null,
  rating int not null check (rating between 1 and 5),
  stroke_focus text default 'سباحة حرة',
  note text not null,
  created_at timestamptz not null default now()
);

create table if not exists payments (
  id bigint generated always as identity primary key,
  swimmer_id bigint references swimmers on delete set null,
  swimmer_name text not null,
  amount numeric not null check (amount > 0),
  method text not null,
  note text default '',
  recorded_by text default '',
  payment_date date not null default current_date,
  created_at timestamptz not null default now()
);

create table if not exists coach_payouts (
  id bigint generated always as identity primary key,
  coach_id uuid references profiles(id) on delete set null,
  coach_name text not null,
  amount numeric not null check (amount > 0),
  hours_paid numeric not null default 0,
  note text default '',
  recorded_by text default '',
  payout_date date not null default current_date,
  created_at timestamptz not null default now()
);

create table if not exists renewal_requests (
  id bigint generated always as identity primary key,
  swimmer_id bigint not null references swimmers on delete cascade,
  package_id int not null references packages on delete cascade,
  note text default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

create table if not exists activity_logs (
  id bigint generated always as identity primary key,
  actor_name text not null,
  actor_role text not null,
  action text not null,
  created_at timestamptz not null default now()
);

create table if not exists secrets (
  key text primary key,
  value text not null
);

-- Helper role function
create or replace function my_role() returns text
language sql stable security definer set search_path = public
as $$ select role from profiles where id = auth.uid() $$;

-- Auto-create profile on signup
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into profiles (id, full_name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''));
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

-- Telegram notification on new registration
create or replace function notify_telegram_registration() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  perform net.http_post(
    url := 'https://api.telegram.org/bot' || (select value from secrets where key = 'bot_token') || '/sendMessage',
    body := jsonb_build_object(
      'chat_id', (select value from secrets where key = 'chat_id'),
      'text', format(
        E'طلب اشتراك جديد في Aqua Motion\nالاسم: %s\nالمستوى: %s\nالموبايل: %s\nالفرع: %s\nالباقة: %s',
        new.name, new.level, new.phone,
        (select name from locations where id = new.location_id),
        (select name from packages where id = new.package_id)
      )
    )
  );
  return new;
exception when others then
  return new;
end $$;

drop trigger if exists on_registration_notify on registrations;
create trigger on_registration_notify
  after insert on registrations
  for each row execute function notify_telegram_registration();

-- Row Level Security (RLS)
alter table locations enable row level security;
alter table packages enable row level security;
alter table schedules enable row level security;
alter table profiles enable row level security;
alter table swimmers enable row level security;
alter table registrations enable row level security;
alter table attendance enable row level security;
alter table evaluations enable row level security;
alter table payments enable row level security;
alter table coach_payouts enable row level security;
alter table renewal_requests enable row level security;
alter table activity_logs enable row level security;
alter table secrets enable row level security;

create policy read_locations on locations for select using (true);
create policy read_packages on packages for select using (true);
create policy read_schedules on schedules for select using (true);
create policy submit_registration on registrations for insert with check (true);
create policy manage_registrations on registrations for select using (my_role() in ('owner', 'admin'));

create policy read_profile_self_or_staff on profiles for select
  using (id = auth.uid() or my_role() in ('owner', 'admin', 'accountant'));
create policy update_own_theme on profiles for update using (id = auth.uid());
create policy owner_manage_profiles on profiles for all using (my_role() = 'owner');

create policy read_swimmers_scoped on swimmers for select
  using (my_role() in ('owner', 'admin', 'accountant') or coach_id = auth.uid() or user_id = auth.uid());
create policy read_evals_scoped on evaluations for select
  using (my_role() in ('owner', 'admin') or coach_id = auth.uid() or swimmer_id in (select id from swimmers where user_id = auth.uid()));
create policy coach_insert_evals on evaluations for insert
  with check (my_role() in ('owner', 'admin', 'coach'));

revoke all on secrets from anon, authenticated;

-- Seed initial data
insert into locations (name, address, pool_type) values
  ('U Club المحمودية', 'طريق المحمودية — الإسكندرية', 'حمام مغطى ومكيف طوال العام'),
  ('مركز شباب سموحة', 'سموحة — الإسكندرية', 'حمام نصف أولمبي مجهز بحارات تدريب');

insert into packages (name, kind, sessions, price, badge, featured) values
  ('جروب 4 حصص', 'group', 4, 500, 'مرنة للتجربة', false),
  ('جروب 8 حصص', 'group', 8, 900, 'الأكثر اختيارًا', true),
  ('برايفت 4 حصص', 'private', 4, 1300, 'تدريب فردي', false),
  ('برايفت 8 حصص', 'private', 8, 2400, 'احترافي VIP', false);
