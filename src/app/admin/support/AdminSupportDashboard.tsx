"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getSupabaseBrowser } from "@/lib/supabase/browser";
import styles from "./AdminSupportDashboard.module.css";

type SupportStatus = "open" | "in_progress" | "resolved" | "closed";

type SupportRequest = {
  admin_notes: string;
  app_platform: string;
  app_version: string | null;
  attachments: {
    file_name: string;
    id: string;
    signedUrl: string | null;
  }[];
  category: string;
  created_at: string;
  device_info: string | null;
  email: string | null;
  error_code: string | null;
  id: string;
  message: string;
  status: SupportStatus;
  updated_at: string;
  user_id: string | null;
};

type SupportResponse = {
  error?: string;
  requests?: SupportRequest[];
};

const statusFilters: { label: string; value: SupportStatus | "all" }[] = [
  { label: "すべて", value: "all" },
  { label: "未対応", value: "open" },
  { label: "対応中", value: "in_progress" },
  { label: "対応済み", value: "resolved" },
  { label: "クローズ", value: "closed" },
];

const statusLabels: Record<SupportStatus, string> = {
  closed: "クローズ",
  in_progress: "対応中",
  open: "未対応",
  resolved: "対応済み",
};

const categoryLabels: Record<string, string> = {
  assessment: "添削",
  billing: "課金",
  bug: "不具合",
  login: "ログイン",
  other: "その他",
  word: "単語",
};

export function AdminSupportDashboard() {
  const supabase = useMemo(() => getSupabaseBrowser(), []);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [requests, setRequests] = useState<SupportRequest[]>([]);
  const [statusFilter, setStatusFilter] = useState<SupportStatus | "all">("open");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, { adminNotes: string; status: SupportStatus }>>({});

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

  const authHeaders = useCallback((): Record<string, string> => (
    accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
  ), [accessToken]);

  const loadRequests = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/support-requests?status=${statusFilter}`, {
        headers: authHeaders(),
      });
      const payload = (await response.json().catch(() => ({}))) as SupportResponse;
      if (!response.ok) {
        throw new Error(payload.error ?? "問い合わせを取得できませんでした。");
      }
      const nextRequests = payload.requests ?? [];
      setRequests(nextRequests);
      setDrafts(Object.fromEntries(nextRequests.map((request) => [
        request.id,
        {
          adminNotes: request.admin_notes,
          status: request.status,
        },
      ])));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "問い合わせを取得できませんでした。");
    } finally {
      setLoading(false);
    }
  }, [accessToken, authHeaders, statusFilter]);

  useEffect(() => {
    if (!accessToken) return;
    const timer = window.setTimeout(() => {
      void loadRequests();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [accessToken, loadRequests]);

  const updateDraft = (id: string, input: Partial<{ adminNotes: string; status: SupportStatus }>) => {
    setDrafts((current) => ({
      ...current,
      [id]: {
        adminNotes: current[id]?.adminNotes ?? "",
        status: current[id]?.status ?? "open",
        ...input,
      },
    }));
  };

  const saveRequest = async (id: string) => {
    if (!accessToken || !drafts[id]) return;
    setSavingId(id);
    setError(null);
    try {
      const response = await fetch("/api/admin/support-requests", {
        body: JSON.stringify({
          adminNotes: drafts[id].adminNotes,
          id,
          status: drafts[id].status,
        }),
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        method: "PATCH",
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? "問い合わせを更新できませんでした。");
      }
      await loadRequests();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "問い合わせを更新できませんでした。");
    } finally {
      setSavingId(null);
    }
  };

  return (
    <main className={styles.page}>
      <section className={styles.hero}>
        <div>
          <p className={styles.kicker}>tanuki admin</p>
          <h1 className={styles.title}>問い合わせ管理</h1>
          <p className={styles.lead}>
            アプリ内フォームから届いた問い合わせを確認し、未対応・対応中・対応済みに切り替えます。
          </p>
          {email ? <p className={styles.lead}>ログイン中: {email}</p> : null}
        </div>
        <nav className={styles.nav}>
          <Link className={styles.navLink} href="/admin/content">教材管理</Link>
          <button className={styles.button} disabled={!accessToken || loading} onClick={() => void loadRequests()}>
            {loading ? "読み込み中" : "再読み込み"}
          </button>
        </nav>
      </section>

      {!accessToken ? (
        <section className={styles.empty}>
          管理者アカウントでログインすると、問い合わせ一覧を確認できます。
        </section>
      ) : (
        <>
          <section className={styles.toolbar}>
            <div className={styles.filters}>
              {statusFilters.map((filter) => (
                <button
                  className={`${styles.filterButton} ${statusFilter === filter.value ? styles.filterButtonActive : ""}`}
                  key={filter.value}
                  onClick={() => setStatusFilter(filter.value)}
                >
                  {filter.label}
                </button>
              ))}
            </div>
            <span>{requests.length}件</span>
          </section>

          {error ? <section className={styles.error}>{error}</section> : null}
          {!loading && !requests.length ? (
            <section className={styles.empty}>該当する問い合わせはありません。</section>
          ) : null}

          <section className={styles.list}>
            {requests.map((request) => (
              <article className={styles.requestCard} key={request.id}>
                <div className={styles.requestHeader}>
                  <div>
                    <span className={styles.badge}>{statusLabels[request.status]}</span>
                    <span className={styles.badge}>{categoryLabels[request.category] ?? request.category}</span>
                    {request.error_code ? <span className={styles.badge}>{request.error_code}</span> : null}
                    <div className={styles.meta}>
                      <span>{formatDate(request.created_at)}</span>
                      <span>{request.email ?? "メールなし"}</span>
                      <span>{request.device_info ?? "端末情報なし"}</span>
                    </div>
                  </div>
                  <select
                    className={styles.statusSelect}
                    onChange={(event) => updateDraft(request.id, { status: event.target.value as SupportStatus })}
                    value={drafts[request.id]?.status ?? request.status}
                  >
                    {Object.entries(statusLabels).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </div>

                <p className={styles.message}>{request.message}</p>

                {request.attachments.length ? (
                  <div className={styles.attachments}>
                    {request.attachments.map((attachment) => (
                      <a
                        className={styles.attachmentLink}
                        href={attachment.signedUrl ?? "#"}
                        key={attachment.id}
                        rel="noreferrer"
                        target="_blank"
                      >
                        {attachment.signedUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img alt={attachment.file_name} className={styles.attachmentImage} src={attachment.signedUrl} />
                        ) : null}
                        <span className={styles.attachmentName}>{attachment.file_name}</span>
                      </a>
                    ))}
                  </div>
                ) : null}

                <textarea
                  className={styles.textarea}
                  onChange={(event) => updateDraft(request.id, { adminNotes: event.target.value })}
                  placeholder="管理者メモ"
                  value={drafts[request.id]?.adminNotes ?? ""}
                />

                <div className={styles.actions}>
                  <button
                    className={styles.secondaryButton}
                    disabled={savingId === request.id}
                    onClick={() => void saveRequest(request.id)}
                  >
                    {savingId === request.id ? "保存中" : "ステータスを保存"}
                  </button>
                </div>
              </article>
            ))}
          </section>
        </>
      )}
    </main>
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ja-JP", {
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "2-digit",
  }).format(new Date(value));
}
