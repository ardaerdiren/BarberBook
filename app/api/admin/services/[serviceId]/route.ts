import { revalidatePath } from "next/cache";
import { AdminAuthorizationError, requireAdmin } from "@/app/lib/auth/dal";
import { hasValidSameOrigin } from "@/app/lib/auth/request-security";
import { acquireOnlineBookingWriteLock } from "@/app/lib/booking/online-booking-lock";
import { parseServicePatch, readJsonBody } from "@/app/lib/admin/catalog-validation";
import { prisma } from "@/app/lib/prisma";

function response(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function isNotFound(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2025";
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ serviceId: string }> },
): Promise<Response> {
  if (!hasValidSameOrigin(request)) return response({ error: "İstek kaynağı doğrulanamadı." }, 403);
  try {
    await requireAdmin();
    const { serviceId } = await params;
    if (!serviceId || serviceId.length > 191) return response({ error: "Geçersiz hizmet kimliği." }, 400);
    const body = await readJsonBody(request);
    if (!body.ok) return response({ error: body.error }, body.status);
    const input = parseServicePatch(body.value);
    if (!input) return response({ error: "Hizmet bilgileri geçersiz." }, 400);

    const service = await prisma.$transaction(async (tx) => {
      await acquireOnlineBookingWriteLock(tx);
      return tx.service.update({
        where: { id: serviceId },
        data: input,
        select: { id: true, name: true, price: true, durationMinutes: true, isActive: true },
      });
    });
    revalidatePath("/admin/hizmetler");
    revalidatePath("/api/services");
    revalidatePath("/api/barbers");
    revalidatePath("/randevu");
    return response({ service }, 200);
  } catch (error) {
    if (error instanceof AdminAuthorizationError) return response({ error: "Bu işlem için admin oturumu gerekli." }, 401);
    if (isNotFound(error)) return response({ error: "Hizmet bulunamadı." }, 404);
    console.error("PATCH /api/admin/services/[serviceId] failed.");
    return response({ error: "Hizmet güncellenirken bir sunucu hatası oluştu." }, 500);
  }
}
