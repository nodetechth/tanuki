import Link from "next/link";

export default function ContactPage() {
  return (
    <main className="legal-page">
      <section className="legal-card">
        <Link className="legal-back" href="/">tanuki</Link>
        <p className="legal-eyebrow">Contact</p>
        <h1>お問い合わせ</h1>
        <p className="legal-lead">
          不具合、ログイン、課金、添削結果、データ削除に関するお問い合わせはメールでご連絡ください。
        </p>

        <div className="legal-stack">
          <section>
            <h2>連絡先</h2>
            <p>
              <a href="mailto:takehiro@nodetech.jp">takehiro@nodetech.jp</a>
            </p>
          </section>
          <section>
            <h2>送ってほしい情報</h2>
            <p>
              問題が起きた画面、発生日時、ログインに使っているメールアドレス、表示されたエラー文言を送ってください。
              添削エラーの場合は、エラーコードが表示されていれば一緒に送ってください。
            </p>
          </section>
          <section>
            <h2>返信について</h2>
            <p>
              個人開発中のため返信に時間がかかる場合があります。確認できた内容から順番に対応します。
            </p>
          </section>
        </div>
      </section>
    </main>
  );
}
