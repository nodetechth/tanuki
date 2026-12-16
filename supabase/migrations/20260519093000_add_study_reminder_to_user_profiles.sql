alter table public.user_profiles
  add column if not exists preferred_study_time text
    check (preferred_study_time is null or preferred_study_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add column if not exists study_reminder_enabled boolean not null default false,
  add column if not exists expo_push_token text;
