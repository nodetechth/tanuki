import { NextRequest, NextResponse } from "next/server";
import { getRequestUserId } from "@/lib/auth";
import { deleteAudioObjects } from "@/lib/storage/r2";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

// アカウント削除（App Store / Google Play のアカウント削除要件に対応）。
// auth.users を削除すると、user_id に on delete cascade が付いたテーブル
// （user_profiles, user_billing, user_listening_articles, user_word_folders,
// user_saved_words, admin_users）は自動で消える。
// submissions は auth.users への外部キーが無いため、ここで録音ファイルごと削除する
// （feedback は submissions の削除に連動して消える）。
// support_requests / word_requests は on delete set null で、運用記録として残る。
export async function DELETE(request: NextRequest) {
  const userId = await getRequestUserId(request);
  if (!userId) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ error: "Account deletion is not configured" }, { status: 503 });
  }

  const { data: submissions, error: submissionsError } = await supabase
    .from("submissions")
    .select("r2_object_key")
    .eq("user_id", userId);

  if (submissionsError) {
    console.error("[account:delete] failed to list submissions", { userId, error: submissionsError.message });
    return NextResponse.json({ error: "Failed to delete account" }, { status: 500 });
  }

  try {
    await deleteAudioObjects((submissions ?? []).map((row) => String(row.r2_object_key ?? "")));
  } catch (error) {
    console.error("[account:delete] failed to delete recordings", {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({ error: "Failed to delete account" }, { status: 500 });
  }

  const { error: deleteSubmissionsError } = await supabase.from("submissions").delete().eq("user_id", userId);
  if (deleteSubmissionsError) {
    console.error("[account:delete] failed to delete submissions", { userId, error: deleteSubmissionsError.message });
    return NextResponse.json({ error: "Failed to delete account" }, { status: 500 });
  }

  const { error: deleteUserError } = await supabase.auth.admin.deleteUser(userId);
  if (deleteUserError) {
    console.error("[account:delete] failed to delete auth user", { userId, error: deleteUserError.message });
    return NextResponse.json({ error: "Failed to delete account" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
