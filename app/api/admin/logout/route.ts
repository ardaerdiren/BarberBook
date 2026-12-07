import { cookies } from "next/headers";
import {
  ADMIN_SESSION_COOKIE_NAME,
  clearAdminSessionCookie,
  endAdminSession,
} from "@/app/lib/auth/session";
import { hasValidSameOrigin } from "@/app/lib/auth/request-security";

function jsonResponse(body: unknown, status: number): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request): Promise<Response> {
  if (!hasValidSameOrigin(request)) {
    return jsonResponse({ error: "İstek kaynağı doğrulanamadı." }, 403);
  }

  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value;
    await endAdminSession(token);
    return jsonResponse({ success: true }, 200);
  } catch {
    await clearAdminSessionCookie().catch(() => undefined);
    console.error("POST /api/admin/logout failed.");
    return jsonResponse({ error: "Çıkış sırasında bir sunucu hatası oluştu." }, 500);
  }
}
