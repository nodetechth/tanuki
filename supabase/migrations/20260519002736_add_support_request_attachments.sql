insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'support-attachments',
  'support-attachments',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/heic', 'image/heif']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.support_request_attachments (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.support_requests(id) on delete cascade,
  storage_bucket text not null default 'support-attachments',
  storage_path text not null,
  file_name text not null,
  mime_type text not null,
  file_size integer,
  created_at timestamptz not null default now()
);

create index if not exists support_request_attachments_request_idx
  on public.support_request_attachments(request_id, created_at desc);

alter table public.support_request_attachments enable row level security;

grant select on public.support_request_attachments to authenticated;

drop policy if exists "users can read own support request attachments" on public.support_request_attachments;
create policy "users can read own support request attachments"
  on public.support_request_attachments for select
  to authenticated
  using (
    exists (
      select 1
      from public.support_requests
      where support_requests.id = support_request_attachments.request_id
        and support_requests.user_id = auth.uid()
    )
  );
