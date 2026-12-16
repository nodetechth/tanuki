alter table public.listening_articles
  add column if not exists image_url text,
  add column if not exists image_alt text;
