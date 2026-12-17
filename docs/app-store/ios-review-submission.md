# App Store 審査提出の入力内容（iOS 1.0.0）

App Store Connect の「Tanuki」に入力する内容の下書きです（2026-12-17 作成）。
初回リリースは無料で、シャドーイング添削と課金は含めません（`apps/mobile/src/features.ts`）。

文字数の上限は App Store Connect の画面で最終確認してください。

---

## 1. アプリ情報（「アプリ情報」ページ）

| 項目 | 入力内容 |
|---|---|
| 名前（30文字まで） | `Tanuki：英語シャドーイング` |
| サブタイトル（30文字まで） | `聞いて、まねして、英語の耳と口を育てる` |
| プライマリカテゴリ | 教育 |
| セカンダリカテゴリ | 辞書/辞典/その他（任意） |
| コンテンツ配信権 | 「サードパーティのコンテンツを含まない」（記事は自作、音声は自作の合成音声） |
| 年齢制限 | 下の「4. 年齢制限」の回答で 4+ になる |

名前は App Store 全体で重複できません。使えない場合の候補:
`Tanuki - 英語シャドーイング` / `Tanuki 英語シャドーイング＆単語` / `たぬき英語：シャドーイング`

## 2. バージョン情報（「1.0 提出準備中」ページ）

### プロモーションテキスト（170文字まで。審査なしでいつでも変更可）

```
ネイティブ音声のお手本を聞いて、まねして、録音して聞き比べ。アメリカ英語とイギリス英語の両方で、毎日少しずつシャドーイングを続けられます。
```

### 説明文（4000文字まで）

```
Tanuki は、シャドーイングで英語の「聞く力」と「話す力」を育てる学習アプリです。
短い英文のお手本を聞いて、そのまままねして声に出す。毎日の数分を、英語に慣れる時間に変えます。

■ シャドーイング
・お手本の音声を聞きながら、すぐ後を追って声に出して練習
・自分の声を録音して、お手本と聞き比べ
・文ごとの練習ポイントで、つまずきやすい音やリズムを確認
・練習を終えたら完了チェックで、続けた記録が残ります

■ リスニング
・ビジネス、ニュース、生活、テクノロジーなど身近なテーマの英文
・アメリカ英語とイギリス英語を切り替えて聞ける
・文をタップすると、その文から再生
・話すスピード（WPM）が表示されるので、自分に合った記事を選べます

■ 単語検索と復習
・記事の中の単語を長押しすると、意味と例文をすぐ確認
・意味ごとに、日常会話とビジネスの2種類の例文
・使い方のニュアンスや、日本人が間違えやすいポイントも解説
・気になった単語は保存して、フォルダ分けして復習

■ 続けやすい仕組み
・学習リマインダーで、決めた時間に練習をお知らせ
・お気に入りの記事を優先して表示

■ こんな方におすすめ
・英語を聞き取れるようになりたい
・ネイティブらしい発音やリズムを身につけたい
・すき間時間に、毎日少しずつ英語に触れたい
・ビジネスで使う英語表現にも慣れておきたい

すべての機能を無料でお使いいただけます。

プライバシーポリシー: https://tanuki.nodetech.jp/privacy
利用規約: https://tanuki.nodetech.jp/terms
```

### キーワード（100文字まで、カンマ区切り、名前に含まれる語は不要）

```
英語,リスニング,発音,英会話,英単語,単語帳,ビジネス英語,スピーキング,音読,TOEIC,英検,ニュース,イギリス英語,アメリカ英語,勉強
```

### URL

| 項目 | 入力内容 |
|---|---|
| サポートURL | `https://tanuki.nodetech.jp/contact` |
| マーケティングURL | 空欄（LPは「Webアプリで提供中」の記載があるため、アプリ公開に合わせて直してから入れる） |
| プライバシーポリシーURL（「アプリのプライバシー」ページ） | `https://tanuki.nodetech.jp/privacy` |

### その他

| 項目 | 入力内容 |
|---|---|
| 著作権 | `2026 Takehiro Hayashi` |
| ビルド | 最新の TestFlight ビルドを選ぶ |
| バージョンのリリース | 「このバージョンを手動でリリースする」がおすすめ（審査通過後に自分のタイミングで公開） |

