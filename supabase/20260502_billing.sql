create table if not exists public.user_billing (
  user_id uuid primary key references auth.users(id) on delete cascade,
  subscription_provider text not null default 'none'
    check (subscription_provider in ('none', 'stripe', 'apple', 'google')),
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  apple_original_transaction_id text unique,
  apple_transaction_id text,
  apple_product_id text,
  apple_environment text,
  apple_purchase_token text,
  apple_last_synced_at timestamptz,
  google_purchase_token text unique,
  google_order_id text,
  google_product_id text,
  google_base_plan_id text,
  google_last_synced_at timestamptz,
  subscription_status text not null default 'none',
  trial_ends_at timestamptz,
  current_period_ends_at timestamptz,
  cancel_at_period_end boolean not null default false,
  free_submission_used boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists user_billing_customer_idx
  on public.user_billing(stripe_customer_id);

create index if not exists user_billing_apple_original_transaction_idx
  on public.user_billing(apple_original_transaction_id);

create index if not exists user_billing_subscription_provider_idx
  on public.user_billing(subscription_provider);

create index if not exists user_billing_google_purchase_token_idx
  on public.user_billing(google_purchase_token);

create index if not exists user_billing_google_product_idx
  on public.user_billing(google_product_id);

alter table public.user_billing enable row level security;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'user_billing'
      and policyname = 'users can read own billing'
  ) then
    create policy "users can read own billing"
      on public.user_billing for select
      using (auth.uid() = user_id);
  end if;
end $$;
