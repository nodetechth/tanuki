-- Saved words now require one of the three retention statuses at save time.
-- Legacy unreviewed rows are treated as fair before tightening the constraint.

update public.user_saved_words
set status = 'fair',
    updated_at = now()
where status = 'unreviewed';

alter table public.user_saved_words
  alter column status drop default;

alter table public.user_saved_words
  drop constraint if exists user_saved_words_status_check;

alter table public.user_saved_words
  add constraint user_saved_words_status_check
  check (status in ('good', 'fair', 'bad'));
