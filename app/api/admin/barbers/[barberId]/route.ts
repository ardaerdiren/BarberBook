import { revalidatePath } from "next/cache";
import { AdminAuthorizationError, requireAdmin } from "@/app/lib/auth/dal";
import { hasValidSameOrigin } from "@/app/lib/auth/request-security";
import { acquireOnlineBookingWriteLock } from "@/app/lib/booking/online-booking-lock";
import { parseBarberPatch, parseServiceIds, readJsonBody } from "@/app/lib/admin/catalog-validation";
import { prisma } from "@/app/lib/prisma";

function response(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function isNotFound(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2025";
}

export async function PATCH(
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
    if (typeof body.value !== "object" || body.value === null || Array.isArray(body.value)) {
      return response({ error: "Berber bilgileri geçersiz." }, 400);
    }
    const record = body.value as Record<string, unknown>;
    if (Object.keys(record).some((key) => !["name", "isActive", "serviceIds"].includes(key))) {
      return response({ error: "Berber bilgileri geçersiz." }, 400);
    }
    const serviceIdsProvided = "serviceIds" in record;
    const parsedServiceIds = serviceIdsProvided ? parseServiceIds({ serviceIds: record.serviceIds }) : undefined;
    if (serviceIdsProvided && !parsedServiceIds) return response({ error: "Hizmet atama listesi geçersiz." }, 400);
    const serviceIds = parsedServiceIds ?? [];
    const barberFields = Object.fromEntries(Object.entries(record).filter(([key]) => key !== "serviceIds"));
    const input = Object.keys(barberFields).length ? parseBarberPatch(barberFields) : {};
    if (!input || (!Object.keys(input).length && !serviceIdsProvided)) {
      return response({ error: "Berber bilgileri geçersiz." }, 400);
    }

    const result = await prisma.$transaction(async (tx) => {
      await acquireOnlineBookingWriteLock(tx);
      const current = await tx.barber.findUnique({ where: { id: barberId }, select: { id: true } });
      if (!current) return null;
      if (serviceIdsProvided && serviceIds.length > 0) {
        const serviceCount = await tx.service.count({ where: { id: { in: serviceIds } } });
        if (serviceCount !== serviceIds.length) return { missingService: true as const };
      }
      const barber = Object.keys(input).length
        ? await tx.barber.update({ where: { id: barberId }, data: input, select: { id: true, name: true, isActive: true } })
        : await tx.barber.findUniqueOrThrow({ where: { id: barberId }, select: { id: true, name: true, isActive: true } });
      if (serviceIdsProvided) {
        const existing = await tx.barberService.findMany({ where: { barberId }, select: { serviceId: true } });
        const existingIds = new Set(existing.map(({ serviceId }) => serviceId));
        const requestedIds = new Set(serviceIds);
        const toRemove = [...existingIds].filter((serviceId) => !requestedIds.has(serviceId));
        const toAdd = serviceIds.filter((serviceId) => !existingIds.has(serviceId));
        if (toRemove.length) await tx.barberService.deleteMany({ where: { barberId, serviceId: { in: toRemove } } });
        if (toAdd.length) await tx.barberService.createMany({ data: toAdd.map((serviceId) => ({ barberId, serviceId })), skipDuplicates: true });
      }
      const assignments = await tx.barberService.findMany({
        where: { barberId },
        orderBy: { service: { name: "asc" } },
        select: { serviceId: true, service: { select: { name: true, isActive: true } } },
      });
      return { barber, assignments };
    });
    if (!result) return response({ error: "Berber bulunamadı." }, 404);
    if ("missingService" in result) return response({ error: "Hizmetlerden biri bulunamadı." }, 404);
    revalidatePath("/admin/berberler");
    revalidatePath("/api/barbers");
    revalidatePath("/randevu");
    return response(result, 200);
  } catch (error) {
    if (error instanceof AdminAuthorizationError) return response({ error: "Bu işlem için admin oturumu gerekli." }, 401);
    if (isNotFound(error)) return response({ error: "Berber bulunamadı." }, 404);
    console.error("PATCH /api/admin/barbers/[barberId] failed.");
    return response({ error: "Berber güncellenirken bir sunucu hatası oluştu." }, 500);
  }
}
