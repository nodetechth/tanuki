import Link from "next/link";

export default function TermsPage() {
  return (
    <main className="legal-page">
      <section className="legal-card">
        <Link className="legal-back" href="/">tanuki</Link>
        <p className="legal-eyebrow">Terms of Use</p>
        <h1>利用規約</h1>
        <p className="legal-lead">
          この規約は、Tanukiの利用条件を定めるものです。サービスを利用することで、本規約に同意したものとみなします。
        </p>

        <div className="legal-stack">
          <section>
            <h2>サービス内容</h2>
            <p>
              Tanukiは、英語の単語学習、リスニング、シャドーイング、録音音声の発音評価、AI添削を支援する学習サービスです。
            </p>
          </section>
          <section>
            <h2>AI添削について</h2>
            <p>
              AI添削や発音評価は学習支援を目的とした参考情報です。評価結果の完全性や正確性を保証するものではありません。
              重要な判断には、必要に応じて専門家の確認を行ってください。
            </p>
          </section>
          <section>
            <h2>禁止事項</h2>
            <p>
              不正アクセス、他者の権利侵害、サービス運営を妨げる行為、不適切な音声や内容の送信、
              法令に反する利用を禁止します。
            </p>
          </section>
          <section>
            <h2>変更・停止</h2>
            <p>
              サービス内容、料金、提供条件は、必要に応じて変更または停止する場合があります。
              重要な変更がある場合は、可能な範囲で事前に案内します。
            </p>
          </section>
        </div>

        <p className="legal-updated">最終更新日: 2026年5月17日</p>
      </section>
    </main>
  );
}