## 3. App のプライバシー（「アプリのプライバシー」ページ）

「データを収集していますか？」→ **はい**

| データの種類 | 用途 | ユーザーにリンク | トラッキング |
|---|---|---|---|
| 連絡先情報 → メールアドレス | Appの機能 | はい | いいえ |
| ID → ユーザID | Appの機能 | はい | いいえ |
| ユーザコンテンツ → カスタマーサポート | Appの機能 | はい | いいえ |
| ユーザコンテンツ → その他のユーザコンテンツ（保存単語、お気に入り、学習の完了状況、初回設定の回答） | Appの機能 | はい | いいえ |
| 診断 → その他の診断データ（問い合わせに付く端末情報・アプリのバージョン） | Appの機能 | はい | いいえ |

選ばないもの:
- オーディオデータ: 録音は端末内だけで使い、送信しないため「収集」に当たらない
- 購入、位置情報、閲覧履歴、使用状況データ、広告データ: 扱っていない
- トラッキング: 一切なし（広告SDK・解析SDKなし）

添削機能（録音の送信）や課金を有効にするリリースでは、オーディオデータと購入を追加し、プライバシーポリシーも更新すること。

## 4. 年齢制限

すべての質問に「なし」／「いいえ」で回答 → 4+

- 暴力・性的表現・恐怖・ギャンブル・アルコール等: なし
- ユーザー同士のやり取り（チャット・投稿の共有）: なし
- Webの無制限アクセス: なし
- 保護者による使用制限機能: なし

## 5. 価格と配信状況

| 項目 | 入力内容 |
|---|---|
| 価格 | 無料 |
| 配信地域 | 日本（アプリは日本語のみ。海外対応は後で追加できる） |
| App内課金 | 今回は登録・提出しない |

## 6. App Review に関する情報

### サインイン情報（必須）

審査担当者がログインできるアカウントを用意する。

- 例: `appreview@nodetech.jp`（受信できるアドレスである必要はないが、問い合わせ用に Google Workspace のグループにしておくと安全）
- アプリの新規登録から作成し、パスワードは App Store Connect の入力欄にだけ記入する
- 審査中はこのアカウントを削除・パスワード変更しない（アカウント削除の動作確認は別のアカウントで行う）

### 連絡先

氏名、電話番号、メールアドレス（審査で問題があったときに Apple から連絡が来る）

### メモ（審査担当者へのメッセージ）

```
Thank you for reviewing Tanuki.

Tanuki is a free English shadowing app for Japanese learners. All features in this version are free. There are no in-app purchases or subscriptions.

How to try the main features:
1. Sign in with the demo account above.
2. Listening tab (リスニング): open an article and tap a sentence to play the native audio from that sentence. US/UK voices can be switched.
3. Shadowing tab (シャドーイング): open an article, listen to the model audio, record your voice, and play it back to compare. Recordings stay on the device and are not uploaded.
4. Long-press any word in an article, or use the search tab (検索), to see meanings and examples. Words can be saved to folders.

Microphone: used only to record the user's voice for self-comparison during shadowing.
Notifications: optional local study reminders scheduled on the device.
Account deletion: Settings > Login > "アカウントを削除" deletes the account and its learning data.

The app UI is in Japanese.
```

## 7. スクリーンショット

- iPhone 6.9インチ（1320×2868 または 1290×2796）を 3〜10 枚。必須はこのサイズのみで、他のiPhoneサイズは自動で縮小される
- iPad は `apps/mobile/app.json` の `supportsTablet` を `false` にしたビルドでは不要
- 素材は `docs/app-store/screenshots/` に置く

## 8. 提出前のチェック

- [ ] 名前・サブタイトル・説明文・キーワード・URLを入力
- [ ] アプリのプライバシーを回答して公開
- [ ] 年齢制限を回答
- [ ] 価格と配信地域を設定
- [ ] 審査用アカウントを作成し、サインイン情報とメモを入力
- [ ] スクリーンショットをアップロード
- [ ] iPad対応を外したビルドを選択
- [ ] 「審査用に追加」→「審査へ提出」
