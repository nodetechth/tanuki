alter table public.user_billing
  add column if not exists subscription_provider text not null default 'none',
  add column if not exists apple_original_transaction_id text unique,
  add column if not exists apple_transaction_id text,
  add column if not exists apple_product_id text,
  add column if not exists apple_environment text,
  add column if not exists apple_purchase_token text,
  add column if not exists apple_last_synced_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'user_billing_subscription_provider_check'
      and conrelid = 'public.user_billing'::regclass
  ) then
    alter table public.user_billing
      add constraint user_billing_subscription_provider_check
      check (subscription_provider in ('none', 'stripe', 'apple', 'google'));
  end if;
end $$;

update public.user_billing
set subscription_provider = 'stripe'
where subscription_provider = 'none'
  and (stripe_customer_id is not null or stripe_subscription_id is not null);

create index if not exists user_billing_apple_original_transaction_idx
  on public.user_billing(apple_original_transaction_id);

create index if not exists user_billing_subscription_provider_idx
  on public.user_billing(subscription_provider);
