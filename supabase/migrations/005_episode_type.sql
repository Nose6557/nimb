-- Версія 18: тип болю і симптоми аури. Обидва поля необов'язкові, старі записи лишаються без типу.
alter table public.episodes
  add column if not exists type text check (type in ('migraine_aura','migraine','tension','other')),
  add column if not exists aura text[] not null default '{}' check (aura <@ array['visual','sensory','speech','other']::text[]);
