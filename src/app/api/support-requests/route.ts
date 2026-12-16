import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRequestUser } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

const supportRequestSchema = z.object({
  appPlatform: z.enum(["mobile", "web"]).default("mobile"),
  appVersion: z.string().max(80).optional(),
  category: z.enum(["bug", "login", "billing", "assessment", "word", "other"]).default("other"),
  deviceInfo: z.string().max(300).optional(),
  errorCode: z.string().max(40).optional(),
  message: z.string().trim().min(1).max(3000),
});

export async function POST(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "ログインしてください。" }, { status: 401 });
  }

  const contentType = request.headers.get("content-type") ?? "";
  const body = contentType.includes("multipart/form-data")
    ? await parseMultipartRequest(request)
    : {
        fields: await request.json().catch(() => ({})),
        screenshot: null,
      };
  const parsed = supportRequestSchema.safeParse(body.fields);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "お問い合わせ内容を入力してください。" },
      { status: 400 },
    );
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json(
      { error: "問い合わせ保存先が設定されていません。" },
      { status: 500 },
    );
  }

  const { data, error } = await supabase
    .from("support_requests")
    .insert({
      app_platform: parsed.data.appPlatform,
      app_version: parsed.data.appVersion ?? null,
      category: parsed.data.category,
      device_info: parsed.data.deviceInfo ?? null,
      email: user.email ?? null,
      error_code: parsed.data.errorCode?.trim() || null,
      message: parsed.data.message,
      user_id: user.id,
    })
    .select("id")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (body.screenshot) {
    const attachmentError = await saveScreenshotAttachment({
      file: body.screenshot,
      requestId: data.id,
      supabase,
      userId: user.id,
    });
    if (attachmentError) {
      return NextResponse.json({ error: attachmentError }, { status: 500 });
    }
  }

  return NextResponse.json({ id: data.id, ok: true });
}

async function parseMultipartRequest(request: NextRequest) {
  const formData = await request.formData();
  const screenshot = formData.get("screenshot");
  return {
    fields: {
      appPlatform: formData.get("appPlatform"),
      appVersion: formData.get("appVersion"),
      category: formData.get("category"),
      deviceInfo: formData.get("deviceInfo"),
      errorCode: formData.get("errorCode"),
      message: formData.get("message"),
    },
    screenshot: screenshot instanceof File && screenshot.size > 0 ? screenshot : null,
  };
}

async function saveScreenshotAttachment({
  file,
  requestId,
  supabase,
  userId,
}: {
  file: File;
  requestId: string;
  supabase: NonNullable<ReturnType<typeof getSupabaseAdmin>>;
  userId: string;
}) {
  const mimeType = file.type || "image/jpeg";
  if (!["image/jpeg", "image/png", "image/heic", "image/heif"].includes(mimeType)) {
    return "添付できる画像はJPEG、PNG、HEICです。";
  }
  if (file.size > 5 * 1024 * 1024) {
    return "スクリーンショットは5MB以下にしてください。";
  }

  const extension = extensionForMimeType(mimeType);
  const fileName = file.name || `screenshot.${extension}`;
  const storagePath = `${userId}/${requestId}/${Date.now()}-${safeFileName(fileName)}`;
  const { error: uploadError } = await supabase.storage
    .from("support-attachments")
    .upload(storagePath, file, {
      contentType: mimeType,
      upsert: false,
    });

  if (uploadError) {
    return uploadError.message;
  }

  const { error: insertError } = await supabase.from("support_request_attachments").insert({
    file_name: fileName,
    file_size: file.size,
    mime_type: mimeType,
    request_id: requestId,
    storage_bucket: "support-attachments",
    storage_path: storagePath,
  });

  return insertError?.message ?? null;
}

function extensionForMimeType(mimeType: string) {
  switch (mimeType) {
    case "image/png":
      return "png";
    case "image/heic":
      return "heic";
    case "image/heif":
      return "heif";
    default:
      return "jpg";
  }
}

function safeFileName(fileName: string) {
  return fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
}
