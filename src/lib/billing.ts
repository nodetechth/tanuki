import { getSupabaseAdmin } from "@/lib/supabase/admin";

export type BillingRow = {
  userId: string;
  subscriptionProvider: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  appleOriginalTransactionId: string | null;
  appleTransactionId: string | null;
  appleProductId: string | null;
  appleEnvironment: string | null;
  appleLastSyncedAt: string | null;
  googlePurchaseToken: string | null;
  googleOrderId: string | null;
  googleProductId: string | null;
  googleBasePlanId: string | null;
  googleLastSyncedAt: string | null;
  subscriptionStatus: string;
  trialEndsAt: string | null;
  currentPeriodEndsAt: string | null;
  cancelAtPeriodEnd: boolean;
  freeSubmissionUsed: boolean;
};

export type BillingState = BillingRow & {
  completedSubmissionCount: number;
  todaySubscriberSubmissionCount: number;
  freeSubmissionsRemaining: number;
  dailySubmissionsRemaining: number;
  dailySubmissionLimit: number;
  canSubmit: boolean;
  isSubscriber: boolean;
  isAdmin: boolean;
  denialReason: string | null;
};

const ACTIVE_SUBSCRIPTION_STATUSES = new Set(["active", "trialing"]);

function fromBillingRow(row: Record<string, unknown>): BillingRow {
  return {
    userId: String(row.user_id),
    subscriptionProvider: String(row.subscription_provider ?? "none"),
    stripeCustomerId: row.stripe_customer_id ? String(row.stripe_customer_id) : null,
    stripeSubscriptionId: row.stripe_subscription_id
      ? String(row.stripe_subscription_id)
      : null,
    appleOriginalTransactionId: row.apple_original_transaction_id
      ? String(row.apple_original_transaction_id)
      : null,
    appleTransactionId: row.apple_transaction_id ? String(row.apple_transaction_id) : null,
    appleProductId: row.apple_product_id ? String(row.apple_product_id) : null,
    appleEnvironment: row.apple_environment ? String(row.apple_environment) : null,
    appleLastSyncedAt: row.apple_last_synced_at ? String(row.apple_last_synced_at) : null,
    googlePurchaseToken: row.google_purchase_token ? String(row.google_purchase_token) : null,
    googleOrderId: row.google_order_id ? String(row.google_order_id) : null,
    googleProductId: row.google_product_id ? String(row.google_product_id) : null,
    googleBasePlanId: row.google_base_plan_id ? String(row.google_base_plan_id) : null,
    googleLastSyncedAt: row.google_last_synced_at ? String(row.google_last_synced_at) : null,
    subscriptionStatus: String(row.subscription_status ?? "none"),
    trialEndsAt: row.trial_ends_at ? String(row.trial_ends_at) : null,
    currentPeriodEndsAt: row.current_period_ends_at
      ? String(row.current_period_ends_at)
      : null,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    freeSubmissionUsed: Boolean(row.free_submission_used),
  };
}

function fallbackBillingRow(userId: string): BillingRow {
  return {
    userId,
    subscriptionProvider: "none",
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    appleOriginalTransactionId: null,
    appleTransactionId: null,
    appleProductId: null,
    appleEnvironment: null,
    appleLastSyncedAt: null,
    googlePurchaseToken: null,
    googleOrderId: null,
    googleProductId: null,
    googleBasePlanId: null,
    googleLastSyncedAt: null,
    subscriptionStatus: "none",
    trialEndsAt: null,
    currentPeriodEndsAt: null,
    cancelAtPeriodEnd: false,
    freeSubmissionUsed: false,
  };
}

export async function getOrCreateBillingRow(userId: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return fallbackBillingRow(userId);
  }

  const { data: existing, error: selectError } = await supabase
    .from("user_billing")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (selectError) {
    throw new Error(selectError.message);
  }

  if (existing) {
    return fromBillingRow(existing);
  }

  const { data, error } = await supabase
    .from("user_billing")
    .insert({ user_id: userId })
    .select("*")
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return fromBillingRow(data);
}

export async function findBillingByStripeCustomerId(stripeCustomerId: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return null;
  }

  const { data, error } = await supabase
    .from("user_billing")
    .select("*")
    .eq("stripe_customer_id", stripeCustomerId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return data ? fromBillingRow(data) : null;
}

async function getCompletedSubmissionCount(userId: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return 0;
  }

  const { count, error } = await supabase
    .from("submissions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("status", "completed")
    .eq("is_test", false);

  if (error) {
    throw new Error(error.message);
  }

  return count ?? 0;
}

function tokyoDayRange(now = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const today = formatter.format(now);
  const start = new Date(`${today}T00:00:00+09:00`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);

  return {
    start: start.toISOString(),
    end: end.toISOString(),
  };
}

async function getTodaySubscriberSubmissionCount(userId: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return 0;
  }

  const range = tokyoDayRange();
  const { count, error } = await supabase
    .from("submissions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("status", "completed")
    .eq("access_type", "subscriber")
    .eq("is_test", false)
    .gte("created_at", range.start)
    .lt("created_at", range.end);

  if (error) {
    throw new Error(error.message);
  }

  return count ?? 0;
}

