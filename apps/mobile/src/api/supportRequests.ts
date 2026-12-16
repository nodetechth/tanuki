import { appConfig } from "../config";
import { apiConnectionError, normalizeApiPayloadError } from "../lib/errorMessages";

export type SupportRequestCategory = "bug" | "login" | "billing" | "assessment" | "word" | "other";

type SupportRequestResponse = {
  error?: string;
  id?: string;
  ok?: boolean;
};

export async function createSupportRequest(input: {
  accessToken: string;
  appVersion?: string;
  category: SupportRequestCategory;
  deviceInfo?: string;
  errorCode?: string;
  message: string;
  screenshot?: {
    fileName: string;
    mimeType: string;
    uri: string;
  } | null;
}) {
  const formData = new FormData();
  formData.append("appPlatform", "mobile");
  if (input.appVersion) formData.append("appVersion", input.appVersion);
  formData.append("category", input.category);
  if (input.deviceInfo) formData.append("deviceInfo", input.deviceInfo);
  if (input.errorCode) formData.append("errorCode", input.errorCode);
  formData.append("message", input.message);
  if (input.screenshot) {
    formData.append("screenshot", {
      name: input.screenshot.fileName,
      type: input.screenshot.mimeType,
      uri: input.screenshot.uri,
    } as unknown as Blob);
  }

  let response: Response;
  try {
    response = await fetch(`${appConfig.appUrl}/api/support-requests`, {
      body: formData,
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
      },
      method: "POST",
    });
  } catch {
    throw new Error(apiConnectionError("問い合わせサーバー", "E-API-001"));
  }

  const payload = (await response.json().catch(() => ({}))) as SupportRequestResponse;
  if (!response.ok || !payload.ok) {
    throw new Error(normalizeApiPayloadError(payload.error, "お問い合わせを送信できませんでした。", "E-API-002"));
  }

  return payload.id ?? "";
}
