# 課金テスト手順

この手順は、Tanukiの3日間無料体験から月額課金へ進むフローをテストするためのものです。

Web版はStripeを残します。iOSアプリ版はApp StoreのApple In-App Purchaseを使います。
Androidアプリ版はGoogle Play Billingを使います。

## 作成済みのStripeテスト商品

Stripeの接続先:

```text
NodeTech サンドボックス
```

作成済みの商品:

| 種類 | ID | 内容 |
|---|---|---|
| Product | `prod_URUFOCdTWOoiSx` | tanuki 有料プラン |
| Price | `price_1TSbGuFoMeSHXxvJXoxgvefh` | 月額980円 / JPY / monthly |

3日間無料体験はPrice側ではなく、アプリのCheckout作成時に `trial_period_days: 3` として付与しています。

## 必要な環境変数

ローカルの `.env.local` と、Vercel Project SettingsのProduction/Previewに以下を設定します。

```text
STRIPE_SECRET_KEY=sk_test_...
STRIPE_PRICE_ID=price_1TSbGuFoMeSHXxvJXoxgvefh
STRIPE_WEBHOOK_SECRET=whsec_...
NEXT_PUBLIC_APP_URL=https://tanuki.nodetech.jp
```

注意:

- `STRIPE_SECRET_KEY` と `STRIPE_WEBHOOK_SECRET` は秘密キーです。GitHubには絶対にコミットしません。
- `STRIPE_PRICE_ID` は今回作成したテスト用Price IDを指定します。
- Vercelに環境変数を追加・変更した後は、Productionを再デプロイしてください。

## Webhook設定

Stripe DashboardでWebhook Endpointを追加します。

```text
https://tanuki.nodetech.jp/api/webhooks/stripe
```

購読状態の同期に必要なイベント:

```text
checkout.session.completed
customer.subscription.created
customer.subscription.updated
customer.subscription.deleted
```

Webhook作成後に表示される署名シークレット `whsec_...` を `STRIPE_WEBHOOK_SECRET` に設定します。

## ローカルでWebhookを試す場合

Stripe CLIを使う場合は以下です。

```bash
stripe listen --forward-to localhost:3000/api/webhooks/stripe
```

表示された `whsec_...` を `.env.local` の `STRIPE_WEBHOOK_SECRET` に入れます。

## テスト決済の流れ

1. アプリにメールアドレスとパスワードでログインします。
2. `3日間無料体験` ボタンを押します。
3. Stripe Checkoutへ遷移します。
4. テストカードで決済します。

テストカード:

```text
4242 4242 4242 4242
有効期限: 将来の日付
CVC: 任意の3桁
郵便番号: 任意
```

5. Checkout成功後、`/?checkout=success&session_id=...` に戻ります。
6. アプリ側の `/api/billing/sync-checkout` が購読情報を同期します。
7. `user_billing.subscription_status` が `trialing` または `active` になれば成功です。

Webhookが設定済みの場合、Stripe側の購読更新も `/api/webhooks/stripe` 経由で同期されます。

## モバイルアプリで試す場合

TestFlightへ進めるiOSアプリではApple In-App Purchaseを使います。
Stripe CheckoutはWeb版用として残します。

事前にApp Store Connectで以下を作成します。

```text
Product ID: jp.nodetech.tanuki.premium.monthly
Type: Auto-Renewable Subscription
Free Trial: 3 days
```

ローカルWeb/API側には以下を設定します。

```text
APPLE_SUBSCRIPTION_PRODUCT_IDS=jp.nodetech.tanuki.premium.monthly
```

モバイル側には以下を設定します。

```text
EXPO_PUBLIC_IOS_SUBSCRIPTION_PRODUCT_ID=jp.nodetech.tanuki.premium.monthly
```

設定画面の「サブスクリプション」から `3日間無料体験を開始` を押します。

1. iOSの購入画面が開きます。
2. Sandbox/TestFlightのAppleアカウントで購入します。
3. アプリが `/api/billing/apple/sync` を呼び、ログイン中ユーザーの `user_billing` に購読状態を反映します。
4. 設定画面で `Appleの有料プランが有効です` と表示されれば成功です。

購入済みなのに反映されない場合は、設定画面の `購入を復元` を押します。

注意:

