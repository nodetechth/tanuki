create table if not exists public.support_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  email text,
  category text not null default 'other'
    check (category in ('bug', 'login', 'billing', 'assessment', 'word', 'other')),
  message text not null check (char_length(message) between 1 and 3000),
  error_code text,
  app_platform text not null default 'mobile'
    check (app_platform in ('mobile', 'web')),
  app_version text,
  device_info text,
  status text not null default 'open'
    check (status in ('open', 'in_progress', 'resolved', 'closed')),
  admin_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists support_requests_user_created_idx
  on public.support_requests(user_id, created_at desc);

create index if not exists support_requests_status_created_idx
  on public.support_requests(status, created_at desc);

alter table public.support_requests enable row level security;

grant select, insert on public.support_requests to authenticated;

drop policy if exists "users can create own support requests" on public.support_requests;
create policy "users can create own support requests"
  on public.support_requests for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "users can read own support requests" on public.support_requests;
create policy "users can read own support requests"
  on public.support_requests for select
  to authenticated
  using (auth.uid() = user_id);
