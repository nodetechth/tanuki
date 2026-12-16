"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Database,
  FileText,
  Headphones,
  Image as ImageIcon,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { getSupabaseBrowser } from "@/lib/supabase/browser";
import styles from "./AdminContentDashboard.module.css";

type WorkflowAction =
  | "saveJson"
  | "selectImages"
  | "validate"
  | "ttsDryRun"
  | "ttsGenerate"
  | "upsertDryRun"
  | "upsert";

type ArticleSummary = {
  id: string;
  contentType: "shadowing" | "listening" | string;
  title: string;
  publishedAt: string | null;
  wordCount: number | null;
  wpm: number | null;
  audioSources: {
    us: boolean;
    uk: boolean;
  };
  shadowingFocusCount?: number;
};

type ContentSummary = {
  total: number;
  shadowing: number;
  listening: number;
  withUsAudio: number;
  withUkAudio: number;
  shadowingFocusCoverage?: Array<{
    type: string;
    label: string;
    count: number;
  }>;
  recentArticles: ArticleSummary[];
  inputJson?: string;
  inputPath?: string;
};

type WorkflowResponse = {
  ok: boolean;
  action?: WorkflowAction;
  command?: string;
  stdout?: string;
  stderr?: string;
  error?: string;
};

const DEFAULT_INPUT = "templates/listening-articles.batch.template.json";

const quickGuide = [
  "ステップ1-Aで、AIに記事JSONを作らせるためのプロンプトを確認します。",
  "ステップ1-Bで、AIが出した記事JSONを貼り付けて保存します。",
  "ステップ2で画像URLを自動選定し、ステップ3以降は画面に並んでいる順番にボタンを押します。",
];

const promptChecklist = [
  "AIに `templates/listening-articles.prompt.template.md` の内容を渡します。",
  "現在のプロンプトは shadowing 10本、listening 10本を作る指示です。",
  "Shadowingは各教材に練習ポイント2〜4個を入れ、全体で音声変化が偏らないようにします。",
  "画像はAIに生成させず、Unsplash候補から安いmini系モデルで記事に近い1枚を選びます。",
  "似すぎる記事や品質NGはJSON確認で止まります。偏りや少し似ている記事は警告としてログに出ます。",
  "AIの返答は説明文なしのJSONだけにして、この画面の「記事JSON」に貼ります。",
];

const templateSamples = [
  "shadowing-sample-short-update: シャドーイングの短いサンプル1本",
  "listening-sample-library-spaces: リスニングのサンプル1本",
];

const workflowSteps: Array<{
  number: string;
  title: string;
  text: string;
  next: string;
  action: WorkflowAction;
  button: string;
  icon: typeof CheckCircle2;
}> = [
  {
    number: "2",
    title: "画像URLを自動選定",
    text: "Unsplashで候補画像を探し、mini系モデルで記事に近い1枚を選んでJSONへ追記します。",
    next: "ここでUnsplash APIとOpenAI APIを使います。すでに imageUrl が入っている記事はスキップします。",
    action: "selectImages",
    button: "画像を選定",
    icon: ImageIcon,
  },
  {
    number: "3",
    title: "記事JSONを確認",
    text: "必須項目、単語数、センテンス、タイムスタンプ構造、似通い、偏りをチェックします。",
    next: "品質NGはエラーで止まります。偏りや少し似ている記事は警告なので、内容を確認して問題なければ次へ進めます。",
    action: "validate",
    button: "JSONを確認",
    icon: CheckCircle2,
  },
  {
    number: "4",
    title: "音声生成のdry-run",
    text: "ElevenLabsへ送る対象、US/UK音声、センテンス数を事前確認します。",
    next: "dry-runは実際の音声を作りません。対象確認だけなので安全に押せます。",
    action: "ttsDryRun",
    button: "音声dry-run",
    icon: Headphones,
  },
  {
    number: "5",
    title: "音声を生成",
    text: "音声ファイルとセンテンスごとのタイムスタンプを生成します。",
    next: "ここでElevenLabs APIを使います。実行後、入力JSONに音声URLと再生位置が反映されます。",
    action: "ttsGenerate",
    button: "音声生成を実行",
    icon: Play,
  },
  {
    number: "6",
    title: "DB投入のdry-run",
    text: "Supabaseへ投入される行を確認します。公開前チェック用です。",
    next: "まだDBには書き込みません。公開日、記事タイプ、US/UK音声ありを確認します。",
    action: "upsertDryRun",
    button: "DB dry-run",
    icon: Database,
  },
  {
    number: "7",
    title: "DBへ反映",
    text: "listening_articlesへupsertし、アプリに表示できる状態にします。",
    next: "ここだけDBに書き込みます。反映後はアプリを再起動して表示と音声再生を確認します。",
    action: "upsert",
    button: "DBへ反映",
    icon: Sparkles,
  },
];

