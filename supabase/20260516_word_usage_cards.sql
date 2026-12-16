alter table public.words
  add column if not exists usage jsonb not null
  default '{"core":"","patterns":[],"nuance":"","common_mistake":""}'::jsonb;

update public.words
set usage = jsonb_build_object(
  'core', usage_notes,
  'patterns', '[]'::jsonb,
  'nuance', '',
  'common_mistake', ''
)
where usage = '{"core":"","patterns":[],"nuance":"","common_mistake":""}'::jsonb
  and usage_notes <> '';
