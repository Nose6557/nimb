-- 004_push — сповіщення: «завтра високий ризик» і «чи допомогла таблетка?».
-- Розсилає функція supabase/functions/push, її кожні 10 хвилин будить pg_cron.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Один рядок — один браузер людини. model — лише коефіцієнти прогнозу, без записів.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null check (endpoint like 'https://%' and length(endpoint) < 1000),
  p256dh text not null check (length(p256dh) < 200),
  auth text not null check (length(auth) < 100),
  tz text not null default 'Europe/Kyiv' check (length(tz) < 64),
  risk_on boolean not null default true,
  risk_hour smallint not null default 20 check (risk_hour between 18 and 21),
  relief_on boolean not null default true,
  lat double precision check (lat between -90 and 90),
  lon double precision check (lon between -180 and 180),
  model jsonb not null default '{}'::jsonb check (pg_column_size(model) < 4000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (user_id, endpoint)
);
alter table public.push_subscriptions enable row level security;
create policy "own push" on public.push_subscriptions for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create trigger push_touch before update on public.push_subscriptions for each row execute function public.touch_updated_at();

-- Що вже надіслано, щоб не повторюватись. Доступ лише у функції (service role).
create table public.push_log (
  sub_id uuid not null references public.push_subscriptions(id) on delete cascade,
  key text not null, sent_at timestamptz not null default now(),
  primary key (sub_id, key)
);
alter table public.push_log enable row level security;
revoke all on public.push_log from anon, authenticated;

-- Ключі VAPID функція створює сама при першому виклику. Секрет — щоб розсилку будив лише pg_cron.
create table public.push_config (
  id boolean primary key default true check (id),
  cron_secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  vapid_public text, vapid_private text
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
insert into public.push_config default values;

select cron.schedule('nimb-push', '*/10 * * * *', $$
  select net.http_post(
    url := 'https://iwfbclwxateylglzwioo.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select cron_secret from public.push_config)),
    body := '{"job":"tick"}'::jsonb, timeout_milliseconds := 60000);
$$);
select cron.schedule('nimb-push-clean', '17 3 * * *', $$ delete from public.push_log where sent_at < now() - interval '14 days' $$);