export function AdminContentDashboard() {
  const supabase = useMemo(() => getSupabaseBrowser(), []);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [summary, setSummary] = useState<ContentSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [isSummaryLoading, setIsSummaryLoading] = useState(false);
  const [runningAction, setRunningAction] = useState<WorkflowAction | null>(null);
  const [lastResult, setLastResult] = useState<WorkflowResponse | null>(null);
  const [jsonDraft, setJsonDraft] = useState("");
  const [form, setForm] = useState({
    inputPath: DEFAULT_INPUT,
    only: "",
    accents: "us,uk",
    urlPrefix: "",
    updateInput: true,
    includeDrafts: false,
  });

  useEffect(() => {
    let mounted = true;

    supabase?.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setAccessToken(data.session?.access_token ?? null);
      setEmail(data.session?.user.email ?? null);
    });

    const subscription = supabase?.auth.onAuthStateChange((_event, session) => {
      setAccessToken(session?.access_token ?? null);
      setEmail(session?.user.email ?? null);
    });

    return () => {
      mounted = false;
      subscription?.data.subscription.unsubscribe();
    };
  }, [supabase]);

  const authHeaders = useCallback((): Record<string, string> => {
    return accessToken ? { Authorization: `Bearer ${accessToken}` } : {};
  }, [accessToken]);

  const refreshSummary = useCallback(async () => {
    if (!accessToken) return;
    setIsSummaryLoading(true);
    setSummaryError(null);
    try {
      const response = await fetch("/api/admin/content-workflow", {
        headers: authHeaders(),
      });
      const payload = (await response.json()) as ContentSummary & { error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? "教材情報を取得できませんでした。");
      }
      setSummary(payload);
      if (typeof payload.inputJson === "string") {
        setJsonDraft(payload.inputJson);
      }
      if (payload.inputPath) {
        setForm((current) => ({ ...current, inputPath: payload.inputPath ?? current.inputPath }));
      }
    } catch (error) {
      setSummaryError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsSummaryLoading(false);
    }
  }, [accessToken, authHeaders]);

  useEffect(() => {
    if (!accessToken) return;
    const timer = window.setTimeout(() => {
      void refreshSummary();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [accessToken, refreshSummary]);

  async function runWorkflow(action: WorkflowAction) {
    if (!accessToken || runningAction) return;
    setRunningAction(action);
    setLastResult(null);

    try {
      const response = await fetch("/api/admin/content-workflow", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({
          action,
          ...form,
          jsonContent: action === "saveJson" ? jsonDraft : undefined,
        }),
      });
      const payload = (await response.json()) as WorkflowResponse;
      setLastResult(payload);
      if (!response.ok) {
        throw new Error(payload.error ?? "処理に失敗しました。");
      }
      if (action === "saveJson" || action === "selectImages" || action === "upsert") {
        await refreshSummary();
      }
    } catch (error) {
      setLastResult({
        ok: false,
        action,
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setRunningAction(null);
    }
  }

  return (
    <main className={styles.page}>
      <section className={styles.hero}>
        <div>
          <p className={styles.kicker}>tanuki admin</p>
          <h1>教材管理</h1>
          <p className={styles.lead}>
            記事JSONの作成、確認、US/UK音声生成、Supabase投入までをWeb上で進めます。
            画面の上から順番にボタンを押せば完了する構成です。
          </p>
          <div className={styles.localNotice}>
            <strong>ローカル専用</strong>
            <span>
              この画面はPC内で作業する管理画面です。Vercel上では誤実行を防ぐため、明示設定なしでは動きません。
            </span>
          </div>
        </div>
        <div className={styles.operatorCard}>
          <ShieldCheck size={24} aria-hidden="true" />
          <span>ログイン中</span>
          <strong>{email ?? "未ログイン"}</strong>
          <Link href="/" className={styles.operatorLink}>
            Webアプリへ戻る
          </Link>
        </div>
      </section>

      {!accessToken ? (
        <section className={styles.notice}>
          <h2>先にWebアプリでログインしてください</h2>
          <p>
            管理APIはログイン中の管理者トークンで実行します。通常のWebアプリで管理者アカウントにログイン後、この画面を開き直してください。
          </p>
          <div className={styles.adminSetupGuide}>
            <strong>初回の管理者アカウント作成</strong>
            <ol>
              <li>まずWebアプリで、管理者にしたいメールアドレスで新規登録またはログインします。</li>
              <li>ターミナルで下のコマンドを実行して、そのメールアドレスを管理者として登録します。</li>
              <li>もう一度Webアプリでログインし、この管理画面を開き直します。</li>
            </ol>
            <code>npm run db:admin-users -- --add --email your-email@example.com --role owner --dry-run false</code>
            <p>
              現在の有効な管理者は `npm run db:admin-users` で確認できます。
              `owner` は最初の自分用、追加担当者は `admin` で構いません。
            </p>
          </div>
          <Link href="/">ログイン画面へ</Link>
        </section>
      ) : (
        <>
          <section className={styles.guidePanel} aria-label="使い方">
            <div>
              <span>最初に読むところ</span>
              <strong>迷ったら、この順番で進めてください</strong>
            </div>
            <ol>
              {quickGuide.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ol>
          </section>

          <section className={styles.summaryGrid} aria-label="教材状況">
            <Metric label="記事数" value={summary?.total ?? "-"} />
            <Metric label="シャドーイング" value={summary?.shadowing ?? "-"} />
            <Metric label="リスニング" value={summary?.listening ?? "-"} />
            <Metric label="US音声あり" value={summary?.withUsAudio ?? "-"} />
            <Metric label="UK音声あり" value={summary?.withUkAudio ?? "-"} />
            <button className={styles.refreshButton} onClick={refreshSummary} disabled={isSummaryLoading}>
              <RefreshCw size={18} aria-hidden="true" />
              {isSummaryLoading ? "更新中" : "再読込"}
            </button>
          </section>

          {summaryError ? <p className={styles.errorText}>{summaryError}</p> : null}

          <section className={styles.coveragePanel} aria-label="シャドーイング練習ポイントのカバー状況">
            <div className={styles.panelHeader}>
              <span>Shadowing coverage</span>
              <strong>音声変化の偏りチェック</strong>
            </div>
            <p>
              数が少ない項目を次回の記事JSON作成時に優先します。1教材には2〜4個だけ入れ、教材全体で網羅していく方針です。
            </p>
            <div className={styles.coverageGrid}>
              {(summary?.shadowingFocusCoverage ?? []).map((item) => (
                <div className={item.count === 0 ? styles.coverageItemEmpty : styles.coverageItem} key={item.type}>
                  <span>{item.label}</span>
                  <strong>{item.count}</strong>
                </div>
              ))}
            </div>
          </section>

          <section className={styles.linearFlow} aria-label="教材登録フロー">
            <article className={styles.editorStep}>
              <div className={styles.stepNumber}>1</div>
              <div className={styles.editorBody}>
                <div className={styles.stepTitle}>
                  <FileText size={20} aria-hidden="true" />
                  <h2>記事JSONを作る</h2>
                </div>
                <p>
                  ここは2工程です。先にAIへ渡すプロンプトを確認し、AIが作ったJSONを下の入力欄へ貼り付けて保存します。
                </p>
                <div className={styles.subStep}>
                  <div className={styles.subStepHeader}>
                    <span>1-A</span>
                    <strong>AIに記事JSONを作らせる</strong>
                  </div>
                  <p>
                    記事JSONは、教材の設計図です。タイトル、本文、日本語訳、文ごとの区切り、記事ID、
                    リスニング/シャドーイングの種別をまとめます。画像URLは次のステップで自動追記できます。
                  </p>
                  <div className={styles.promptCard}>
                    <div>
                      <span>AIへ渡すプロンプト</span>
                      <strong>templates/listening-articles.prompt.template.md</strong>
                    </div>
                    <ul>
                      {promptChecklist.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className={styles.templateCard}>
                    <div>
                      <span>いま下に入っているJSONテンプレート</span>
                      <strong>サンプル2本入り</strong>
                    </div>
                    <ul>
                      {templateSamples.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                    <p>
                      このテンプレートは「登録できる形の見本」です。このまま使うとサンプル2本のJSONです。
                      新しい教材を作る時は、AIが出したJSONに差し替えます。
                    </p>
                  </div>
                </div>
                <div className={styles.subStep}>
                  <div className={styles.subStepHeader}>
                    <span>1-B</span>
                    <strong>AIが作ったJSONを貼り付けて保存する</strong>
                  </div>
                <div className={styles.inputGrid}>
                  <label>
                    <span className={styles.labelRow}>
                      保存先JSONファイル
                      <span className={styles.labelHint}>基本そのまま</span>
                    </span>
                    <input
                      value={form.inputPath}
                      onChange={(event) => setForm((current) => ({ ...current, inputPath: event.target.value }))}
                      placeholder={DEFAULT_INPUT}
                    />
                    <small>記事JSONを保存する場所です。通常は変更しません。</small>
                  </label>
                  <label>
                    <span className={styles.labelRow}>
                      対象記事ID
                      <span className={styles.labelHint}>最初は空欄</span>
                    </span>
                    <input
                      value={form.only}
                      onChange={(event) => setForm((current) => ({ ...current, only: event.target.value }))}
                      placeholder="例: listening-ui-sample-remote-onboarding"
                    />
                    <small>1本だけ処理したい時に、記事JSON内の `id` を入れます。空欄なら、このJSONに入っている記事を全部処理します。</small>
                  </label>
                </div>
                <label className={styles.jsonEditorLabel}>
                  <span className={styles.labelRow}>
                    記事JSON
                    <span className={styles.labelHint}>AI出力を貼り付け</span>
                  </span>
                  <textarea
                    className={styles.jsonEditor}
                    onChange={(event) => setJsonDraft(event.target.value)}
                    spellCheck={false}
                    value={jsonDraft}
                  />
                  <small>
                    テンプレートは見本です。AIに「このテンプレート形式で記事JSONを作って」と依頼し、出てきたJSONを貼り付ける運用を想定しています。
                  </small>
                </label>
                <div className={styles.inputGrid}>
                  <label>
                    <span className={styles.labelRow}>
                      音声アクセント
                      <span className={styles.labelHint}>通常 us,uk</span>
                    </span>
                    <input
                      value={form.accents}
                      onChange={(event) => setForm((current) => ({ ...current, accents: event.target.value }))}
                      placeholder="us,uk"
                    />
                    <small>通常は us,uk のまま。片方だけ作る場合は us または uk と入力します。</small>
                  </label>
                  <label>
                    <span className={styles.labelRow}>
                      音声URLプレフィックス
                      <span className={styles.labelHint}>基本空欄</span>
                    </span>
                    <input
                      value={form.urlPrefix}
                      onChange={(event) => setForm((current) => ({ ...current, urlPrefix: event.target.value }))}
                      placeholder="https://..."
                    />
                    <small>基本は空欄で大丈夫です。音声ファイルを公開URLで登録したい時だけ指定します。</small>
                  </label>
                </div>
                <div className={styles.checks}>
                  <label>
                    <input
                      type="checkbox"
                      checked={form.updateInput}
                      onChange={(event) =>
                        setForm((current) => ({ ...current, updateInput: event.target.checked }))
                      }
                    />
                    音声情報をこのJSONに自動で追記する
                    <small>
                      ONのままで大丈夫です。音声生成後に、音声ファイルの場所と「各文が何秒から始まるか」をJSONへ自動で入れます。
                      これにより、アプリで文をタップした位置から再生できます。
                    </small>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={form.includeDrafts}
                      onChange={(event) =>
                        setForm((current) => ({ ...current, includeDrafts: event.target.checked }))
                      }
                    />
                    draft/reviewedもDB投入する
                    <small>通常はOFF。公開前の記事をテスト投入したい時だけONにします。</small>
                  </label>
                </div>
                <button
                  className={styles.actionButton}
                  disabled={Boolean(runningAction)}
                  onClick={() => runWorkflow("saveJson")}
                  type="button"
                >
                  {runningAction === "saveJson" ? (
                    <Loader2 size={18} className={styles.spin} aria-hidden="true" />
                  ) : null}
                  {runningAction === "saveJson" ? "保存中" : "記事JSONを保存"}
                </button>
                </div>
              </div>
            </article>

            <section className={styles.steps} aria-label="続きの手順">
              {workflowSteps.map((step) => {
                const Icon = step.icon;
                const running = runningAction === step.action;
                return (
                  <article className={styles.stepCard} key={step.action}>
                    <div className={styles.stepNumber}>{step.number}</div>
                    <div className={styles.stepBody}>
                      <div className={styles.stepTitle}>
                        <Icon size={20} aria-hidden="true" />
                        <h2>{step.title}</h2>
                      </div>
                      <p>{step.text}</p>
                      <span>{step.next}</span>
                    </div>
                    <button
                      className={styles.actionButton}
                      onClick={() => runWorkflow(step.action)}
                      disabled={Boolean(runningAction)}
                    >
                      {running ? <Loader2 size={18} className={styles.spin} aria-hidden="true" /> : null}
                      {running ? "実行中" : step.button}
                    </button>
                  </article>
                );
              })}
            </section>
          </section>

          <section className={styles.resultPanel} aria-label="実行結果">
            <div className={styles.panelHeader}>
              <span>実行ログ</span>
              <strong>{lastResult?.ok ? "完了" : lastResult ? "確認が必要" : "未実行"}</strong>
            </div>
            <p className={styles.logHelp}>
              エラーが出た場合は、このログの赤いメッセージや `missing` と書かれた行を見ます。
              `Quality warnings` は警告です。記事が似すぎていないか、音声変化やカテゴリが偏っていないかを確認してください。
            </p>
            <pre>
              {lastResult
                ? [lastResult.command, lastResult.error, lastResult.stdout, lastResult.stderr]
                    .filter(Boolean)
                    .join("\n\n")
                : "ボタンを押すと、ここに結果が表示されます。"}
            </pre>
          </section>

          <section className={styles.bottomGrid}>
            <div className={styles.recentPanel}>
              <div className={styles.panelHeader}>
                <span>DB登録済み</span>
                <strong>最近の記事</strong>
              </div>
              <div className={styles.articleList}>
                {(summary?.recentArticles ?? []).map((article) => (
                  <div className={styles.articleRow} key={article.id}>
                    <div>
                      <span>{article.contentType === "shadowing" ? "Shadowing" : "Listening"}</span>
                      <strong>{article.title}</strong>
                      <small>{article.id}</small>
                    </div>
                    <div className={styles.articleMeta}>
                      <span>{article.wordCount ?? "-"} words</span>
                      {article.contentType === "shadowing" ? (
                        <span>{article.shadowingFocusCount ?? 0} points</span>
                      ) : null}
                      <span>{article.audioSources.us ? "US" : "USなし"}</span>
                      <span>{article.audioSources.uk ? "UK" : "UKなし"}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className={styles.analyticsPanel}>
              <div className={styles.panelHeader}>
                <span>今後追加</span>
                <strong>ユーザー分析</strong>
              </div>
              <p>
                将来的には、完了率、再生回数、シャドーイング提出数、単語保存数をここに集約できます。
                まずは教材投入の作業を安定させる設計にしています。
              </p>
              <ul>
                <li>どの記事がよく開かれているか</li>
                <li>どこで学習完了されているか</li>
                <li>保存単語や苦手ステータスが多い記事</li>
              </ul>
            </div>
          </section>
        </>
      )}
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className={styles.metric}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
