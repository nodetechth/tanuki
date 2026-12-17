export type AppErrorCode =
  | "E-ACCOUNT-001"
  | "E-API-001"
  | "E-API-002"
  | "E-AUTH-001"
  | "E-AUTH-002"
  | "E-BILL-001"
  | "E-BILL-002"
  | "E-BILL-003"
  | "E-BILL-004"
  | "E-BILL-005"
  | "E-BILL-006"
  | "E-BILL-007"
  | "E-BILL-008"
  | "E-NOTIF-001"
  | "E-PROFILE-001"
  | "E-REC-001"
  | "E-REC-002"
  | "E-REC-003"
  | "E-SUBMIT-001"
  | "E-SUBMIT-002"
  | "E-SUPPORT-001"
  | "E-SUPPORT-002"
  | "E-WORD-001"
  | "E-WORD-002";

const ERROR_CODE_PATTERN = /E-[A-Z]+-\d{3}/;

export function userError(message: string, code: AppErrorCode) {
  if (ERROR_CODE_PATTERN.test(message)) {
    return message;
  }
  return `${message}\nエラーコード: ${code}`;
}

export function errorMessageFromUnknown(error: unknown, fallback: string, code: AppErrorCode) {
  return userError(error instanceof Error ? error.message : fallback, code);
}

export function apiConnectionError(target: string, code: AppErrorCode = "E-API-001") {
  const devHint = __DEV__ ? "ローカル検証中の場合は、Webアプリ/APIが起動しているか確認してください。" : "";
  return userError(`${target}に接続できませんでした。通信環境を確認して、もう一度お試しください。${devHint}`, code);
}

export function normalizeAuthError(message: string) {
  const normalized = message.toLowerCase();
  if (
    normalized.includes("invalid refresh token") ||
    normalized.includes("refresh token not found")
  ) {
    return userError(
      "再設定リンクの有効期限が切れているか、古いリンクを開いています。もう一度、再設定メールを送信してください。",
      "E-AUTH-002",
    );
  }
  if (normalized.includes("pkce code verifier")) {
    return userError(
      "再設定リンクの確認情報が見つかりませんでした。アプリからもう一度、再設定メールを送信してください。",
      "E-AUTH-002",
    );
  }
  if (normalized.includes("invalid login credentials")) {
    return userError("メールアドレスまたはパスワードが正しくありません。", "E-AUTH-001");
  }
  if (normalized.includes("user already registered") || normalized.includes("already registered")) {
    return userError("このメールアドレスは登録済みです。ログインをお試しください。", "E-AUTH-001");
  }
  if (normalized.includes("email not confirmed")) {
    return userError("メール確認が完了していません。届いたメールを確認してください。", "E-AUTH-001");
  }
  if (normalized.includes("password should be at least") || normalized.includes("weak password")) {
    return userError("パスワードは6文字以上で設定してください。", "E-AUTH-001");
  }
  if (normalized.includes("rate limit") || normalized.includes("security purposes")) {
    return userError("短時間に複数回送信されています。少し待ってから再送信してください。", "E-AUTH-001");
  }
  if (normalized.includes("network") || normalized.includes("fetch")) {
    return apiConnectionError("認証サーバー", "E-AUTH-002");
  }
  return userError("認証処理に失敗しました。時間をおいてもう一度お試しください。", "E-AUTH-002");
}

export function normalizeSubmissionError(message: string | undefined, fallback: string) {
  if (!message) {
    return userError(fallback, "E-SUBMIT-001");
  }
  const normalized = message.toLowerCase();
  if (message === "Practice source not found" || message === "Unknown practice source") {
    return userError(
      "この記事の添削用データが見つかりませんでした。Web/APIを再起動して記事データを読み込み直してください。",
      "E-SUBMIT-002",
    );
  }
  if (message === "Authentication required" || message === "ログインしてください。") {
    return userError("添削を利用するにはログインしてください。", "E-AUTH-001");
  }
  if (message.includes("録音が短すぎます")) {
    return userError(message, "E-REC-002");
  }
  if (normalized.includes("invalid wav header") || normalized.includes("riff was not found")) {
    return userError(
      "録音形式が添削に対応していません。アプリを更新してから、もう一度録音してください。",
      "E-REC-003",
    );
  }
  if (normalized.includes("failed to fetch") || normalized.includes("network")) {
    return apiConnectionError("添削サーバー", "E-API-001");
  }
  return userError(fallback, "E-SUBMIT-001");
}

export function normalizeApiPayloadError(message: string | undefined, fallback: string, code: AppErrorCode) {
  if (!message) {
    return userError(fallback, code);
  }
  const normalized = message.toLowerCase();
  if (normalized.includes("ログイン") || normalized.includes("authentication")) {
    return userError("ログインが必要です。もう一度ログインしてからお試しください。", "E-AUTH-001");
  }
  if (normalized.includes("not found")) {
    return userError("必要なデータが見つかりませんでした。画面を再読み込みしてから、もう一度お試しください。", code);
  }
  if (/^[\x00-\x7F]+$/.test(message)) {
    return userError(fallback, code);
  }
  return userError(message, code);
}
