import { revalidatePath } from "next/cache";
import { AdminAuthorizationError, requireAdmin } from "@/app/lib/auth/dal";
import { hasValidSameOrigin } from "@/app/lib/auth/request-security";
import { acquireOnlineBookingWriteLock } from "@/app/lib/booking/online-booking-lock";
import { parseBarberInput, readJsonBody } from "@/app/lib/admin/catalog-validation";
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
    const input = parseBarberInput(body.value);
    if (!input) return response({ error: "Berber adı veya aktiflik bilgisi geçersiz." }, 400);

    const barber = await prisma.$transaction(async (tx) => {
      await acquireOnlineBookingWriteLock(tx);
      return tx.barber.create({ data: input, select: { id: true, name: true, isActive: true } });
    });
    revalidatePath("/admin/berberler");
    revalidatePath("/api/barbers");
    revalidatePath("/randevu");
    return response({ barber }, 201);
  } catch (error) {
    if (error instanceof AdminAuthorizationError) return response({ error: "Bu işlem için admin oturumu gerekli." }, 401);
    console.error("POST /api/admin/barbers failed.");
    return response({ error: "Berber oluşturulurken bir sunucu hatası oluştu." }, 500);
  }
}
