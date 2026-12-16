import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const type = requestUrl.searchParams.get("type");
  const target = requestUrl.searchParams.get("target");
  const flow = requestUrl.searchParams.get("flow");
  const error = requestUrl.searchParams.get("error_description") ?? requestUrl.searchParams.get("error");
  const isMobileTarget = target === "mobile";
  const recoveryFlow = type === "recovery" || flow === "recovery";

  const redirectUrl = isMobileTarget
    ? new URL("tanuki://auth/callback")
    : new URL("/", requestUrl.origin);
  if (type) {
    redirectUrl.searchParams.set("type", type);
  }
  if (flow) {
    redirectUrl.searchParams.set("flow", flow);
  }
  if (recoveryFlow) {
    redirectUrl.searchParams.set("type", "recovery");
  }
  if (error) {
    redirectUrl.searchParams.set(isMobileTarget ? "error_description" : "auth_error", error);
  }

  const response = NextResponse.redirect(redirectUrl);

  if (!code) {
    return response;
  }

  if (isMobileTarget) {
    redirectUrl.searchParams.set("code", code);
    return NextResponse.redirect(redirectUrl);
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    redirectUrl.searchParams.set(
      isMobileTarget ? "error_description" : "auth_error",
      "Supabaseの公開環境変数が未設定です。",
    );
    return NextResponse.redirect(redirectUrl);
  }

  const cookieStore = await cookies();
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) {
    redirectUrl.searchParams.set(
      isMobileTarget ? "error_description" : "auth_error",
      exchangeError.message,
    );
    return NextResponse.redirect(redirectUrl);
  }

  return response;
}
