import { revalidatePath } from "next/cache";
import { AdminAuthorizationError, requireAdmin } from "@/app/lib/auth/dal";
import { hasValidSameOrigin } from "@/app/lib/auth/request-security";
import { acquireOnlineBookingWriteLock } from "@/app/lib/booking/online-booking-lock";
import { parseServiceIds, readJsonBody } from "@/app/lib/admin/catalog-validation";
import { prisma } from "@/app/lib/prisma";

function response(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ barberId: string }> },
): Promise<Response> {
  if (!hasValidSameOrigin(request)) return response({ error: "İstek kaynağı doğrulanamadı." }, 403);
  try {
    await requireAdmin();
    const { barberId } = await params;
    if (!barberId || barberId.length > 191) return response({ error: "Geçersiz berber kimliği." }, 400);
    const body = await readJsonBody(request);
    if (!body.ok) return response({ error: body.error }, body.status);
    const serviceIds = parseServiceIds(body.value);
    if (!serviceIds) return response({ error: "Hizmet atama listesi geçersiz." }, 400);

    const assignments = await prisma.$transaction(async (tx) => {
      await acquireOnlineBookingWriteLock(tx);
      const barber = await tx.barber.findUnique({ where: { id: barberId }, select: { id: true } });
      if (!barber) return null;
      if (serviceIds.length > 0) {
        const serviceCount = await tx.service.count({ where: { id: { in: serviceIds } } });
        if (serviceCount !== serviceIds.length) return { missingService: true as const };
      }

      const existing = await tx.barberService.findMany({ where: { barberId }, select: { serviceId: true } });
      const existingIds = new Set(existing.map(({ serviceId }) => serviceId));
      const requestedIds = new Set(serviceIds);
      const toRemove = [...existingIds].filter((serviceId) => !requestedIds.has(serviceId));
      const toAdd = serviceIds.filter((serviceId) => !existingIds.has(serviceId));
      if (toRemove.length) {
        await tx.barberService.deleteMany({ where: { barberId, serviceId: { in: toRemove } } });
      }
      if (toAdd.length) {
        await tx.barberService.createMany({ data: toAdd.map((serviceId) => ({ barberId, serviceId })), skipDuplicates: true });
      }
      return tx.barberService.findMany({
        where: { barberId },
        orderBy: { service: { name: "asc" } },
        select: { serviceId: true, service: { select: { name: true, isActive: true } } },
      });
    });

    if (!assignments) return response({ error: "Berber bulunamadı." }, 404);
    if ("missingService" in assignments) return response({ error: "Hizmetlerden biri bulunamadı." }, 404);
    revalidatePath("/admin/berberler");
    revalidatePath("/api/barbers");
    revalidatePath("/api/services");
    revalidatePath("/randevu");
    return response({ assignments }, 200);
  } catch (error) {
    if (error instanceof AdminAuthorizationError) return response({ error: "Bu işlem için admin oturumu gerekli." }, 401);
    console.error("PUT /api/admin/barbers/[barberId]/services failed.");
    return response({ error: "Berber hizmetleri güncellenirken bir sunucu hatası oluştu." }, 500);
  }
}
