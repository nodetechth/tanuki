alter table public.user_billing
  add column if not exists google_purchase_token text unique,
  add column if not exists google_order_id text,
  add column if not exists google_product_id text,
  add column if not exists google_base_plan_id text,
  add column if not exists google_last_synced_at timestamptz;

create index if not exists user_billing_google_purchase_token_idx
  on public.user_billing(google_purchase_token);

create index if not exists user_billing_google_product_idx
  on public.user_billing(google_product_id);