- `expo-iap` はネイティブモジュールなので、導入後はDevelopment Build/TestFlight Buildの作り直しが必要です。
- App Store Connect側の商品IDとアプリ側の `EXPO_PUBLIC_IOS_SUBSCRIPTION_PRODUCT_ID` が一致していないと、商品が見つかりません。
- 現時点ではTestFlight検証用に、StoreKitから返った購入情報をサーバーへ同期して有料判定しています。本番公開前にはApple App Store Server API / Server Notificationsでサーバー検証を強化するのが安全です。

## Web版でStripeを試す場合

## AndroidアプリでGoogle Play Billingを試す場合

Google Play Consoleで以下を作成します。

```text
Product ID: tanuki_premium_monthly
Type: Subscription
Base plan: monthly
Free trial: 3 days
```

ローカルWeb/API側には以下を設定します。

```text
GOOGLE_PLAY_SUBSCRIPTION_PRODUCT_IDS=tanuki_premium_monthly
```

モバイル側には以下を設定します。

```text
EXPO_PUBLIC_ANDROID_SUBSCRIPTION_PRODUCT_ID=tanuki_premium_monthly
```

設定画面の「サブスクリプション」から `3日間無料体験を開始` を押します。

1. Google Playの購入画面が開きます。
2. Google Play Consoleの内部テスターアカウントで購入します。
3. アプリが `/api/billing/google/sync` を呼び、ログイン中ユーザーの `user_billing` に購読状態を反映します。
4. 設定画面で `Google Playの有料プランが有効です` と表示されれば成功です。

購入済みなのに反映されない場合は、設定画面の `購入を復元` を押します。

注意:

- Google Play Billingもネイティブ機能なので、AndroidのDevelopment Build / 内部テストBuildの作り直しが必要です。
- Play Consoleの商品IDとアプリ側の `EXPO_PUBLIC_ANDROID_SUBSCRIPTION_PRODUCT_ID` が一致していないと、商品が見つかりません。
- Androidの購読検証は、本番公開前にGoogle Play Developer API / Real-time Developer Notificationsでサーバー検証を強化するのが安全です。

Web版では設定画面の「サブスクリプション」から `3日間無料体験を開始` を押します。

1. アプリがStripe CheckoutをSafariで開きます。
2. テストカード `4242 4242 4242 4242` で完了します。
3. Checkout成功後、`tanuki://billing/checkout-success` でアプリへ戻ります。
4. アプリが `/api/billing/sync-checkout` を呼び、ログイン中ユーザーの `user_billing` に購読状態を反映します。
5. 設定画面で `3日間無料体験中` または `有料プランが有効です` と表示されれば成功です。

ローカル検証では、Web/API側の `npm run dev` が起動している必要があります。

## 現在の実装

| ファイル | 役割 |
|---|---|
| `src/app/api/checkout/route.ts` | Stripe Checkout Sessionを作成 |
| `src/app/api/billing/sync-checkout/route.ts` | Checkout成功後に購読情報を同期 |
| `src/app/api/webhooks/stripe/route.ts` | Stripe Webhookで購読状態を同期 |
| `src/app/api/billing/portal/route.ts` | Customer Portalを開く |
| `src/app/api/billing/apple/sync/route.ts` | iOSアプリのApple購入/復元結果をDBへ同期 |
| `src/app/api/billing/google/sync/route.ts` | AndroidアプリのGoogle Play購入/復元結果をDBへ同期 |
| `apps/mobile/src/components/SettingsSheet.tsx` | モバイル設定画面からApple購入・復元・管理を実行 |
| `src/lib/billing.ts` | `user_billing` の購読状態を管理 |
| `src/lib/stripe-sync.ts` | Stripe SubscriptionをDBへ反映 |

## 次に確認すること

- Vercelに `STRIPE_SECRET_KEY` / `STRIPE_PRICE_ID` / `STRIPE_WEBHOOK_SECRET` が設定されているか
- Stripe DashboardでWebhook Endpointが作成済みか
- App Store ConnectでAppleサブスクリプション商品が作成済みか
- Google Play ConsoleでAndroidサブスクリプション商品と内部テスターが設定済みか
- Checkout完了後に `user_billing` が更新されるか
- Apple購入/復元後に `user_billing.subscription_provider=apple` になるか
- Google Play購入/復元後に `user_billing.subscription_provider=google` になるか
- 無料ユーザーと有料/体験中ユーザーで添削制限の表示が切り替わるか
