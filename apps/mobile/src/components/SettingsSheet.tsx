import * as Linking from "expo-linking";
import { useCallback, useEffect, useState } from "react";
import { Alert, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { syncApplePurchase, syncGooglePurchase } from "../api/billing";
import { createSupportRequest, type SupportRequestCategory } from "../api/supportRequests";
import { appConfig } from "../config";
import { features } from "../features";
import type { AuthState } from "../hooks/useAuth";
import type { useOnboarding } from "../hooks/useOnboarding";
import {
  activeSubscriptionToAppleSyncInput,
  canUseAppleIap,
  fetchAppleSubscriptionProduct,
  loadAppleIap,
  purchaseToAppleSyncInput,
  requestAppleSubscription,
} from "../lib/appleIap";
import {
  canUseGooglePlayBilling,
  fetchGoogleSubscriptionProduct,
  firstGoogleSubscriptionOffer,
  loadGooglePlayBilling,
  purchaseToGoogleSyncInput,
  requestGoogleSubscription,
  syncGoogleActiveSubscription,
} from "../lib/googlePlayBilling";
import { apiConnectionError, normalizeApiPayloadError, userError } from "../lib/errorMessages";
import { colors } from "../theme";

type SettingsSheetProps = {
  auth: AuthState;
  onboarding: ReturnType<typeof useOnboarding>;
  onClose: () => void;
  visible: boolean;
};

type BillingState = {
  appleProductId: string | null;
  currentPeriodEndsAt: string | null;
  dailySubmissionLimit: number;
  dailySubmissionsRemaining: number;
  freeSubmissionsRemaining: number;
  isSubscriber: boolean;
  subscriptionProvider: string;
  googleProductId: string | null;
  stripeCustomerId: string | null;
  subscriptionStatus: string;
  trialEndsAt: string | null;
};

type SupportScreenshot = {
  fileName: string;
  mimeType: string;
  uri: string;
};

export function SettingsSheet({ auth, onboarding, onClose, visible }: SettingsSheetProps) {
  const accessToken = auth.session?.access_token ?? null;
  const [subscriptionError, setSubscriptionError] = useState<string | null>(null);
  const [subscriptionMessage, setSubscriptionMessage] = useState<string | null>(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(false);
  const [supportFormVisible, setSupportFormVisible] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [billing, setBilling] = useState<BillingState | null>(null);
  const [selectedStudyTime, setSelectedStudyTime] = useState(onboarding.profile?.preferredStudyTime ?? "21:00");
  const [studyReminderEnabled, setStudyReminderEnabled] = useState(
    onboarding.profile?.studyReminderEnabled ?? false,
  );
  const preferencesChanged =
    selectedStudyTime !== (onboarding.profile?.preferredStudyTime ?? "21:00") ||
    studyReminderEnabled !== (onboarding.profile?.studyReminderEnabled ?? false);

  const resetDraft = useCallback(() => {
    setSelectedStudyTime(onboarding.profile?.preferredStudyTime ?? "21:00");
    setStudyReminderEnabled(onboarding.profile?.studyReminderEnabled ?? false);
    setSubscriptionError(null);
    setSubscriptionMessage(null);
  }, [
    onboarding.profile?.preferredStudyTime,
    onboarding.profile?.studyReminderEnabled,
  ]);

  const loadBilling = useCallback(async () => {
    if (!features.subscriptions || !accessToken) {
      setBilling(null);
      return;
    }

    try {
      const response = await fetch(`${appConfig.appUrl}/api/billing/status`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
      const data = (await response.json().catch(() => ({}))) as {
        billing?: BillingState;
        error?: string;
      };

      if (!response.ok || !data.billing) {
        setSubscriptionError(normalizeApiPayloadError(data.error, "サブスクリプション状態を取得できませんでした。", "E-BILL-001"));
        return;
      }

      setBilling(data.billing);
    } catch {
      setSubscriptionError(apiConnectionError("サブスクリプション状態サーバー", "E-BILL-001"));
    }
  }, [accessToken]);

  const syncCheckout = useCallback(async (sessionId: string) => {
    if (!accessToken) {
      setSubscriptionError(userError("ログイン状態を確認できませんでした。もう一度ログインしてください。", "E-AUTH-001"));
      return;
    }

    setSubscriptionLoading(true);
    setSubscriptionError(null);
    setSubscriptionMessage(null);
    try {
      const response = await fetch(`${appConfig.appUrl}/api/billing/sync-checkout`, {
        body: JSON.stringify({ sessionId }),
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        method: "POST",
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };

      if (!response.ok) {
        setSubscriptionError(normalizeApiPayloadError(data.error, "Checkout結果を同期できませんでした。", "E-BILL-002"));
        return;
      }

      setSubscriptionMessage("サブスクリプションを反映しました。");
      await loadBilling();
    } catch {
      setSubscriptionError(apiConnectionError("Checkout同期サーバー", "E-BILL-002"));
    } finally {
      setSubscriptionLoading(false);
    }
  }, [accessToken, loadBilling]);

  useEffect(() => {
    if (!visible) {
      return undefined;
    }

    const subscription = Linking.addEventListener("url", ({ url }) => {
      void handleBillingRedirect(url, syncCheckout, setSubscriptionMessage);
    });

    return () => subscription.remove();
  }, [syncCheckout, visible]);

  const startCheckout = async () => {
    setSubscriptionError(null);
    setSubscriptionMessage(null);

    if (!accessToken) {
      setSubscriptionError(userError("ログインすると3日間無料体験を開始できます。", "E-AUTH-001"));
      return;
    }

    setSubscriptionLoading(true);
    try {
      const response = await fetch(`${appConfig.appUrl}/api/checkout`, {
        body: JSON.stringify({
          cancelUrl: "tanuki://billing/checkout-cancelled",
          returnUrl: "tanuki://billing/checkout-success?session_id={CHECKOUT_SESSION_ID}",
        }),
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        method: "POST",
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; url?: string };

      if (!response.ok || !data.url) {
        setSubscriptionError(normalizeApiPayloadError(data.error, "Checkoutを開始できませんでした。", "E-BILL-002"));
        return;
      }

      await Linking.openURL(data.url);
    } catch {
      setSubscriptionError(apiConnectionError("Checkoutサーバー", "E-BILL-002"));
    } finally {
      setSubscriptionLoading(false);
    }
  };

  const openSubscription = async () => {
    setSubscriptionError(null);

    if (!auth.session?.access_token) {
      setSubscriptionError(userError("ログインするとサブスクリプションを管理できます。", "E-AUTH-001"));
      return;
    }

    try {
      const response = await fetch(`${appConfig.appUrl}/api/billing/portal`, {
        headers: {
          Authorization: `Bearer ${auth.session.access_token}`,
        },
        method: "POST",
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; url?: string };

      if (!response.ok || !data.url) {
        setSubscriptionError(normalizeApiPayloadError(data.error, "サブスクリプション管理画面を開けませんでした。", "E-BILL-002"));
        return;
      }

      await Linking.openURL(data.url);
    } catch {
      setSubscriptionError(apiConnectionError("サブスクリプション管理サーバー", "E-BILL-002"));
    }
  };

  const startAppleSubscription = async () => {
    setSubscriptionError(null);
    setSubscriptionMessage(null);

    if (!accessToken || !auth.user?.id) {
      setSubscriptionError(userError("ログインすると3日間無料体験を開始できます。", "E-AUTH-001"));
      return;
    }

    setSubscriptionLoading(true);
    try {
      const iap = await loadAppleIap();
      await iap.initConnection();
      const product = await fetchAppleSubscriptionProduct(iap);
      if (!product) {
        setSubscriptionError(userError(
          "App Store Connectの商品が見つかりませんでした。商品IDとSandbox設定を確認してください。",
          "E-BILL-003",
        ));
        return;
      }
      const purchase = await requestAppleSubscription({
        appAccountToken: auth.user.id,
        iap,
      });
      await syncApplePurchase({
        accessToken,
        purchase: purchaseToAppleSyncInput(purchase, "purchase"),
      });
      await iap.finishTransaction({ isConsumable: false, purchase });
      setSubscriptionMessage("Appleサブスクリプションを反映しました。");
      await loadBilling();
    } catch (error) {
      setSubscriptionError(error instanceof Error ? error.message : userError("Apple決済を開始できませんでした。", "E-BILL-003"));
    } finally {
      setSubscriptionLoading(false);
    }
  };

  const restoreAppleSubscription = async () => {
    setSubscriptionError(null);
    setSubscriptionMessage(null);

    if (!accessToken) {
      setSubscriptionError(userError("ログインすると購入を復元できます。", "E-AUTH-001"));
      return;
    }

    setSubscriptionLoading(true);
    try {
      const iap = await loadAppleIap();
      await iap.initConnection();
      await iap.restorePurchases();
      const activeSubscriptions = await iap.getActiveSubscriptions([
        appConfig.iosSubscriptionProductId,
      ]);
      const subscription = activeSubscriptions.find(
        (item) => item.productId === appConfig.iosSubscriptionProductId && item.isActive,
      );
      if (!subscription) {
        setSubscriptionMessage("復元できる有効なAppleサブスクリプションは見つかりませんでした。");
        return;
      }
      await syncApplePurchase({
        accessToken,
        purchase: activeSubscriptionToAppleSyncInput(subscription),
      });
      setSubscriptionMessage("Appleサブスクリプションを復元しました。");
      await loadBilling();
    } catch (error) {
      setSubscriptionError(error instanceof Error ? error.message : userError("購入を復元できませんでした。", "E-BILL-004"));
    } finally {
      setSubscriptionLoading(false);
    }
  };

  const openAppleSubscriptionManagement = async () => {
    setSubscriptionError(null);
    try {
      const iap = await loadAppleIap();
      await iap.deepLinkToSubscriptions({});
    } catch (error) {
      setSubscriptionError(error instanceof Error ? error.message : userError("Appleのサブスクリプション管理を開けませんでした。", "E-BILL-005"));
    }
  };

  const startGoogleSubscription = async () => {
    setSubscriptionError(null);
    setSubscriptionMessage(null);

    if (!accessToken) {
      setSubscriptionError(userError("ログインすると3日間無料体験を開始できます。", "E-AUTH-001"));
      return;
    }

    setSubscriptionLoading(true);
    try {
      const iap = await loadGooglePlayBilling();
      await iap.initConnection();
      const product = await fetchGoogleSubscriptionProduct(iap);
      if (!product) {
        setSubscriptionError(userError(
          "Google Play Consoleの商品が見つかりませんでした。商品IDとテスター設定を確認してください。",
          "E-BILL-006",
        ));
        return;
      }
      const offer = firstGoogleSubscriptionOffer(product);
      if (!offer) {
        setSubscriptionError(userError(
          "Google Play Consoleの商品に購入可能なオファーがありません。Base plan / Offer設定を確認してください。",
          "E-BILL-006",
        ));
        return;
      }
      const purchase = await requestGoogleSubscription({ iap, offer });
      await syncGooglePurchase({
        accessToken,
        purchase: purchaseToGoogleSyncInput(purchase, "purchase"),
      });
      await iap.finishTransaction({ isConsumable: false, purchase });
      setSubscriptionMessage("Google Playサブスクリプションを反映しました。");
      await loadBilling();
    } catch (error) {
      setSubscriptionError(error instanceof Error ? error.message : userError("Google Play決済を開始できませんでした。", "E-BILL-006"));
    } finally {
      setSubscriptionLoading(false);
    }
  };

  const restoreGoogleSubscription = async () => {
    setSubscriptionError(null);
    setSubscriptionMessage(null);

    if (!accessToken) {
      setSubscriptionError(userError("ログインすると購入を復元できます。", "E-AUTH-001"));
      return;
    }

    setSubscriptionLoading(true);
    try {
      const iap = await loadGooglePlayBilling();
      await iap.initConnection();
      await iap.restorePurchases();
      const restored = await syncGoogleActiveSubscription({ accessToken, iap });
      setSubscriptionMessage(
        restored
          ? "Google Playサブスクリプションを復元しました。"
          : "復元できる有効なGoogle Playサブスクリプションは見つかりませんでした。",
      );
      if (restored) {
        await loadBilling();
      }
    } catch (error) {
      setSubscriptionError(error instanceof Error ? error.message : userError("購入を復元できませんでした。", "E-BILL-007"));
    } finally {
      setSubscriptionLoading(false);
    }
  };

  const openGoogleSubscriptionManagement = async () => {
    setSubscriptionError(null);
    try {
      const iap = await loadGooglePlayBilling();
      await iap.deepLinkToSubscriptions({
        packageNameAndroid: "jp.nodetech.tanuki",
        skuAndroid: appConfig.androidSubscriptionProductId,
      });
    } catch (error) {
      setSubscriptionError(error instanceof Error ? error.message : userError("Google Playのサブスクリプション管理を開けませんでした。", "E-BILL-008"));
    }
  };

  const startNativeSubscription = canUseGooglePlayBilling()
    ? startGoogleSubscription
    : canUseAppleIap()
      ? startAppleSubscription
      : startCheckout;

  const openLegalPage = async (path: "/privacy" | "/terms") => {
    await Linking.openURL(`${appConfig.appUrl}${path}`);
  };

  const savePreferences = async () => {
    await onboarding.updatePreferences({
      englishLevel: onboarding.profile?.englishLevel ?? "intermediate",
      learningPurpose: onboarding.profile?.learningPurpose ?? "business",
      preferredStudyTime: selectedStudyTime,
      studyReminderEnabled,
    });
  };

  const deleteAccount = async () => {
    setDeletingAccount(true);
    const deleted = await auth.deleteAccount();
    setDeletingAccount(false);
    if (deleted) {
      onClose();
    }
  };

  const confirmDeleteAccount = () => {
    Alert.alert(
      "アカウントを削除しますか？",
      "保存した単語・フォルダ、学習の記録、設定がすべて削除され、元に戻せません。",
      [
        { style: "cancel", text: "キャンセル" },
        {
          onPress: () => {
            void deleteAccount();
          },
          style: "destructive",
          text: "削除する",
        },
      ],
    );
  };

  return (
    <>
      <Modal
        animationType="slide"
        onRequestClose={onClose}
        onShow={() => {
          resetDraft();
          void loadBilling();
        }}
        transparent
        visible={visible}
      >
        <View style={styles.backdrop}>
          <Pressable accessibilityLabel="設定を閉じる" accessibilityRole="button" onPress={onClose} style={styles.backdropDismiss} />
          <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>設定</Text>
            </View>
            <Pressable accessibilityLabel="設定を閉じる" accessibilityRole="button" onPress={onClose} style={styles.closeButton}>
              <Text style={styles.closeText}>×</Text>
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.sheetContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            style={styles.sheetScroll}
          >
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>学習設定</Text>
            <Text style={styles.optionGroupLabel}>学習リマインダー</Text>
            <View style={styles.optionList}>
              {studyTimeOptions.map((timeOption) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: selectedStudyTime === timeOption.value }}
                  key={timeOption.value}
                  onPress={() => setSelectedStudyTime(timeOption.value)}
                  style={[
                    styles.optionButton,
                    selectedStudyTime === timeOption.value ? styles.optionButtonActive : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.optionText,
                      selectedStudyTime === timeOption.value ? styles.optionTextActive : null,
                    ]}
                  >
                    {timeOption.label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: studyReminderEnabled }}
              onPress={() => setStudyReminderEnabled((enabled) => !enabled)}
              style={styles.reminderToggle}
            >
              <View style={[styles.toggleTrack, studyReminderEnabled ? styles.toggleTrackActive : null]}>
                <View style={[styles.toggleThumb, studyReminderEnabled ? styles.toggleThumbActive : null]} />
              </View>
              <Text style={styles.reminderToggleText}>{studyReminderEnabled ? "通知ON" : "通知OFF"}</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              disabled={!preferencesChanged || onboarding.loading}
              onPress={savePreferences}
              style={[
                styles.primaryButton,
                styles.preferenceSaveButton,
                !preferencesChanged || onboarding.loading ? styles.disabledButton : null,
              ]}
            >
              <Text style={styles.primaryButtonText}>
                {onboarding.loading ? "保存中..." : "学習設定を保存"}
              </Text>
            </Pressable>
            {onboarding.error ? <Text style={styles.error}>{onboarding.error}</Text> : null}
          </View>

          {features.subscriptions ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>サブスクリプション</Text>
            <Text style={styles.note}>{billingStatusText(billing)}</Text>
            <View style={styles.subscriptionBenefits}>
              {subscriptionBenefits.map((benefit) => (
                <View key={benefit} style={styles.subscriptionBenefitRow}>
                  <Text style={styles.subscriptionBenefitMark}>✓</Text>
                  <Text style={styles.subscriptionBenefitText}>{benefit}</Text>
                </View>
              ))}
            </View>
            {!billing?.isSubscriber ? (
              <Pressable
                accessibilityRole="button"
                disabled={subscriptionLoading}
                onPress={startNativeSubscription}
                style={[styles.primaryButton, subscriptionLoading ? styles.disabledButton : null]}
              >
                <Text style={styles.primaryButtonText}>
                  {subscriptionLoading ? "処理中..." : "3日間無料体験を開始"}
                </Text>
              </Pressable>
            ) : null}
            {canUseAppleIap() ? (
              <Pressable
                accessibilityRole="button"
                disabled={subscriptionLoading}
                onPress={restoreAppleSubscription}
                style={[styles.secondaryButton, styles.subscriptionManageButton]}
              >
                <Text style={styles.secondaryButtonText}>購入を復元</Text>
              </Pressable>
            ) : canUseGooglePlayBilling() ? (
              <Pressable
                accessibilityRole="button"
                disabled={subscriptionLoading}
                onPress={restoreGoogleSubscription}
                style={[styles.secondaryButton, styles.subscriptionManageButton]}
              >
                <Text style={styles.secondaryButtonText}>購入を復元</Text>
              </Pressable>
            ) : null}
            {billing?.subscriptionProvider === "apple" ? (
              <Pressable
                accessibilityRole="button"
                disabled={subscriptionLoading}
                onPress={openAppleSubscriptionManagement}
                style={[styles.secondaryButton, styles.subscriptionManageButton]}
              >
                <Text style={styles.secondaryButtonText}>Appleで管理</Text>
              </Pressable>
            ) : billing?.subscriptionProvider === "google" ? (
              <Pressable
                accessibilityRole="button"
                disabled={subscriptionLoading}
                onPress={openGoogleSubscriptionManagement}
                style={[styles.secondaryButton, styles.subscriptionManageButton]}
              >
                <Text style={styles.secondaryButtonText}>Google Playで管理</Text>
              </Pressable>
            ) : billing?.stripeCustomerId ? (
              <Pressable
                accessibilityRole="button"
                disabled={subscriptionLoading}
                onPress={openSubscription}
                style={[styles.secondaryButton, styles.subscriptionManageButton]}
              >
                <Text style={styles.secondaryButtonText}>サブスクリプションを管理</Text>
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" onPress={loadBilling} style={styles.textButton}>
              <Text style={styles.textButtonText}>状態を再読み込み</Text>
            </Pressable>
            {subscriptionMessage ? <Text style={styles.message}>{subscriptionMessage}</Text> : null}
            {subscriptionError ? <Text style={styles.error}>{subscriptionError}</Text> : null}
          </View>
          ) : null}

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>ログイン</Text>
            {!auth.configured ? (
              <Text style={styles.note}>Supabase環境変数が未設定です。</Text>
            ) : auth.user ? (
              <>
                <Text style={styles.accountEmail}>{auth.user.email}</Text>
                <Pressable accessibilityRole="button" onPress={auth.signOut} style={styles.secondaryButton}>
                  <Text style={styles.secondaryButtonText}>ログアウト</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={deletingAccount}
                  onPress={confirmDeleteAccount}
                  style={[styles.textButton, styles.deleteAccountButton, deletingAccount ? styles.disabledButton : null]}
                >
                  <Text style={styles.deleteAccountText}>{deletingAccount ? "削除中..." : "アカウントを削除"}</Text>
                </Pressable>
              </>
            ) : (
              <Text style={styles.note}>オンボーディングからログインできます。</Text>
            )}
            {auth.message ? <Text style={styles.message}>{auth.message}</Text> : null}
            {auth.error ? <Text style={styles.error}>{auth.error}</Text> : null}
          </View>

          <View style={styles.legalLinks}>
            <Pressable accessibilityRole="link" onPress={() => void openLegalPage("/privacy")} style={styles.legalLinkButton}>
              <Text style={styles.legalLinkText}>プライバシーポリシー</Text>
            </Pressable>
            <Text style={styles.legalSeparator}>/</Text>
            <Pressable accessibilityRole="link" onPress={() => void openLegalPage("/terms")} style={styles.legalLinkButton}>
              <Text style={styles.legalLinkText}>利用規約</Text>
            </Pressable>
            <Text style={styles.legalSeparator}>/</Text>
            <Pressable accessibilityRole="button" onPress={() => setSupportFormVisible(true)} style={styles.legalLinkButton}>
              <Text style={styles.legalLinkText}>問い合わせフォーム</Text>
            </Pressable>
          </View>
          </ScrollView>
          </View>
        </View>
      </Modal>
      <SupportRequestModal
        accessToken={accessToken}
        onClose={() => setSupportFormVisible(false)}
        visible={supportFormVisible}
      />
    </>
  );
}

function SupportRequestModal({
  accessToken,
  onClose,
  visible,
}: {
  accessToken: string | null;
  onClose: () => void;
  visible: boolean;
}) {
  const [category, setCategory] = useState<SupportRequestCategory>("bug");
  const [errorCode, setErrorCode] = useState("");
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [screenshot, setScreenshot] = useState<SupportScreenshot | null>(null);
  const canSubmit = Boolean(accessToken && message.trim()) && !sending;

  const resetAndClose = () => {
    setFeedback(null);
    onClose();
  };

  const pickScreenshot = async () => {
    setFeedback(null);
    try {
      const ImagePicker = await import("expo-image-picker");
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setFeedback(userError("スクショを添付するには、写真へのアクセスを許可してください。", "E-SUPPORT-001"));
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        allowsMultipleSelection: false,
        mediaTypes: "images",
        quality: 0.8,
      });
      if (result.canceled || !result.assets[0]) {
        return;
      }

      const asset = result.assets[0];
      setScreenshot({
        fileName: asset.fileName ?? `screenshot-${Date.now()}.jpg`,
        mimeType: asset.mimeType ?? "image/jpeg",
        uri: asset.uri,
      });
    } catch {
      setFeedback(userError(
        "スクショ添付を使えませんでした。アプリを更新してから、もう一度お試しください。",
        "E-SUPPORT-002",
      ));
    }
  };

  const submitSupportRequest = async () => {
    if (!accessToken) {
      setFeedback(userError("ログインするとお問い合わせを送信できます。", "E-AUTH-001"));
      return;
    }
    if (!message.trim()) {
      setFeedback(userError("お問い合わせ内容を入力してください。", "E-API-002"));
      return;
    }

    setSending(true);
    setFeedback(null);
    try {
      await createSupportRequest({
        accessToken,
        appVersion: "1.0.0",
        category,
        deviceInfo: `${Platform.OS} ${Platform.Version}`,
        errorCode: errorCode.trim(),
        message: message.trim(),
        screenshot,
      });
      setMessage("");
      setErrorCode("");
      setCategory("bug");
      setScreenshot(null);
      setFeedback("お問い合わせを送信しました。確認できた内容から順番に対応します。");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : userError("お問い合わせを送信できませんでした。", "E-API-002"));
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal animationType="fade" onRequestClose={resetAndClose} transparent visible={visible}>
      <View style={styles.supportBackdrop}>
        <View style={styles.supportCard}>
          <View style={styles.supportHeader}>
            <View>
              <Text style={styles.supportTitle}>問い合わせフォーム</Text>
              <Text style={styles.supportLead}>不具合や課金、ログインの問題を送信できます。</Text>
            </View>
            <Pressable accessibilityLabel="問い合わせを閉じる" accessibilityRole="button" onPress={resetAndClose} style={styles.closeButton}>
              <Text style={styles.closeText}>×</Text>
            </Pressable>
          </View>

          <Text style={styles.optionGroupLabel}>種類</Text>
          <View style={styles.optionList}>
            {supportCategories.map((item) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: category === item.id }}
                key={item.id}
                onPress={() => setCategory(item.id)}
                style={[styles.optionButton, category === item.id ? styles.optionButtonActive : null]}
              >
                <Text style={[styles.optionText, category === item.id ? styles.optionTextActive : null]}>
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.optionGroupLabel}>エラーコード</Text>
          <TextInput
            autoCapitalize="characters"
            autoCorrect={false}
            onChangeText={setErrorCode}
            placeholder="例: E-SUBMIT-001"
            placeholderTextColor={colors.mutedSoft}
            style={styles.supportInput}
            value={errorCode}
          />

          <Text style={styles.optionGroupLabel}>内容</Text>
          <TextInput
            multiline
            onChangeText={setMessage}
            placeholder="何をした時に、どの画面で、何が起きたかを書いてください。"
            placeholderTextColor={colors.mutedSoft}
            style={[styles.supportInput, styles.supportTextarea]}
            textAlignVertical="top"
            value={message}
          />
          <Text style={styles.optionGroupLabel}>スクリーンショット</Text>
          {screenshot ? (
            <View style={styles.screenshotPreviewRow}>
              <Image source={{ uri: screenshot.uri }} style={styles.screenshotPreview} />
              <View style={styles.screenshotMeta}>
                <Text numberOfLines={1} style={styles.screenshotName}>{screenshot.fileName}</Text>
                <Pressable accessibilityRole="button" onPress={() => setScreenshot(null)} style={styles.removeScreenshotButton}>
                  <Text style={styles.removeScreenshotText}>添付を外す</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Pressable accessibilityRole="button" onPress={pickScreenshot} style={styles.attachScreenshotButton}>
              <Text style={styles.attachScreenshotText}>スクショを選択</Text>
            </Pressable>
          )}
          <Text style={styles.supportHint}>エラー画面や崩れているUIがある場合だけ添付してください。5MBまで送信できます。</Text>

          <Pressable
            accessibilityRole="button"
            disabled={!canSubmit}
            onPress={submitSupportRequest}
            style={[styles.primaryButton, !canSubmit ? styles.disabledButton : null]}
          >
            <Text style={styles.primaryButtonText}>{sending ? "送信中..." : "送信"}</Text>
          </Pressable>
          {feedback ? <Text style={feedback.includes("送信しました") ? styles.message : styles.error}>{feedback}</Text> : null}
        </View>
      </View>
    </Modal>
  );
}

function billingStatusText(billing: BillingState | null) {
  if (!billing) {
    return "ログインすると3日間無料で有料ユーザーの体験ができます。";
  }
  if (billing.subscriptionStatus === "trialing") {
    return billing.trialEndsAt
      ? `3日間無料体験中です。${formatJapaneseDate(billing.trialEndsAt)}から有料プランに移行します。`
      : "3日間無料体験中です。";
  }
  if (billing.isSubscriber) {
    if (billing.subscriptionProvider === "apple") {
      return "Appleの有料プランが有効です。";
    }
    if (billing.subscriptionProvider === "google") {
      return "Google Playの有料プランが有効です。";
    }
    return "有料プランが有効です。";
  }
  return "現在は無料ユーザーです。3日間無料で有料ユーザーの体験ができます。";
}

function formatJapaneseDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("ja-JP", {
    day: "numeric",
    month: "numeric",
  }).format(date);
}

async function handleBillingRedirect(
  url: string,
  syncCheckout: (sessionId: string) => Promise<void>,
  setSubscriptionMessage: (message: string | null) => void,
) {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return;
  }

  if (parsedUrl.protocol !== "tanuki:" || parsedUrl.hostname !== "billing") {
    return;
  }

  if (parsedUrl.pathname === "/checkout-cancelled") {
    setSubscriptionMessage("Checkoutをキャンセルしました。");
    return;
  }

  if (parsedUrl.pathname !== "/checkout-success") {
    return;
  }

  const sessionId = parsedUrl.searchParams.get("session_id");
  if (!sessionId) {
    return;
  }

  await syncCheckout(sessionId);
}

const studyTimeOptions = [
  { label: "7:30", value: "07:30" },
  { label: "12:30", value: "12:30" },
  { label: "21:00", value: "21:00" },
];

const subscriptionBenefits = [
  "シャドーイング添削が1日1回できます",
  "アメリカ英語とイギリス英語を選べます",
  "広告なしでリスニングと単語検索ができます",
];

const supportCategories: { id: SupportRequestCategory; label: string }[] = [
  { id: "bug", label: "不具合" },
  { id: "login", label: "ログイン" },
  { id: "billing", label: "課金" },
  ...(features.shadowingFeedback ? [{ id: "assessment" as const, label: "シャドーイング添削" }] : []),
  { id: "word", label: "単語" },
  { id: "other", label: "その他" },
];

const styles = StyleSheet.create({
  deleteAccountButton: {
    alignSelf: "center",
    marginTop: 14,
  },
  deleteAccountText: {
    color: "#b84c61",
    fontSize: 13,
    fontWeight: "500",
  },
  accountEmail: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "400",
    marginBottom: 14,
  },
  backdrop: {
    backgroundColor: "rgba(23, 32, 47, 0.28)",
    flex: 1,
    justifyContent: "flex-end",
  },
  backdropDismiss: {
    ...StyleSheet.absoluteFillObject,
  },
  closeButton: {
    alignItems: "center",
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 999,
    borderWidth: 1,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  closeText: {
    color: colors.muted,
    fontSize: 28,
    fontWeight: "400",
    lineHeight: 30,
  },
  error: {
    color: "#b84c61",
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 20,
    marginTop: 10,
  },
  disabledButton: {
    opacity: 0.5,
  },
  handle: {
    alignSelf: "center",
    backgroundColor: colors.line,
    borderRadius: 999,
    height: 5,
    marginBottom: 18,
    width: 48,
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 18,
  },
  message: {
    color: colors.blueStrong,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 20,
    marginTop: 10,
  },
  legalLinkButton: {
    minHeight: 28,
    justifyContent: "center",
  },
  legalLinks: {
    alignItems: "center",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    justifyContent: "center",
    marginTop: 14,
    paddingHorizontal: 8,
  },
  legalLinkText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "400",
  },
  legalSeparator: {
    color: colors.mutedSoft,
    fontSize: 12,
    fontWeight: "400",
  },
  note: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "400",
    lineHeight: 21,
  },
  optionButton: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 42,
    paddingHorizontal: 14,
  },
  optionButtonActive: {
    backgroundColor: colors.surfaceBlue,
    borderColor: colors.blue,
  },
  optionGroupLabel: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "400",
    marginBottom: 8,
    marginTop: 14,
  },
  optionList: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  optionText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "400",
  },
  optionTextActive: {
    color: colors.blueStrong,
  },
  preferenceLabel: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "400",
  },
  preferenceSaveButton: {
    marginTop: 16,
  },
  preferenceSummary: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 2,
  },
  preferenceValue: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "400",
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: colors.blue,
    borderRadius: 18,
    justifyContent: "center",
    marginTop: 14,
    minHeight: 52,
  },
  primaryButtonText: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "400",
  },
  reminderToggle: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    marginTop: 12,
    minHeight: 36,
  },
  reminderToggleText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "400",
  },
  secondaryButton: {
    alignItems: "center",
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 50,
  },
  secondaryButtonText: {
    color: colors.blueStrong,
    fontSize: 15,
    fontWeight: "400",
  },
  subscriptionBenefits: {
    gap: 8,
    marginTop: 14,
  },
  subscriptionBenefitMark: {
    color: colors.blueStrong,
    fontSize: 15,
    fontWeight: "400",
    lineHeight: 21,
    width: 18,
  },
  subscriptionBenefitRow: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 8,
  },
  subscriptionBenefitText: {
    color: colors.text,
    flex: 1,
    fontSize: 14,
    fontWeight: "400",
    lineHeight: 21,
  },
  section: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    marginTop: 12,
    padding: 16,
  },
  subscriptionManageButton: {
    marginTop: 12,
  },
  textButton: {
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12,
    minHeight: 34,
  },
  textButtonText: {
    color: colors.blueStrong,
    fontSize: 14,
    fontWeight: "400",
  },
  toggleThumb: {
    backgroundColor: colors.mutedSoft,
    borderRadius: 999,
    height: 18,
    transform: [{ translateX: 2 }],
    width: 18,
  },
  toggleThumbActive: {
    backgroundColor: "#ffffff",
    transform: [{ translateX: 20 }],
  },
  toggleTrack: {
    backgroundColor: colors.line,
    borderRadius: 999,
    height: 22,
    justifyContent: "center",
    width: 42,
  },
  toggleTrackActive: {
    backgroundColor: colors.blue,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "400",
    marginBottom: 12,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    maxHeight: "92%",
    overflow: "hidden",
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  sheetContent: {
    paddingBottom: 34,
  },
  sheetScroll: {
    flexGrow: 0,
  },
  title: {
    color: colors.text,
    fontSize: 28,
    fontWeight: "400",
    letterSpacing: 0,
    marginTop: 2,
  },
  supportBackdrop: {
    alignItems: "center",
    backgroundColor: "rgba(23, 32, 47, 0.34)",
    flex: 1,
    justifyContent: "center",
    padding: 18,
  },
  attachScreenshotButton: {
    alignItems: "center",
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 48,
  },
  attachScreenshotText: {
    color: colors.blueStrong,
    fontSize: 15,
    fontWeight: "400",
  },
  removeScreenshotButton: {
    alignSelf: "flex-start",
    borderColor: colors.line,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  removeScreenshotText: {
    color: "#b84c61",
    fontSize: 13,
    fontWeight: "400",
  },
  screenshotMeta: {
    flex: 1,
    gap: 8,
  },
  screenshotName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "400",
  },
  screenshotPreview: {
    backgroundColor: colors.surfaceSoft,
    borderRadius: 12,
    height: 72,
    width: 72,
  },
  screenshotPreviewRow: {
    alignItems: "center",
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 12,
    padding: 10,
  },
  supportCard: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
    width: "100%",
  },
  supportHeader: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 12,
    justifyContent: "space-between",
  },
  supportHint: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "400",
    lineHeight: 18,
    marginTop: 8,
  },
  supportInput: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    color: colors.text,
    fontSize: 15,
    fontWeight: "400",
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  supportLead: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 19,
    marginTop: 4,
  },
  supportTextarea: {
    minHeight: 128,
  },
  supportTitle: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "400",
  },
});
