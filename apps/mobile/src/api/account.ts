import { appConfig } from "../config";
import { apiConnectionError, normalizeApiPayloadError } from "../lib/errorMessages";

export async function deleteMyAccount(accessToken: string) {
  let response: Response;
  try {
    response = await fetch(`${appConfig.appUrl}/api/account`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      method: "DELETE",
    });
  } catch {
    throw new Error(apiConnectionError("アカウント削除サーバー", "E-ACCOUNT-001"));
  }

  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(normalizeApiPayloadError(data.error, "アカウントを削除できませんでした。", "E-ACCOUNT-001"));
  }
}
