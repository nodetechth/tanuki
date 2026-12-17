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

## 送信元（2026-12-17〜）

- 送信は Resend 経由（SMTP: `smtp.resend.com:465`、ユーザー名 `resend`）。送信者名「Tanuki」、送信元 `noreply@tanuki.nodetech.jp`
- Resend のドメイン `tanuki.nodetech.jp`（東京リージョン）。DKIM / SPF / DMARC のレコードは Cloudflare の DNS に追加済み（コメント「Resend (Tanuki auth mail)」）
- SMTPのパスワードは、Resend の送信専用キー「Tanuki Supabase SMTP (send only)」（tanuki.nodetech.jp からの送信のみ可能）。Supabase にだけ登録しており、手元には残していない。作り直す場合は Resend で同じ権限のキーを作り、Supabase の SMTP Settings に入れ直す
- `.env.local` の `RESEND_API_KEY` は Full access のキー（ドメイン追加などの管理用）。Supabase には使わない
- 送信上限は Supabase 側で 1時間100通。Resend の無料プランは月3,000通・1日100通まで
- 他のアプリ（Peelzy など）は、それぞれのサブドメイン（例: `noreply@peelzy.nodetech.jp`）で別に登録する
