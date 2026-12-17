# 認証メールの件名・本文

Supabase Auth が送るメール（パスワード再設定・メール確認・メールアドレス変更・ログインリンク）の件名と本文です。
`templates.json` の内容を Supabase の管理APIで本番プロジェクトに反映しています（2026-12-17）。

反映方法（Supabase CLI でログイン済みの端末で実行）:

```bash
T=$(security find-generic-password -s "Supabase CLI" -w | sed 's/^go-keyring-base64://' | base64 -d)
curl -X PATCH -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
  --data @supabase/auth-email/templates.json \
  https://api.supabase.com/v1/projects/tkkkjyvuxfiaacibynpv/config/auth
```

ダッシュボードの Authentication → Emails から直接編集してもよいですが、その場合はこのファイルも合わせて更新してください。

## 送信者名について

送信者名（今は「Supabase Auth」）と送信元アドレスは、Supabase標準のメール送信では変えられません。
変えるには Authentication → Emails → SMTP Settings で独自のSMTPを設定します。
Supabase標準の送信は1時間あたりの送信数が少なく（開発向け）、本番公開前に独自SMTPへ切り替える必要があります。
