import { Platform } from "react-native";
import type { ActiveSubscription, ProductSubscription, Purchase, SubscriptionOffer } from "expo-iap";

import { syncGooglePurchase, type GooglePurchaseSyncInput } from "../api/billing";
import { appConfig } from "../config";

type ExpoIapModule = typeof import("expo-iap");

const PURCHASE_TIMEOUT_MS = 1000 * 60 * 2;

export function canUseGooglePlayBilling() {
  return Platform.OS === "android" && Boolean(appConfig.androidSubscriptionProductId);
}

export async function loadGooglePlayBilling() {
  if (Platform.OS !== "android") {
    throw new Error("Google Play決済はAndroidアプリで利用できます。");
  }

  try {
    return await import("expo-iap");
  } catch {
    throw new Error(
      "Google Play決済モジュールを読み込めませんでした。Development Buildを作り直してから、もう一度お試しください。",
    );
  }
}

export async function fetchGoogleSubscriptionProduct(iap: ExpoIapModule) {
  const products = await iap.fetchProducts({
    skus: [appConfig.androidSubscriptionProductId],
    type: "subs",
  });
  const product = Array.isArray(products)
    ? products.find((item) => item.id === appConfig.androidSubscriptionProductId)
    : null;

  return product as ProductSubscription | null;
}

export function firstGoogleSubscriptionOffer(product: ProductSubscription) {
  const offers = (product.subscriptionOffers ?? []) as SubscriptionOffer[];
  return offers.find((offer) => offer.offerTokenAndroid) ?? null;
}

export async function requestGoogleSubscription({
  iap,
  offer,
}: {
  iap: ExpoIapModule;
  offer: SubscriptionOffer;
}) {
  const offerToken = offer.offerTokenAndroid;
  if (!offerToken) {
    throw new Error("Google Play Consoleの商品に購入可能なオファーがありません。Base plan / Offer設定を確認してください。");
  }

  return new Promise<Purchase>((resolve, reject) => {
    const cleanup = () => {
      purchaseSubscription.remove();
      errorSubscription.remove();
      clearTimeout(timer);
    };

    const purchaseSubscription = iap.purchaseUpdatedListener((purchase) => {
      if (purchase.productId !== appConfig.androidSubscriptionProductId) {
        return;
      }
      cleanup();
      resolve(purchase);
    });
    const errorSubscription = iap.purchaseErrorListener((error) => {
      cleanup();
      reject(new Error(error.message || "Google Play決済を完了できませんでした。"));
    });
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Google Play決済の応答がありませんでした。もう一度お試しください。"));
    }, PURCHASE_TIMEOUT_MS);

    void iap.requestPurchase({
      request: {
        google: {
          skus: [appConfig.androidSubscriptionProductId],
          subscriptionOffers: [
            {
              offerToken,
              sku: appConfig.androidSubscriptionProductId,
            },
          ],
        },
      },
      type: "subs",
    }).catch((error: unknown) => {
      cleanup();
      reject(error instanceof Error ? error : new Error(String(error)));
    });
  });
}

export function purchaseToGoogleSyncInput(
  purchase: Purchase,
  source: GooglePurchaseSyncInput["source"],
): GooglePurchaseSyncInput {
  const androidPurchase = purchase as Purchase & {
    currentPlanId?: string | null;
    purchaseTokenAndroid?: string | null;
    transactionId?: string | null;
  };
  const purchaseToken = androidPurchase.purchaseTokenAndroid ?? androidPurchase.purchaseToken;
  if (!purchaseToken) {
    throw new Error("Google Playの購入トークンが取得できませんでした。もう一度お試しください。");
  }

  return {
    basePlanId: androidPurchase.currentPlanId ?? null,
    expiresAt: null,
    isActive: true,
    orderId: androidPurchase.transactionId ?? androidPurchase.id ?? null,
    productId: androidPurchase.productId,
    purchaseToken,
    source,
  };
}

export function activeSubscriptionToGoogleSyncInput(
  subscription: ActiveSubscription,
): GooglePurchaseSyncInput {
  const purchaseToken = subscription.purchaseTokenAndroid ?? subscription.purchaseToken;
  if (!purchaseToken) {
    throw new Error("Google Playの復元用購入トークンが取得できませんでした。");
  }

  return {
    basePlanId: subscription.currentPlanId ?? subscription.basePlanIdAndroid ?? null,
    expiresAt: null,
    isActive: subscription.isActive,
    orderId: subscription.transactionId,
    productId: subscription.productId,
    purchaseToken,
    source: "active-subscription",
  };
}

export async function syncGoogleActiveSubscription({
  accessToken,
  iap,
}: {
  accessToken: string;
  iap: ExpoIapModule;
}) {
  const activeSubscriptions = await iap.getActiveSubscriptions([
    appConfig.androidSubscriptionProductId,
  ]);
  const subscription = activeSubscriptions.find(
    (item) => item.productId === appConfig.androidSubscriptionProductId && item.isActive,
  );
  if (!subscription) {
    return false;
  }
  await syncGooglePurchase({
    accessToken,
    purchase: activeSubscriptionToGoogleSyncInput(subscription),
  });
  return true;
}
