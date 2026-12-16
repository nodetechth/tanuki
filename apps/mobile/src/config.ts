const fallbackAppUrl = "https://tanuki.nodetech.jp";

export const appConfig = {
  appUrl: normalizeUrl(process.env.EXPO_PUBLIC_APP_URL ?? fallbackAppUrl),
  iosSubscriptionProductId:
    process.env.EXPO_PUBLIC_IOS_SUBSCRIPTION_PRODUCT_ID ??
    "jp.nodetech.tanuki.premium.monthly",
  androidSubscriptionProductId:
    process.env.EXPO_PUBLIC_ANDROID_SUBSCRIPTION_PRODUCT_ID ??
    "tanuki_premium_monthly",
};

function normalizeUrl(value: string) {
  return value.replace(/\/+$/, "");
}
