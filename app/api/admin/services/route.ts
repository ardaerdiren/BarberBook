import { revalidatePath } from "next/cache";
import { AdminAuthorizationError, requireAdmin } from "@/app/lib/auth/dal";
import { hasValidSameOrigin } from "@/app/lib/auth/request-security";
import { acquireOnlineBookingWriteLock } from "@/app/lib/booking/online-booking-lock";
import { parseServiceInput, readJsonBody } from "@/app/lib/admin/catalog-validation";
import { prisma } from "@/app/lib/prisma";

function response(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request): Promise<Response> {
  if (!hasValidSameOrigin(request)) return response({ error: "İstek kaynağı doğrulanamadı." }, 403);
  try {
    await requireAdmin();
    const body = await readJsonBody(request);
    if (!body.ok) return response({ error: body.error }, body.status);
    const input = parseServiceInput(body.value);
    if (!input) return response({ error: "Hizmet adı, fiyatı, süresi veya aktiflik bilgisi geçersiz." }, 400);

    const service = await prisma.$transaction(async (tx) => {
      await acquireOnlineBookingWriteLock(tx);
      return tx.service.create({
        data: input,
        select: { id: true, name: true, price: true, durationMinutes: true, isActive: true },
      });
    });
    revalidatePath("/admin/hizmetler");
    revalidatePath("/api/services");
    revalidatePath("/randevu");
    return response({ service }, 201);
  } catch (error) {
    if (error instanceof AdminAuthorizationError) return response({ error: "Bu işlem için admin oturumu gerekli." }, 401);
    console.error("POST /api/admin/services failed.");
    return response({ error: "Hizmet oluşturulurken bir sunucu hatası oluştu." }, 500);
  }
}
