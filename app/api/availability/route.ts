import { prisma } from "@/app/lib/prisma";
import { logSafeServerError } from "@/app/lib/server/safe-error-log";

const timeZone = "Europe/Istanbul";
const openingMinute = 8 * 60;
const closingMinute = 20 * 60;
const slotIntervalMinutes = 10;

const zonedDateTimeFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function getZonedParts(instant: Date): ZonedParts {
  const values = Object.fromEntries(
    zonedDateTimeFormatter.formatToParts(instant).map(({ type, value }) => [type, value]),
  );

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

function formatDate({ year, month, day }: Pick<ZonedParts, "year" | "month" | "day">) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isValidDateValue(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;

  const [, yearValue, monthValue, dayValue] = match;
  const year = Number(yearValue);
  const month = Number(monthValue);
  const day = Number(dayValue);
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31) return false;

  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

function addCalendarDays(dateValue: string, days: number) {
  const [year, month, day] = dateValue.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function localTimeToInstant(dateValue: string, hour: number, minute: number) {
  const [year, month, day] = dateValue.split("-").map(Number);
  const targetWallTime = Date.UTC(year, month - 1, day, hour, minute);
  let instant = targetWallTime;

  // Resolve the IANA zone offset instead of assuming a fixed UTC offset.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const zoned = getZonedParts(new Date(instant));
    const representedAsUtc = Date.UTC(
      zoned.year,
      zoned.month - 1,
      zoned.day,
      zoned.hour,
      zoned.minute,
      zoned.second,
    );
    const adjustedInstant = targetWallTime - (representedAsUtc - instant);
    if (adjustedInstant === instant) break;
    instant = adjustedInstant;
  }

  return new Date(instant);
}

function formatClock(minutesFromMidnight: number) {
  const hour = Math.floor(minutesFromMidnight / 60);
  const minute = minutesFromMidnight % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function errorResponse(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const barberId = searchParams.get("barberId")?.trim();
  const serviceId = searchParams.get("serviceId")?.trim();
  const dateValue = searchParams.get("date")?.trim();

  if (!barberId || !serviceId || !dateValue) {
    return errorResponse("barberId, serviceId ve date parametreleri zorunludur.", 400);
  }

  if (!isValidDateValue(dateValue)) {
    return errorResponse("date, YYYY-MM-DD biçiminde geçerli bir tarih olmalıdır.", 400);
  }

  const now = new Date();
  const today = formatDate(getZonedParts(now));
  if (dateValue < today || dateValue > addCalendarDays(today, 7)) {
    return errorResponse("Yalnızca bugün ve sonraki 7 gün için randevu alınabilir.", 422);
  }

  try {
    const [barber, service, assignment] = await Promise.all([
      prisma.barber.findFirst({
        where: { id: barberId, isActive: true },
        select: { id: true },
      }),
      prisma.service.findFirst({
        where: { id: serviceId, isActive: true },
        select: { id: true, durationMinutes: true },
      }),
      prisma.barberService.findUnique({
        where: { barberId_serviceId: { barberId, serviceId } },
        select: { barberId: true },
      }),
    ]);

    if (!barber) return errorResponse("Berber bulunamadı veya aktif değil.", 404);
    if (!service) return errorResponse("Hizmet bulunamadı veya aktif değil.", 404);
    if (!assignment) return errorResponse("Bu berber seçilen hizmeti sunmuyor.", 404);
    if (!Number.isInteger(service.durationMinutes) || service.durationMinutes <= 0) {
      console.error("GET /api/availability found invalid service duration metadata.");
      return errorResponse("Hizmet süresi kullanılamıyor.", 500);
    }

    const openingAt = localTimeToInstant(dateValue, 8, 0);
    const closingAt = localTimeToInstant(dateValue, 20, 0);
    const bookedAppointments = await prisma.appointment.findMany({
      where: {
        barberId,
        status: "BOOKED",
        startAt: { lt: closingAt },
        endAt: { gt: openingAt },
      },
      select: { startAt: true, endAt: true },
    });

    const availabilityNow = new Date();
    const slots: Array<{ start: string; end: string }> = [];

    for (
      let startMinute = openingMinute;
      startMinute + service.durationMinutes <= closingMinute;
      startMinute += slotIntervalMinutes
    ) {
      const endMinute = startMinute + service.durationMinutes;
      const start = formatClock(startMinute);
      const end = formatClock(endMinute);
      const startAt = localTimeToInstant(dateValue, Math.floor(startMinute / 60), startMinute % 60);
      const endAt = localTimeToInstant(dateValue, Math.floor(endMinute / 60), endMinute % 60);

      if (dateValue === today && startAt < availabilityNow) continue;

      const overlapsBookedAppointment = bookedAppointments.some(
        (appointment) => startAt < appointment.endAt && endAt > appointment.startAt,
      );
      if (!overlapsBookedAppointment) slots.push({ start, end });
    }

    return Response.json(
      {
        barberId: barber.id,
        serviceId: service.id,
        date: dateValue,
        timeZone,
        durationMinutes: service.durationMinutes,
        openingHours: { start: "08:00", end: "20:00" },
        intervalMinutes: slotIntervalMinutes,
        slots,
      },
      { status: 200 },
    );
  } catch (error) {
    logSafeServerError("GET /api/availability", error);
    return errorResponse("Müsait saatler hesaplanırken bir sunucu hatası oluştu.", 500);
  }
}
