import { appConfig } from "../config";

export type ApplePurchaseSyncInput = {
  environment?: string | null;
  expiresAt?: string | null;
  isActive: boolean;
  originalTransactionId: string;
  productId: string;
  purchaseToken?: string | null;
  source: "purchase" | "restore" | "active-subscription";
  transactionId: string;
};

export type GooglePurchaseSyncInput = {
  basePlanId?: string | null;
  expiresAt?: string | null;
  isActive: boolean;
  orderId?: string | null;
  productId: string;
  purchaseToken: string;
  source: "purchase" | "restore" | "active-subscription";
};

export async function syncApplePurchase({
  accessToken,
  purchase,
}: {
  accessToken: string;
  purchase: ApplePurchaseSyncInput;
}) {
  const response = await fetch(`${appConfig.appUrl}/api/billing/apple/sync`, {
    body: JSON.stringify(purchase),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    method: "POST",
  });
  const data = (await response.json().catch(() => ({}))) as {
    billing?: unknown;
    error?: string;
    synced?: boolean;
  };

  if (!response.ok || !data.synced) {
    throw new Error(data.error ?? "Apple決済の反映に失敗しました。");
  }

  return data.billing;
}

export async function syncGooglePurchase({
  accessToken,
  purchase,
}: {
  accessToken: string;
  purchase: GooglePurchaseSyncInput;
}) {
  const response = await fetch(`${appConfig.appUrl}/api/billing/google/sync`, {
    body: JSON.stringify(purchase),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    method: "POST",
  });
  const data = (await response.json().catch(() => ({}))) as {
    billing?: unknown;
    error?: string;
    synced?: boolean;
  };

  if (!response.ok || !data.synced) {
    throw new Error(data.error ?? "Google Play決済の反映に失敗しました。");
  }

  return data.billing;
}
