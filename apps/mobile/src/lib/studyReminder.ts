import AsyncStorage from "@react-native-async-storage/async-storage";

import { userError } from "./errorMessages";

const REMINDER_NOTIFICATION_ID_KEY = "tanuki:study-reminder-notification-id";

type NotificationsModule = typeof import("expo-notifications");

export type StudyReminderResult =
  | { ok: true }
  | { ok: false; reason: "module-unavailable" | "permission-denied" | "invalid-time"; message: string };

export async function initializeStudyReminderNotifications() {
  try {
    const Notifications = await loadNotificationsModule();
    setNotificationHandler(Notifications);
  } catch {
    // The app can run before the development build includes expo-notifications.
  }
}

export async function scheduleStudyReminder(time: string): Promise<StudyReminderResult> {
  const parsedTime = parseStudyTime(time);
  if (!parsedTime) {
    return {
      ok: false,
      reason: "invalid-time",
      message: userError("通知時刻を選び直してください。", "E-NOTIF-001"),
    };
  }

  let Notifications: NotificationsModule;
  try {
    Notifications = await loadNotificationsModule();
  } catch {
    return {
      ok: false,
      reason: "module-unavailable",
      message: userError("通知機能を使うには、Development Buildを作り直してください。", "E-NOTIF-001"),
    };
  }

  setNotificationHandler(Notifications);

  const currentPermission = await Notifications.getPermissionsAsync();
  let finalStatus = currentPermission.status;
  if (finalStatus !== "granted") {
    const requestedPermission = await Notifications.requestPermissionsAsync();
    finalStatus = requestedPermission.status;
  }

  if (finalStatus !== "granted") {
    await cancelStudyReminder();
    return {
      ok: false,
      reason: "permission-denied",
      message: userError("通知が許可されていません。iPhoneの設定からTanukiの通知を許可してください。", "E-NOTIF-001"),
    };
  }

  await cancelStudyReminder();
  const identifier = await Notifications.scheduleNotificationAsync({
    content: {
      body: "今日の英語練習を少しだけ進めましょう。",
      sound: true,
      title: "Tanuki",
    },
    trigger: {
      hour: parsedTime.hour,
      minute: parsedTime.minute,
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
    },
  });
  await AsyncStorage.setItem(REMINDER_NOTIFICATION_ID_KEY, identifier);
  return { ok: true };
}

export async function cancelStudyReminder() {
  let Notifications: NotificationsModule;
  try {
    Notifications = await loadNotificationsModule();
  } catch {
    await AsyncStorage.removeItem(REMINDER_NOTIFICATION_ID_KEY);
    return;
  }

  const identifier = await AsyncStorage.getItem(REMINDER_NOTIFICATION_ID_KEY);
  if (identifier) {
    await Notifications.cancelScheduledNotificationAsync(identifier);
  }
  await AsyncStorage.removeItem(REMINDER_NOTIFICATION_ID_KEY);
}

function parseStudyTime(time: string) {
  const match = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(time);
  if (!match) {
    return null;
  }
  return {
    hour: Number(match[1]),
    minute: Number(match[2]),
  };
}

function setNotificationHandler(Notifications: NotificationsModule) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: false,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

async function loadNotificationsModule(): Promise<NotificationsModule> {
  return import("expo-notifications");
}
