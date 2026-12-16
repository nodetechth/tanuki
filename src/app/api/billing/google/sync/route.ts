import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRequestUser } from "@/lib/auth";
import { getBillingState, updateBillingFromGooglePurchase } from "@/lib/billing";

const googleSyncSchema = z.object({
  basePlanId: z.string().trim().max(120).nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  isActive: z.boolean().default(true),
  orderId: z.string().trim().max(240).nullable().optional(),
  productId: z.string().trim().min(1),
  purchaseToken: z.string().trim().min(1),
  source: z.enum(["purchase", "restore", "active-subscription"]).default("purchase"),
});

export async function POST(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "ログインしてください。" }, { status: 401 });
  }

  const parsed = googleSyncSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Google Play決済情報の形式が正しくありません。" },
      { status: 400 },
    );
  }

  const allowedProductIds = googleSubscriptionProductIds();
  if (!allowedProductIds.has(parsed.data.productId)) {
    return NextResponse.json(
      { error: "このGoogle Playサブスクリプション商品IDはTanukiで許可されていません。" },
      { status: 400 },
    );
  }

  await updateBillingFromGooglePurchase({
    userId: user.id,
    googlePurchaseToken: parsed.data.purchaseToken,
    googleOrderId: parsed.data.orderId ?? null,
    googleProductId: parsed.data.productId,
    googleBasePlanId: parsed.data.basePlanId ?? null,
    subscriptionStatus: parsed.data.isActive ? "active" : "expired",
    currentPeriodEndsAt: parsed.data.expiresAt ?? null,
  });

  const billing = await getBillingState(user.id);
  return NextResponse.json({
    billing,
    synced: true,
  });
}

function googleSubscriptionProductIds() {
  return new Set(
    (
      process.env.GOOGLE_PLAY_SUBSCRIPTION_PRODUCT_IDS ??
      process.env.GOOGLE_SUBSCRIPTION_PRODUCT_IDS ??
      "tanuki_premium_monthly"
    )
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );
}
