import { revalidatePath } from "next/cache";
import { AdminAuthorizationError, requireAdmin } from "@/app/lib/auth/dal";
import { hasValidSameOrigin } from "@/app/lib/auth/request-security";
import { acquireOnlineBookingWriteLock } from "@/app/lib/booking/online-booking-lock";
import { isOnlineBookingChangeBody } from "@/app/lib/booking/online-booking-policy";
import { prisma } from "@/app/lib/prisma";

const MAX_BODY_BYTES = 1024;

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
    await requireAdmin();

    const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    if (contentType !== "application/json") {
      return jsonResponse({ error: "İstek JSON biçiminde olmalıdır." }, 415);
    }

    const contentLength = request.headers.get("content-length");
    if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
      return jsonResponse({ error: "İstek boyutu izin verilen sınırı aşıyor." }, 413);
    }

    let body: unknown;
    try {
      const text = await request.text();
      if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
        return jsonResponse({ error: "İstek boyutu izin verilen sınırı aşıyor." }, 413);
      }
      body = JSON.parse(text) as unknown;
    } catch {
      return jsonResponse({ error: "Geçerli bir JSON gövdesi gönderilmelidir." }, 400);
    }

    if (!isOnlineBookingChangeBody(body)) {
      return jsonResponse({ error: "Online randevu ayarı geçerli bir açık/kapalı değeri olmalıdır." }, 400);
    }

    const setting = await prisma.$transaction(async (tx) => {
      await acquireOnlineBookingWriteLock(tx);
      const existing = await tx.bookingSetting.findUnique({
        where: { id: "global" },
        select: { id: true },
      });
      if (!existing) return null;

      return tx.bookingSetting.update({
        where: { id: existing.id },
        data: { onlineBookingEnabled: body.onlineBookingEnabled },
        select: { onlineBookingEnabled: true, updatedAt: true },
      });
    });

    if (!setting) {
      return jsonResponse({ error: "Online randevu ayarı bulunamadı. Veritabanı migration durumunu kontrol edin." }, 503);
    }

    revalidatePath("/admin/randevular");
    return jsonResponse({ onlineBookingEnabled: setting.onlineBookingEnabled }, 200);
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      return jsonResponse({ error: "Bu işlem için admin oturumu gerekli." }, 401);
    }

    console.error("POST /api/admin/booking-settings failed.");
    return jsonResponse({ error: "Online randevu ayarı güncellenirken bir sunucu hatası oluştu." }, 500);
  }
}