export async function getBillingState(
  userId: string,
  options: { isAdmin?: boolean } = {},
): Promise<BillingState> {
  const row = await getOrCreateBillingRow(userId);
  const completedSubmissionCount = await getCompletedSubmissionCount(userId);
  const todaySubscriberSubmissionCount = await getTodaySubscriberSubmissionCount(userId);
  const isSubscriber = ACTIVE_SUBSCRIPTION_STATUSES.has(row.subscriptionStatus);
  const freeSubmissionUsed = row.freeSubmissionUsed || completedSubmissionCount > 0;
  const dailySubmissionLimit = 1;
  const dailySubmissionsRemaining = isSubscriber
    ? Math.max(0, dailySubmissionLimit - todaySubscriberSubmissionCount)
    : 0;
  const freeSubmissionsRemaining = !isSubscriber && !freeSubmissionUsed ? 1 : 0;
  const canSubmit = isSubscriber ? dailySubmissionsRemaining > 0 : !freeSubmissionUsed;

  return {
    ...row,
    completedSubmissionCount,
    todaySubscriberSubmissionCount,
    freeSubmissionUsed,
    freeSubmissionsRemaining,
    dailySubmissionsRemaining,
    dailySubmissionLimit,
    canSubmit,
    isSubscriber,
    isAdmin: Boolean(options.isAdmin),
    denialReason: canSubmit
      ? null
      : isSubscriber
        ? "今日の添削は完了済みです。次回は明日また利用できます。"
        : "無料添削は1回までです。3日間の無料体験を開始すると続けて利用できます。",
  };
}

export async function updateBillingCustomer(userId: string, stripeCustomerId: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return;
  }

  const { error } = await supabase.from("user_billing").upsert({
    user_id: userId,
    stripe_customer_id: stripeCustomerId,
    subscription_provider: "stripe",
    updated_at: new Date().toISOString(),
  });

  if (error) {
    throw new Error(error.message);
  }
}

export async function markFreeSubmissionUsed(userId: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return;
  }

  const { error } = await supabase.from("user_billing").upsert({
    user_id: userId,
    free_submission_used: true,
    updated_at: new Date().toISOString(),
  });

  if (error) {
    throw new Error(error.message);
  }
}

export async function updateBillingFromSubscription(input: {
  userId: string;
  stripeCustomerId: string;
  stripeSubscriptionId: string;
  subscriptionStatus: string;
  trialEndsAt: string | null;
  currentPeriodEndsAt: string | null;
  cancelAtPeriodEnd: boolean;
}) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return;
  }

  const { error } = await supabase.from("user_billing").upsert({
    user_id: input.userId,
    subscription_provider: "stripe",
    stripe_customer_id: input.stripeCustomerId,
    stripe_subscription_id: input.stripeSubscriptionId,
    subscription_status: input.subscriptionStatus,
    trial_ends_at: input.trialEndsAt,
    current_period_ends_at: input.currentPeriodEndsAt,
    cancel_at_period_end: input.cancelAtPeriodEnd,
    updated_at: new Date().toISOString(),
  });

  if (error) {
    throw new Error(error.message);
  }
}

export async function updateBillingFromApplePurchase(input: {
  userId: string;
  appleOriginalTransactionId: string;
  appleTransactionId: string;
  appleProductId: string;
  appleEnvironment: string | null;
  applePurchaseToken: string | null;
  subscriptionStatus: string;
  currentPeriodEndsAt: string | null;
}) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return;
  }

  const { error } = await supabase.from("user_billing").upsert({
    user_id: input.userId,
    subscription_provider: "apple",
    apple_original_transaction_id: input.appleOriginalTransactionId,
    apple_transaction_id: input.appleTransactionId,
    apple_product_id: input.appleProductId,
    apple_environment: input.appleEnvironment,
    apple_purchase_token: input.applePurchaseToken,
    apple_last_synced_at: new Date().toISOString(),
    subscription_status: input.subscriptionStatus,
    trial_ends_at: null,
    current_period_ends_at: input.currentPeriodEndsAt,
    cancel_at_period_end: false,
    updated_at: new Date().toISOString(),
  });

  if (error) {
    throw new Error(error.message);
  }
}

export async function updateBillingFromGooglePurchase(input: {
  userId: string;
  googlePurchaseToken: string;
  googleOrderId: string | null;
  googleProductId: string;
  googleBasePlanId: string | null;
  subscriptionStatus: string;
  currentPeriodEndsAt: string | null;
}) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return;
  }

  const { error } = await supabase.from("user_billing").upsert({
    user_id: input.userId,
    subscription_provider: "google",
    google_purchase_token: input.googlePurchaseToken,
    google_order_id: input.googleOrderId,
    google_product_id: input.googleProductId,
    google_base_plan_id: input.googleBasePlanId,
    google_last_synced_at: new Date().toISOString(),
    subscription_status: input.subscriptionStatus,
    trial_ends_at: null,
    current_period_ends_at: input.currentPeriodEndsAt,
    cancel_at_period_end: false,
    updated_at: new Date().toISOString(),
  });

  if (error) {
    throw new Error(error.message);
  }
}
