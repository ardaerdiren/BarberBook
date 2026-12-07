import { unstable_rethrow } from "next/navigation";
import {
  AdminAuthorizationError,
  requireAdmin,
} from "@/app/lib/auth/dal";

function jsonResponse(body: unknown, status: number): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(): Promise<Response> {
  try {
    const admin = await requireAdmin();
    return jsonResponse({ admin: { id: admin.id, username: admin.username } }, 200);
  } catch (error) {
    unstable_rethrow(error);

    if (error instanceof AdminAuthorizationError) {
      return jsonResponse({ error: "Admin oturumu geçersiz veya sona ermiş." }, 401);
    }

    console.error("GET /api/admin/session failed.");
    return jsonResponse({ error: "Oturum kontrol edilirken bir sunucu hatası oluştu." }, 500);
  }
}
