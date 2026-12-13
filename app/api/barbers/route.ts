import { connection } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { logSafeServerError } from "@/app/lib/server/safe-error-log";

export async function GET() {
  await connection();

  try {
    const barbers = await prisma.barber.findMany({
      where: {
        isActive: true,
        services: { some: { service: { is: { isActive: true } } } },
      },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });

    return Response.json(barbers, { status: 200 });
  } catch (error) {
    logSafeServerError("GET /api/barbers", error);

    return Response.json(
      { error: "Berberler alınırken bir sunucu hatası oluştu." },
      { status: 500 },
    );
  }
}
