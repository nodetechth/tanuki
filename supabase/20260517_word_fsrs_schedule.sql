alter table public.user_saved_words
  add column if not exists due_at timestamptz,
  add column if not exists fsrs_state text not null default 'learning'
    check (fsrs_state in ('new', 'learning', 'review', 'relearning')),
  add column if not exists fsrs_difficulty double precision,
  add column if not exists fsrs_stability double precision;

update public.user_saved_words
set due_at = coalesce(last_reviewed_at, saved_at),
    updated_at = now()
where due_at is null;

create index if not exists user_saved_words_due_idx
  on public.user_saved_words(user_id, due_at, is_archived);
