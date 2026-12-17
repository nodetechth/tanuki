import Link from "next/link";

const sections: { title: string; body: React.ReactNode }[] = [
  {
    title: "取得する情報",
    body: (
      <ul>
        <li>アカウント情報: メールアドレス、ログイン情報（パスワードは暗号化して保存され、運営者も見ることはできません）</li>
        <li>学習データ: 保存した単語、単語フォルダ、記事のお気に入り・完了状況、学習設定、初回設定での回答</li>
        <li>お問い合わせ: お問い合わせ本文、添付されたスクリーンショット、アプリのバージョン、端末の種類・OSバージョン</li>
      </ul>
    ),
  },
  {
    title: "録音した音声について",
    body: (
      <p>
        現在のバージョンでは、シャドーイングで録音した音声はお使いの端末の中だけで再生に使い、運営者のサーバーには送信しません。
        今後、録音を使った添削機能を提供する場合は、送信する内容と目的をアプリ内で事前にお知らせします。
      </p>
    ),
  },
  {
    title: "学習リマインダーについて",
    body: (
      <p>
        学習リマインダーの通知は端末の中で設定され、通知の時刻などの情報をサーバーに送ることはありません。
      </p>
    ),
  },
  {
    title: "利用目的",
    body: (
      <p>
        アカウントの管理、学習データの保存と端末間の同期、パスワード再設定などのメール送信、お問い合わせへの対応、
        不具合の調査、サービスの改善のために利用します。
      </p>
    ),
  },
  {
    title: "第三者への提供・広告",
    body: (
      <p>
        法令に基づく場合を除き、取得した情報を本人の同意なく第三者に提供しません。
        広告の表示や、他社のアプリ・ウェブサイトをまたいだ利用者の追跡（トラッキング）は行いません。
      </p>
    ),
  },
  {
    title: "利用している外部サービス",
    body: (
      <>
        <p>サービスの提供のため、次の外部サービスに情報の保存や処理を委託しています。</p>
        <ul>
          <li>Supabase: ログイン認証、学習データの保存</li>
          <li>Vercel: ウェブサイトとアプリ用サーバーの運用</li>
          <li>Cloudflare: 教材音声の配信、お問い合わせの添付ファイルの保存</li>
          <li>Resend: パスワード再設定などのメール送信</li>
          <li>Apple: アプリの配信</li>
        </ul>
        <p>今後、有料プランや添削機能を提供する場合は、決済や音声評価のサービスを追加し、このポリシーを更新します。</p>
      </>
    ),
  },
  {
    title: "アカウントとデータの削除",
    body: (
      <p>
        アプリの「設定」→「ログイン」→「アカウントを削除」から、いつでもアカウントを削除できます。
        削除すると、アカウント情報と学習データはすぐに削除され、元に戻せません。
        お問い合わせの記録は対応履歴として残りますが、アカウントとのひも付けは削除されます。
      </p>
    ),
  },
  {
    title: "ポリシーの変更",
    body: <p>内容を変更する場合は、このページで最新の内容をお知らせします。</p>,
  },
  {
    title: "お問い合わせ",
    body: (
      <p>
        個人情報の確認・削除、その他のお問い合わせは、
        <a href="mailto:takehiro@nodetech.jp">takehiro@nodetech.jp</a>
        までご連絡ください。
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <main className="legal-page">
      <section className="legal-card">
        <Link className="legal-back" href="/">tanuki</Link>
        <p className="legal-eyebrow">Privacy Policy</p>
        <h1>プライバシーポリシー</h1>
        <p className="legal-lead">
          Tanuki（運営: Takehiro Hayashi）は、英語学習アプリ「Tanuki」とウェブサイト（tanuki.nodetech.jp）で扱う情報について、
          次のとおり取り扱います。
        </p>

        <div className="legal-stack">
          {sections.map((section) => (
            <section key={section.title}>
              <h2>{section.title}</h2>
              {section.body}
            </section>
          ))}
        </div>

        <p className="legal-updated">最終更新日: 2026年12月17日</p>
      </section>
    </main>
  );
}
