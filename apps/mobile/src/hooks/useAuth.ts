import type { Session, User } from "@supabase/supabase-js";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Linking from "expo-linking";
import { useCallback, useEffect, useMemo, useState } from "react";

import { deleteMyAccount } from "../api/account";
import { appConfig } from "../config";
import { normalizeAuthError, userError } from "../lib/errorMessages";
import { hasSupabaseConfig, supabase } from "../lib/supabase";

const passwordRecoveryPendingKey = "tanuki:auth:password-recovery-pending";
const lastHandledAuthUrlKey = "tanuki:auth:last-handled-url";

function authRedirectUrl(flow: "signup" | "recovery") {
  return `${appConfig.appUrl}/auth/callback?target=mobile&flow=${flow}`;
}

export type AuthState = {
  clearFeedback: () => void;
  configured: boolean;
  deleteAccount: () => Promise<boolean>;
  error: string | null;
  loading: boolean;
  message: string | null;
  passwordRecovery: boolean;
  resetPasswordForEmail: (email: string) => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signUpWithPassword: (email: string, password: string) => Promise<void>;
  session: Session | null;
  signOut: () => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  user: User | null;
};

function getAuthErrorMessage(message: string) {
  return normalizeAuthError(message);
}

function isRetryableAuthError(error: { message?: string; name?: string; status?: number } | null) {
  if (!error) {
    return false;
  }
  const message = (error.message ?? "").toLowerCase();
  return (
    error.name === "AuthRetryableFetchError" ||
    message.includes("network") ||
    message.includes("fetch") ||
    message.includes("connection")
  );
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// メールやSafariから戻った直後は、iOSが古い通信をつかんで最初のリクエストが失敗することがある。
// 通信エラーのときだけ、少し待って最大3回まで試す。
async function withAuthRetry<T extends { error: { message?: string; name?: string; status?: number } | null }>(
  run: () => Promise<T>,
): Promise<T> {
  let result = await run();
  for (let attempt = 1; attempt < 3 && isRetryableAuthError(result.error); attempt += 1) {
    await sleep(800 * attempt);
    result = await run();
  }
  return result;
}

function getAuthUrlParam(url: URL, key: string) {
  const searchValue = url.searchParams.get(key);
  if (searchValue) {
    return searchValue;
  }

  const hash = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash;
  if (!hash) {
    return null;
  }

  return new URLSearchParams(hash).get(key);
}

export function useAuth(): AuthState {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(hasSupabaseConfig);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [passwordRecovery, setPasswordRecovery] = useState(false);

  const clearFeedback = useCallback(() => {
    setError(null);
    setMessage(null);
  }, []);

  const handleAuthUrl = useCallback(async (url: string | null) => {
    if (!url || !supabase) {
      return;
    }

    const lastHandledUrl = await AsyncStorage.getItem(lastHandledAuthUrlKey);
    if (lastHandledUrl === url) {
      return;
    }
    await AsyncStorage.setItem(lastHandledAuthUrlKey, url);

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      setError(userError("認証リンクを読み取れませんでした。もう一度、再設定メールを送信してください。", "E-AUTH-002"));
      return;
    }

    const authError = getAuthUrlParam(parsedUrl, "error_description") ?? getAuthUrlParam(parsedUrl, "error");
    if (authError) {
      setMessage(null);
      setError(getAuthErrorMessage(authError));
      return;
    }

    const code = getAuthUrlParam(parsedUrl, "code");
    const recoveryType =
      getAuthUrlParam(parsedUrl, "type") === "recovery" ||
      getAuthUrlParam(parsedUrl, "flow") === "recovery";
    const accessToken = getAuthUrlParam(parsedUrl, "access_token");
    const refreshToken = getAuthUrlParam(parsedUrl, "refresh_token");
    const pendingRecovery = await AsyncStorage.getItem(passwordRecoveryPendingKey);
    const isRecoveryUrl = recoveryType || pendingRecovery === "true";

    const client = supabase;
    if (code) {
      const { error: exchangeError } = await withAuthRetry(() => client.auth.exchangeCodeForSession(code));
      if (exchangeError) {
        // 通信エラーなら同じリンクをもう一度開けば再試行できるよう、処理済みの記録を消す
        if (isRetryableAuthError(exchangeError)) {
          await AsyncStorage.removeItem(lastHandledAuthUrlKey);
        } else {
          await AsyncStorage.removeItem(passwordRecoveryPendingKey);
        }
        setMessage(null);
        setError(getAuthErrorMessage(exchangeError.message));
        return;
      }
    } else if (accessToken && refreshToken) {
      const { error: setSessionError } = await withAuthRetry(() =>
        client.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        }),
      );
      if (setSessionError) {
        await AsyncStorage.removeItem(passwordRecoveryPendingKey);
        setMessage(null);
        setError(getAuthErrorMessage(setSessionError.message));
        return;
      }
    } else {
      return;
    }

    setError(null);
    if (isRecoveryUrl) {
      setPasswordRecovery(true);
      setMessage("新しいパスワードを設定してください。");
      return;
    }

    setMessage("ログインしました。");
  }, []);

  useEffect(() => {
    if (!supabase) {
      return undefined;
    }

    let isMounted = true;

    supabase.auth.getSession().then(async ({ data, error: sessionError }) => {
      if (!isMounted) {
        return;
      }
      if (sessionError) {
        const pendingRecovery = await AsyncStorage.getItem(passwordRecoveryPendingKey);
        if (pendingRecovery !== "true") {
          setError(getAuthErrorMessage(sessionError.message));
        }
        setSession(null);
        setLoading(false);
        return;
      }
      setSession(data.session ?? null);
      setLoading(false);
    });

    Linking.getInitialURL().then(handleAuthUrl);
    const linkingSubscription = Linking.addEventListener("url", ({ url }) => {
      void handleAuthUrl(url);
    });

    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === "PASSWORD_RECOVERY") {
        setPasswordRecovery(true);
        setMessage("新しいパスワードを設定してください。");
      }
    });

    return () => {
      isMounted = false;
      linkingSubscription.remove();
      data.subscription.unsubscribe();
    };
  }, [handleAuthUrl]);

  const validateEmailAndPassword = useCallback((email: string, password: string) => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError(userError("メールアドレスを入力してください。", "E-AUTH-001"));
      return null;
    }
    if (password.length < 6) {
      setError(userError("パスワードは6文字以上で入力してください。", "E-AUTH-001"));
      return null;
    }
    return trimmedEmail;
  }, []);

  const validateEmail = useCallback((email: string) => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError(userError("メールアドレスを入力してください。", "E-AUTH-001"));
      return null;
    }
    return trimmedEmail;
  }, []);

  const signUpWithPassword = useCallback(async (email: string, password: string) => {
    if (!supabase) {
      setError(userError("認証設定が見つかりません。開発環境の設定を確認してください。", "E-AUTH-002"));
      return;
    }

    const trimmedEmail = validateEmailAndPassword(email, password);
    if (!trimmedEmail) {
      return;
    }

    setError(null);
    setMessage(null);
    setPasswordRecovery(false);
    await AsyncStorage.removeItem(passwordRecoveryPendingKey);
    setLoading(true);

    const { data, error: signUpError } = await supabase.auth.signUp({
      email: trimmedEmail,
      password,
      options: {
        emailRedirectTo: authRedirectUrl("signup"),
      },
    });

    setLoading(false);

    if (signUpError) {
      setError(getAuthErrorMessage(signUpError.message));
      return;
    }

    if (data.session) {
      setMessage("登録しました。続けて学習設定を選んでください。");
      return;
    }

    setMessage("登録確認メールを送りました。メール内のリンクを開いてからログインしてください。");
  }, [validateEmailAndPassword]);

  const signInWithPassword = useCallback(async (email: string, password: string) => {
    if (!supabase) {
      setError(userError("認証設定が見つかりません。開発環境の設定を確認してください。", "E-AUTH-002"));
      return;
    }

    const trimmedEmail = validateEmailAndPassword(email, password);
    if (!trimmedEmail) {
      return;
    }

    setError(null);
    setMessage(null);
    setPasswordRecovery(false);
    await AsyncStorage.removeItem(passwordRecoveryPendingKey);
    setLoading(true);

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: trimmedEmail,
      password,
    });

    setLoading(false);

    if (signInError) {
      setError(getAuthErrorMessage(signInError.message));
      return;
    }

    setMessage("ログインしました。");
  }, [validateEmailAndPassword]);

  const resetPasswordForEmail = useCallback(async (email: string) => {
    if (!supabase) {
      setError(userError("認証設定が見つかりません。開発環境の設定を確認してください。", "E-AUTH-002"));
      return;
    }

    const trimmedEmail = validateEmail(email);
    if (!trimmedEmail) {
      return;
    }

    setError(null);
    setMessage(null);
    await AsyncStorage.setItem(passwordRecoveryPendingKey, "true");
    setLoading(true);

    const { error: resetError } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
      redirectTo: authRedirectUrl("recovery"),
    });

    setLoading(false);

    if (resetError) {
      await AsyncStorage.removeItem(passwordRecoveryPendingKey);
      setError(getAuthErrorMessage(resetError.message));
      return;
    }

    setMessage("パスワード再設定メールを送りました。メール内のリンクを開いてください。");
  }, [validateEmail]);

  const updatePassword = useCallback(async (password: string) => {
    if (!supabase) {
      setError(userError("認証設定が見つかりません。開発環境の設定を確認してください。", "E-AUTH-002"));
      return;
    }
    if (password.length < 6) {
      setError(userError("パスワードは6文字以上で入力してください。", "E-AUTH-001"));
      return;
    }

    setError(null);
    setMessage(null);
    setLoading(true);

    const { error: updateError } = await supabase.auth.updateUser({ password });

    setLoading(false);

    if (updateError) {
      setError(getAuthErrorMessage(updateError.message));
      return;
    }

    setPasswordRecovery(false);
    await AsyncStorage.removeItem(passwordRecoveryPendingKey);
    setMessage("パスワードを更新しました。");
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) {
      return;
    }
    setError(null);
    setMessage(null);
    setPasswordRecovery(false);
    await AsyncStorage.removeItem(passwordRecoveryPendingKey);
    await supabase.auth.signOut();
  }, []);

  const deleteAccount = useCallback(async () => {
    const accessToken = session?.access_token;
    if (!supabase || !accessToken) {
      setError(userError("ログイン状態を確認できませんでした。もう一度ログインしてください。", "E-AUTH-001"));
      return false;
    }
    setError(null);
    setMessage(null);
    try {
      await deleteMyAccount(accessToken);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : userError("アカウントを削除できませんでした。", "E-ACCOUNT-001"));
      return false;
    }
    setPasswordRecovery(false);
    await AsyncStorage.removeItem(passwordRecoveryPendingKey);
    // サーバー側でユーザーは削除済みのため、端末内のセッションだけ破棄する
    await supabase.auth.signOut({ scope: "local" });
    setMessage("アカウントを削除しました。ご利用ありがとうございました。");
    return true;
  }, [session?.access_token]);

  const user = useMemo(() => session?.user ?? null, [session]);

  return {
    clearFeedback,
    configured: hasSupabaseConfig,
    deleteAccount,
    error,
    loading,
    message,
    passwordRecovery,
    resetPasswordForEmail,
    signInWithPassword,
    signUpWithPassword,
    session,
    signOut,
    updatePassword,
    user,
  };
}
