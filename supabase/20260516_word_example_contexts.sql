update public.user_profiles
set learning_purpose = 'business'
where learning_purpose = 'toeic';

alter table public.user_profiles
  drop constraint if exists user_profiles_learning_purpose_check;

alter table public.user_profiles
  add constraint user_profiles_learning_purpose_check
  check (learning_purpose in ('casual', 'business'));

update public.user_saved_words
set purpose = 'business'
where purpose = 'toeic';

alter table public.user_saved_words
  drop constraint if exists user_saved_words_purpose_check;

alter table public.user_saved_words
  add constraint user_saved_words_purpose_check
  check (purpose in ('casual', 'business'));
