import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRequestUser, isAdminUser } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

const statusSchema = z.object({
  adminNotes: z.string().max(3000).optional(),
  id: z.string().uuid(),
  status: z.enum(["open", "in_progress", "resolved", "closed"]),
});

export async function GET(request: NextRequest) {
  const authError = await requireAdmin(request);
  if (authError) return authError;

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 500 });
  }

  const status = request.nextUrl.searchParams.get("status");
  let query = supabase
    .from("support_requests")
    .select(`
      id,
      user_id,
      email,
      category,
      message,
      error_code,
      app_platform,
      app_version,
      device_info,
      status,
      admin_notes,
      created_at,
      updated_at,
      support_request_attachments (
        id,
        storage_bucket,
        storage_path,
        file_name,
        mime_type,
        file_size,
        created_at
      )
    `)
    .order("created_at", { ascending: false })
    .limit(100);

  if (status && status !== "all") {
    query = query.eq("status", status);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const requests = await Promise.all(
    (data ?? []).map(async (requestRow) => ({
      ...requestRow,
      attachments: await signedAttachments(supabase, requestRow.support_request_attachments ?? []),
      support_request_attachments: undefined,
    })),
  );

  return NextResponse.json({ requests });
}

export async function PATCH(request: NextRequest) {
  const authError = await requireAdmin(request);
  if (authError) return authError;

  const parsed = statusSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid support request update." }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 500 });
  }

  const { error } = await supabase
    .from("support_requests")
    .update({
      admin_notes: parsed.data.adminNotes ?? "",
      status: parsed.data.status,
      updated_at: new Date().toISOString(),
    })
    .eq("id", parsed.data.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

async function requireAdmin(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "ログインが必要です。" }, { status: 401 });
  }
  if (!(await isAdminUser(user))) {
    return NextResponse.json({ error: "管理者権限が必要です。" }, { status: 403 });
  }
  return null;
}

async function signedAttachments(
  supabase: NonNullable<ReturnType<typeof getSupabaseAdmin>>,
  attachments: Array<{
    created_at: string;
    file_name: string;
    file_size: number | null;
    id: string;
    mime_type: string;
    storage_bucket: string;
    storage_path: string;
  }>,
) {
  return Promise.all(
    attachments.map(async (attachment) => {
      const { data } = await supabase.storage
        .from(attachment.storage_bucket)
        .createSignedUrl(attachment.storage_path, 60 * 60);
      return {
        ...attachment,
        signedUrl: data?.signedUrl ?? null,
      };
    }),
  );
}
