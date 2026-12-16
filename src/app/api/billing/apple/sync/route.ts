import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRequestUser } from "@/lib/auth";
import { getBillingState, updateBillingFromApplePurchase } from "@/lib/billing";

const appleSyncSchema = z.object({
  environment: z.string().trim().max(40).nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  isActive: z.boolean().default(true),
  originalTransactionId: z.string().trim().min(1),
  productId: z.string().trim().min(1),
  purchaseToken: z.string().trim().nullable().optional(),
  source: z.enum(["purchase", "restore", "active-subscription"]).default("purchase"),
  transactionId: z.string().trim().min(1),
});

export async function POST(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "ログインしてください。" }, { status: 401 });
  }

  const parsed = appleSyncSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Apple決済情報の形式が正しくありません。" },
      { status: 400 },
    );
  }

  const allowedProductIds = appleSubscriptionProductIds();
  if (!allowedProductIds.has(parsed.data.productId)) {
    return NextResponse.json(
      { error: "このAppleサブスクリプション商品IDはTanukiで許可されていません。" },
      { status: 400 },
    );
  }

  await updateBillingFromApplePurchase({
    userId: user.id,
    appleOriginalTransactionId: parsed.data.originalTransactionId,
    appleTransactionId: parsed.data.transactionId,
    appleProductId: parsed.data.productId,
    appleEnvironment: parsed.data.environment ?? null,
    applePurchaseToken: parsed.data.purchaseToken ?? null,
    subscriptionStatus: parsed.data.isActive ? "active" : "expired",
    currentPeriodEndsAt: parsed.data.expiresAt ?? null,
  });

  const billing = await getBillingState(user.id);
  return NextResponse.json({
    billing,
    synced: true,
  });
}

function appleSubscriptionProductIds() {
  return new Set(
    (process.env.APPLE_SUBSCRIPTION_PRODUCT_IDS ?? "jp.nodetech.tanuki.premium.monthly")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );
}
