import { Platform } from "react-native";
import type { ActiveSubscription, ProductSubscription, Purchase } from "expo-iap";

import { appConfig } from "../config";
import type { ApplePurchaseSyncInput } from "../api/billing";

type ExpoIapModule = typeof import("expo-iap");

const PURCHASE_TIMEOUT_MS = 1000 * 60 * 2;

export function canUseAppleIap() {
  return Platform.OS === "ios" && Boolean(appConfig.iosSubscriptionProductId);
}

export async function loadAppleIap() {
  if (Platform.OS !== "ios") {
    throw new Error("Apple決済はiOSアプリで利用できます。");
  }

  try {
    return await import("expo-iap");
  } catch {
    throw new Error(
      "Apple決済モジュールを読み込めませんでした。Development Buildを作り直してから、もう一度お試しください。",
    );
  }
}

export async function fetchAppleSubscriptionProduct(iap: ExpoIapModule) {
  const products = await iap.fetchProducts({
    skus: [appConfig.iosSubscriptionProductId],
    type: "subs",
  });
  const product = Array.isArray(products)
    ? products.find((item) => item.id === appConfig.iosSubscriptionProductId)
    : null;

  return product as ProductSubscription | null;
}

export async function requestAppleSubscription({
  appAccountToken,
  iap,
}: {
  appAccountToken?: string;
  iap: ExpoIapModule;
}) {
  return new Promise<Purchase>((resolve, reject) => {
    const cleanup = () => {
      purchaseSubscription.remove();
      errorSubscription.remove();
      clearTimeout(timer);
    };

    const purchaseSubscription = iap.purchaseUpdatedListener((purchase) => {
      if (purchase.productId !== appConfig.iosSubscriptionProductId) {
        return;
      }
      cleanup();
      resolve(purchase);
    });
    const errorSubscription = iap.purchaseErrorListener((error) => {
      cleanup();
      reject(new Error(error.message || "Apple決済を完了できませんでした。"));
    });
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Apple決済の応答がありませんでした。もう一度お試しください。"));
    }, PURCHASE_TIMEOUT_MS);

    void iap.requestPurchase({
      request: {
        apple: {
          appAccountToken,
          sku: appConfig.iosSubscriptionProductId,
        },
      },
      type: "subs",
    }).catch((error: unknown) => {
      cleanup();
      reject(error instanceof Error ? error : new Error(String(error)));
    });
  });
}

export function purchaseToAppleSyncInput(
  purchase: Purchase,
  source: ApplePurchaseSyncInput["source"],
): ApplePurchaseSyncInput {
  const iosPurchase = purchase as Purchase & {
    environmentIOS?: string | null;
    expirationDateIOS?: number | null;
    originalTransactionIdentifierIOS?: string | null;
    transactionId?: string | null;
  };
  const transactionId = iosPurchase.transactionId ?? iosPurchase.id;
  return {
    environment: iosPurchase.environmentIOS ?? null,
    expiresAt: timestampToIso(iosPurchase.expirationDateIOS),
    isActive: true,
    originalTransactionId: iosPurchase.originalTransactionIdentifierIOS ?? transactionId,
    productId: iosPurchase.productId,
    purchaseToken: iosPurchase.purchaseToken ?? null,
    source,
    transactionId,
  };
}

export function activeSubscriptionToAppleSyncInput(
  subscription: ActiveSubscription,
): ApplePurchaseSyncInput {
  return {
    environment: subscription.environmentIOS ?? null,
    expiresAt: timestampToIso(subscription.expirationDateIOS),
    isActive: subscription.isActive,
    originalTransactionId: subscription.transactionId,
    productId: subscription.productId,
    purchaseToken: subscription.purchaseToken ?? null,
    source: "active-subscription",
    transactionId: subscription.transactionId,
  };
}

function timestampToIso(value: number | null | undefined) {
  if (!value || !Number.isFinite(value)) {
    return null;
  }
  return new Date(value).toISOString();
}
