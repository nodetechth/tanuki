import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { AppScrollView } from "../components/AppScrollView";
import { learningLevels } from "../data/learningPreferences";
import type { AuthState } from "../hooks/useAuth";
import type { useOnboarding } from "../hooks/useOnboarding";
import { colors } from "../theme";

type OnboardingScreenProps = {
  auth: AuthState;
  onboarding: ReturnType<typeof useOnboarding>;
};

type AuthView = "login" | "reset";

export function OnboardingScreen({ auth, onboarding }: OnboardingScreenProps) {
  const [authView, setAuthView] = useState<AuthView>("login");
  const [email, setEmail] = useState("");
  const [resetEmail, setResetEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [resetEmailTouched, setResetEmailTouched] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [newPasswordTouched, setNewPasswordTouched] = useState(false);
  const canSubmitAuth = Boolean(email.trim() && password.length >= 6) && !auth.loading;
  const canRequestReset = Boolean(resetEmail.trim()) && !auth.loading;
  const canUpdatePassword = newPassword.length >= 6 && !auth.loading;
  const canComplete = Boolean(auth.user && onboarding.draft.englishLevel && onboarding.draft.preferredStudyTime);
  const isPasswordRecovery = auth.passwordRecovery;
  const isSignedIn = Boolean(auth.user) && !isPasswordRecovery;

  return (
    <AppScrollView>
      <View style={styles.hero}>
        <Text style={styles.logo}>tanuki</Text>
        <Text style={styles.title}>
          {isSignedIn
            ? "学習設定をしましょう"
            : authView === "reset"
              ? "パスワード再設定"
              : "ログイン / 登録"}
        </Text>
        <Text style={styles.lead}>
          {isSignedIn
            ? "今のレベルと続けやすい時間を設定します。あとから設定で変更できます。"
            : authView === "reset"
              ? "登録済みのメールアドレスに再設定リンクを送ります。"
            : "メールアドレスを登録すると、レベルに合わせた学習や単語が保存できます。"}
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.step}>
          {isSignedIn ? "認証完了" : authView === "reset" ? "パスワード再設定" : "1 / 3"}
        </Text>
        <Text style={styles.cardTitle}>
          {isPasswordRecovery
            ? "新しいパスワードを設定"
            : authView === "reset"
              ? "再設定メールを送信"
              : "メールアドレスでログイン"}
        </Text>
        {isPasswordRecovery ? (
          <View>
            <Text style={styles.cardLead}>新しいパスワードを6文字以上で入力してください。</Text>
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              onBlur={() => setNewPasswordTouched(true)}
              onChangeText={setNewPassword}
              placeholder="新しいパスワード（6文字以上）"
              placeholderTextColor={colors.mutedSoft}
              secureTextEntry
              style={styles.emailInput}
              value={newPassword}
            />
            <Pressable
              disabled={!canUpdatePassword}
              onPress={() => {
                setNewPasswordTouched(true);
                void auth.updatePassword(newPassword);
              }}
              style={[styles.primaryButton, !canUpdatePassword ? styles.disabledButton : null]}
            >
              <Text style={styles.primaryButtonText}>
                {auth.loading ? "更新中..." : "パスワードを更新"}
              </Text>
            </Pressable>
            {newPasswordTouched && newPassword.length > 0 && newPassword.length < 6 ? (
              <Text style={styles.errorText}>パスワードは6文字以上で入力してください。</Text>
            ) : null}
          </View>
        ) : auth.user ? (
          <View>
            <Text style={styles.cardLead}>ログインが完了しました。</Text>
            <Text style={styles.signedInEmail}>{auth.user.email}</Text>
          </View>
        ) : authView === "reset" ? (
          <View>
            <Text style={styles.cardLead}>
              Tanukiに登録しているメールアドレスを入力してください。届いたメールのリンクを開くと、新しいパスワードを設定できます。
            </Text>
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              inputMode="email"
              keyboardType="email-address"
              onBlur={() => setResetEmailTouched(true)}
              onChangeText={setResetEmail}
              placeholder="email@example.com"
              placeholderTextColor={colors.mutedSoft}
              style={styles.emailInput}
              value={resetEmail}
            />
            <Pressable
              disabled={!canRequestReset}
              onPress={() => {
                setResetEmailTouched(true);
                void auth.resetPasswordForEmail(resetEmail);
              }}
              style={[styles.primaryButton, !canRequestReset ? styles.disabledButton : null]}
            >
              <Text style={styles.primaryButtonText}>
                {auth.loading ? "送信中..." : "再設定メールを送信"}
              </Text>
            </Pressable>
            <Pressable
              disabled={auth.loading}
              onPress={() => {
                auth.clearFeedback();
                setAuthView("login");
              }}
              style={styles.backToLoginButton}
            >
              <Text style={styles.backToLoginText}>ログイン画面に戻る</Text>
            </Pressable>
            {resetEmailTouched && !resetEmail.trim() ? (
              <Text style={styles.errorText}>メールアドレスを入力してください。</Text>
            ) : null}
          </View>
        ) : (
          <View>
            <Text style={styles.cardLead}>
              メールアドレスとパスワードで登録またはログインできます。
            </Text>
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              inputMode="email"
              keyboardType="email-address"
              onBlur={() => setEmailTouched(true)}
              onChangeText={setEmail}
              placeholder="email@example.com"
              placeholderTextColor={colors.mutedSoft}
              style={styles.emailInput}
              value={email}
            />
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              onBlur={() => setPasswordTouched(true)}
              onChangeText={setPassword}
              placeholder="パスワード（6文字以上）"
              placeholderTextColor={colors.mutedSoft}
              secureTextEntry
              style={styles.emailInput}
              value={password}
            />
            <View style={styles.authButtonRow}>
              <Pressable
                disabled={!canSubmitAuth}
                onPress={() => {
                  setEmailTouched(true);
                  setPasswordTouched(true);
                  void auth.signUpWithPassword(email, password);
                }}
                style={[styles.secondaryAuthButton, !canSubmitAuth ? styles.disabledButton : null]}
              >
                <Text style={styles.secondaryAuthButtonText}>登録</Text>
              </Pressable>
              <Pressable
                disabled={!canSubmitAuth}
                onPress={() => {
                  setEmailTouched(true);
                  setPasswordTouched(true);
                  void auth.signInWithPassword(email, password);
                }}
                style={[styles.primaryAuthButton, !canSubmitAuth ? styles.disabledButton : null]}
              >
                <Text style={styles.primaryButtonText}>
                  {auth.loading ? "処理中..." : "ログイン"}
                </Text>
              </Pressable>
            </View>
            {emailTouched && !email.trim() ? (
              <Text style={styles.errorText}>メールアドレスを入力してください。</Text>
            ) : null}
            {passwordTouched && password.length > 0 && password.length < 6 ? (
              <Text style={styles.errorText}>パスワードは6文字以上で入力してください。</Text>
            ) : null}
            <Pressable
              disabled={auth.loading}
              onPress={() => {
                auth.clearFeedback();
                setResetEmail(email);
                setResetEmailTouched(false);
                setAuthView("reset");
              }}
              style={styles.forgotPasswordButton}
            >
              <Text style={styles.forgotPasswordText}>パスワードを忘れた方</Text>
            </Pressable>
          </View>
        )}
        {auth.message ? <Text style={styles.messageText}>{auth.message}</Text> : null}
        {auth.error ? <Text style={styles.errorText}>{auth.error}</Text> : null}
        {onboarding.error ? <Text style={styles.errorText}>{onboarding.error}</Text> : null}
      </View>

      {isSignedIn ? (
        <>
          <View style={styles.card}>
            <Text style={styles.step}>2 / 3</Text>
            <Text style={styles.cardTitle}>レベル</Text>
            <Text style={styles.cardLead}>今の英語力に近いものを選んでください。</Text>
            <View style={styles.optionList}>
              {learningLevels.map((level) => (
                <Pressable
                  key={level.id}
                  onPress={() => onboarding.setEnglishLevel(level.id)}
                  style={[
                    styles.option,
                    onboarding.draft.englishLevel === level.id ? styles.optionSelected : null,
                  ]}
                >
                  <View>
                    <Text style={styles.optionLabel}>{level.label}</Text>
                    <Text style={styles.optionDescription}>{level.description}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.step}>3 / 3</Text>
            <Text style={styles.cardTitle}>学習しやすい時間</Text>
            <Text style={styles.cardLead}>
              毎日の練習を思い出しやすい時間を選んでください。通知はあとから設定でOFFにできます。
            </Text>
            <View style={styles.optionList}>
              {studyTimeOptions.map((timeOption) => (
                <Pressable
                  key={timeOption.value}
                  onPress={() => onboarding.setPreferredStudyTime(timeOption.value)}
                  style={[
                    styles.option,
                    onboarding.draft.preferredStudyTime === timeOption.value ? styles.optionSelected : null,
                  ]}
                >
                  <View>
                    <Text style={styles.optionLabel}>{timeOption.label}</Text>
                    <Text style={styles.optionDescription}>{timeOption.description}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: onboarding.draft.studyReminderEnabled }}
              onPress={() => onboarding.setStudyReminderEnabled(!onboarding.draft.studyReminderEnabled)}
              style={styles.reminderToggle}
            >
              <View style={[styles.toggleTrack, onboarding.draft.studyReminderEnabled ? styles.toggleTrackActive : null]}>
                <View style={[styles.toggleThumb, onboarding.draft.studyReminderEnabled ? styles.toggleThumbActive : null]} />
              </View>
              <View style={styles.reminderToggleTextBlock}>
                <Text style={styles.reminderToggleLabel}>学習リマインダーを受け取る</Text>
                <Text style={styles.reminderToggleDescription}>選んだ時間にiPhoneへ通知します。</Text>
              </View>
            </Pressable>
            <Pressable
              disabled={!canComplete || onboarding.loading}
              onPress={() => {
                void onboarding.submit();
              }}
              style={[styles.primaryButton, !canComplete || onboarding.loading ? styles.disabledButton : null]}
            >
              <Text style={styles.primaryButtonText}>
                {onboarding.loading ? "保存中..." : "Tanukiを始める"}
              </Text>
            </Pressable>
          </View>
        </>
      ) : null}
    </AppScrollView>
  );
}

const studyTimeOptions = [
  { description: "通勤前や朝の準備中に少し進めたい方向け", label: "朝 7:30", value: "07:30" },
  { description: "昼休みや移動の合間に練習したい方向け", label: "昼 12:30", value: "12:30" },
  { description: "仕事や学校のあとに落ち着いて取り組みたい方向け", label: "夜 21:00", value: "21:00" },
];

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 22,
    borderWidth: 1,
    marginTop: 14,
    padding: 18,
  },
  cardLead: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "400",
    lineHeight: 21,
    marginTop: 6,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "400",
  },
  disabledButton: {
    opacity: 0.5,
  },
  emailInput: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    color: colors.text,
    fontSize: 16,
    fontWeight: "400",
    marginTop: 14,
    minHeight: 54,
    paddingHorizontal: 16,
  },
  errorText: {
    color: "#b84c61",
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 20,
    marginTop: 12,
  },
  forgotPasswordButton: {
    alignSelf: "center",
    marginTop: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  forgotPasswordText: {
    color: colors.blueStrong,
    fontSize: 14,
    fontWeight: "400",
  },
  backToLoginButton: {
    alignItems: "center",
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    justifyContent: "center",
    marginTop: 10,
    minHeight: 52,
  },
  backToLoginText: {
    color: colors.blueStrong,
    fontSize: 16,
    fontWeight: "400",
  },
  hero: {
    paddingBottom: 6,
  },
  lead: {
    color: colors.muted,
    fontSize: 16,
    fontWeight: "400",
    lineHeight: 25,
    marginTop: 10,
  },
  logo: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "400",
  },
  messageText: {
    color: colors.blueStrong,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 20,
    marginTop: 12,
  },
  option: {
    backgroundColor: colors.surfaceSoft,
    borderColor: colors.line,
    borderRadius: 17,
    borderWidth: 1,
    paddingHorizontal: 15,
    paddingVertical: 14,
  },
  optionDescription: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 19,
    marginTop: 3,
  },
  optionLabel: {
    color: colors.text,
    fontSize: 18,
    fontWeight: "400",
  },
  optionList: {
    gap: 10,
    marginTop: 14,
  },
  optionSelected: {
    backgroundColor: colors.surfaceBlue,
    borderColor: colors.blue,
  },
  reminderToggle: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    gap: 12,
    marginTop: 14,
    padding: 14,
  },
  reminderToggleDescription: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "400",
    lineHeight: 18,
    marginTop: 2,
  },
  reminderToggleLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: "400",
  },
  reminderToggleTextBlock: {
    flex: 1,
  },
  toggleThumb: {
    backgroundColor: colors.mutedSoft,
    borderRadius: 999,
    height: 20,
    transform: [{ translateX: 2 }],
    width: 20,
  },
  toggleThumbActive: {
    backgroundColor: "#ffffff",
    transform: [{ translateX: 22 }],
  },
  toggleTrack: {
    backgroundColor: colors.line,
    borderRadius: 999,
    height: 24,
    justifyContent: "center",
    width: 46,
  },
  toggleTrackActive: {
    backgroundColor: colors.blue,
  },
  authButtonRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
  },
  primaryAuthButton: {
    alignItems: "center",
    backgroundColor: colors.blue,
    borderRadius: 18,
    flex: 1,
    justifyContent: "center",
    minHeight: 56,
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: colors.blue,
    borderRadius: 18,
    justifyContent: "center",
    marginTop: 14,
    minHeight: 56,
  },
  primaryButtonText: {
    color: "#ffffff",
    fontSize: 17,
    fontWeight: "400",
  },
  secondaryAuthButton: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 18,
    borderWidth: 1,
    flex: 1,
    justifyContent: "center",
    minHeight: 56,
  },
  secondaryAuthButtonText: {
    color: colors.blueStrong,
    fontSize: 17,
    fontWeight: "400",
  },
  signedInEmail: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "400",
    marginTop: 8,
  },
  step: {
    color: colors.blue,
    fontSize: 12,
    fontWeight: "400",
    marginBottom: 6,
  },
  title: {
    color: colors.text,
    fontSize: 33,
    fontWeight: "400",
    letterSpacing: 0,
    lineHeight: 41,
    marginTop: 10,
  },
});
