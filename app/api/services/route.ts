import { prisma } from "@/app/lib/prisma";
import { logSafeServerError } from "@/app/lib/server/safe-error-log";

export async function GET(request: Request) {
  const barberId = new URL(request.url).searchParams.get("barberId")?.trim();
  if (!barberId || barberId.length > 191) {
    return Response.json({ error: "Geçerli bir barberId parametresi zorunludur." }, { status: 400 });
  }

  try {
    const barber = await prisma.barber.findFirst({
      where: { id: barberId, isActive: true },
      select: { id: true },
    });
    if (!barber) return Response.json({ error: "Berber bulunamadı veya aktif değil." }, { status: 404 });

    const services = await prisma.service.findMany({
      where: {
        isActive: true,
        barbers: { some: { barberId } },
      },
      select: { id: true, name: true, durationMinutes: true, price: true },
      orderBy: { name: "asc" },
    });

    return Response.json(services, { status: 200 });
  } catch (error) {
    logSafeServerError("GET /api/services", error);

    return Response.json(
      { error: "Hizmetler alınırken bir sunucu hatası oluştu." },
      { status: 500 },
    );
  }
}
