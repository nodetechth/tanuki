// 初回リリースで出す機能の切り替え。
// コードは残したまま、false の機能は画面に出さない。
export const features = {
  // シャドーイング添削（録音提出 → Azure発音評価 → AIフィードバック）
  shadowingFeedback: false,
  // サブスクリプション購入（Apple IAP / Google Play Billing / Stripe）
  subscriptions: false,
} as const;
