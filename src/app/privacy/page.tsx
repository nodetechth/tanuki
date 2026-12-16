import Link from "next/link";

export default function PrivacyPage() {
  return (
    <main className="legal-page">
      <section className="legal-card">
        <Link className="legal-back" href="/">tanuki</Link>
        <p className="legal-eyebrow">Privacy Policy</p>
        <h1>プライバシーポリシー</h1>
        <p className="legal-lead">
          Tanukiは、英語学習と発音添削のために必要な情報だけを扱います。
          取得した情報は、学習体験の提供、品質改善、不具合対応のために利用します。
        </p>

        <div className="legal-stack">
          <section>
            <h2>取得する情報</h2>
            <p>
              メールアドレス、ログイン情報、保存した単語、単語フォルダ、学習設定、記事のお気に入り、
              録音音声、発音評価結果、AI添削結果、利用状況に関する情報を取得することがあります。
            </p>
          </section>
          <section>
            <h2>利用目的</h2>
            <p>
              アカウント管理、単語や学習履歴の同期、録音音声の発音評価、AI添削、サブスクリプション管理、
              不具合調査、サービス改善のために利用します。
            </p>
          </section>
          <section>
            <h2>外部サービス</h2>
            <p>
              認証・データ保存にSupabase、決済にStripe、音声評価やAI添削に外部AI/APIサービスを利用する場合があります。
              録音音声は発音評価と添削のために送信されます。
            </p>
          </section>
          <section>
            <h2>お問い合わせ</h2>
            <p>
              個人情報の確認、削除、その他のお問い合わせは、
              <a href="mailto:takehiro@nodetech.jp">takehiro@nodetech.jp</a>
              までご連絡ください。
            </p>
          </section>
        </div>

        <p className="legal-updated">最終更新日: 2026年5月17日</p>
      </section>
    </main>
  );
}
