alter table public.listening_articles
  add column if not exists shadowing_focus jsonb not null default '[]'::jsonb;
