import { revalidatePath } from "next/cache";
import { AdminAuthorizationError, requireAdmin } from "@/app/lib/auth/dal";
import { hasValidSameOrigin } from "@/app/lib/auth/request-security";
import { prisma } from "@/app/lib/prisma";

function jsonResponse(body: unknown, status: number): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ appointmentId: string }> },
): Promise<Response> {
  if (!hasValidSameOrigin(request)) {
    return jsonResponse({ error: "İstek kaynağı doğrulanamadı." }, 403);
  }

  try {
    await requireAdmin();
    const { appointmentId } = await params;
    if (!appointmentId || appointmentId.length > 191) {
      return jsonResponse({ error: "Geçersiz randevu kimliği." }, 400);
    }

    const now = new Date();
    const result = await prisma.appointment.updateMany({
      where: {
        id: appointmentId,
        status: "BOOKED",
        endAt: { gt: now },
      },
      data: { status: "CANCELLED" },
    });

    if (result.count === 0) {
      const appointment = await prisma.appointment.findUnique({
        where: { id: appointmentId },
        select: { status: true, endAt: true },
      });

      if (!appointment) return jsonResponse({ error: "Randevu bulunamadı." }, 404);
      if (appointment.status === "CANCELLED") {
        return jsonResponse({ error: "Randevu zaten iptal edilmiş." }, 409);
      }
      if (appointment.status === "NO_SHOW") {
        return jsonResponse({ error: "'Gelmedi' olarak işaretlenmiş randevu iptal edilemez." }, 409);
      }
      if (appointment.status === "COMPLETED") {
        return jsonResponse({ error: "Tamamlanmış randevu iptal edilemez." }, 409);
      }
      return jsonResponse({ error: "Tamamlanmış randevu iptal edilemez." }, 409);
    }

    revalidatePath("/admin");
    revalidatePath("/admin/randevular");
    return jsonResponse({ success: true }, 200);
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      return jsonResponse({ error: "Bu işlem için admin oturumu gerekli." }, 401);
    }

    console.error("POST /api/admin/appointments/[appointmentId]/cancel failed.");
    return jsonResponse({ error: "Randevu iptal edilirken bir sunucu hatası oluştu." }, 500);
  }
}
