import { prisma } from "@/app/lib/prisma";

const timeZone = "Europe/Istanbul";
const openingMinute = 8 * 60;
const closingMinute = 20 * 60;
const slotIntervalMinutes = 10;
const overlapConstraint = "Appointment_no_overlapping_booked_per_barber";

type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

class RequestError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 | 422,
  ) {
    super(message);
  }
}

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeCustomerName(value: string) {
  const normalized = value.normalize("NFC").trim().replace(/\s+/gu, " ");
  if (normalized.length < 3 || normalized.length > 100) return null;

  const nameParts = normalized.split(" ");
  const validNamePart = /^[\p{L}\p{M}]+(?:[’'-][\p{L}\p{M}]+)*$/u;
  if (nameParts.length < 2 || nameParts.some((part) => !validNamePart.test(part))) return null;

  return normalized;
}

function normalizeTurkishMobile(value: string) {
  if (!/^[\d+().\s-]+$/.test(value)) return null;

  const digits = value.replace(/\D/g, "");
  let nationalNumber = digits;

  if (digits.length === 12 && digits.startsWith("90")) nationalNumber = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) nationalNumber = digits.slice(1);

  if (!/^5\d{9}$/.test(nationalNumber)) return null;
  return `+90${nationalNumber}`;
}

function isOverlapConstraintError(error: unknown) {
  let current: unknown = error;
  const visited = new Set<object>();

  for (let depth = 0; depth < 6 && isRecord(current) && !visited.has(current); depth += 1) {
    visited.add(current);
    if (
      current.code === "23P01" ||
      current.originalCode === "23P01" ||
      (isRecord(current.meta) && current.meta.code === "23P01")
    ) {
      return true;
    }

    const details = [
      typeof current.message === "string" ? current.message : "",
      isRecord(current.meta) ? JSON.stringify(current.meta) : "",
    ].join(" ").toLowerCase();
    if (details.includes(overlapConstraint.toLowerCase())) return true;

    current = current.cause;
  }

  return false;
}

function errorResponse(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("İstek gövdesi geçerli JSON olmalıdır.", 400);
  }

  if (!isRecord(body)) return errorResponse("İstek gövdesi bir JSON nesnesi olmalıdır.", 400);

  const barberId = typeof body.barberId === "string" ? body.barberId.trim() : "";
  const serviceId = typeof body.serviceId === "string" ? body.serviceId.trim() : "";
  const dateValue = typeof body.date === "string" ? body.date.trim() : "";
  const startTime = typeof body.startTime === "string" ? body.startTime.trim() : "";
  const submittedName = typeof body.customerName === "string" ? normalizeCustomerName(body.customerName) : null;
  const submittedPhone = typeof body.customerPhone === "string" ? normalizeTurkishMobile(body.customerPhone.trim()) : null;

  if (!barberId || !serviceId || !dateValue || !startTime || !submittedName || !submittedPhone) {
    return errorResponse(
      "barberId, serviceId, geçerli bir tarih ve saat, ad-soyad ve Türkiye cep telefonu zorunludur.",
      400,
    );
  }

  if (!isValidDateValue(dateValue)) {
    return errorResponse("date, YYYY-MM-DD biçiminde geçerli bir tarih olmalıdır.", 400);
  }

  const timeMatch = /^(\d{2}):(\d{2})$/.exec(startTime);
  if (!timeMatch) return errorResponse("startTime, HH:mm biçiminde geçerli bir saat olmalıdır.", 400);

  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  if (hour > 23 || minute > 59) {
    return errorResponse("startTime, HH:mm biçiminde geçerli bir saat olmalıdır.", 400);
  }

  const now = new Date();
  const today = formatDate(getZonedParts(now));
  if (dateValue < today || dateValue > addCalendarDays(today, 7)) {
    return errorResponse("Yalnızca bugün ve sonraki 7 gün için randevu alınabilir.", 422);
  }

  const startMinute = hour * 60 + minute;
  if (
    startMinute < openingMinute ||
    startMinute >= closingMinute ||
    minute % slotIntervalMinutes !== 0
  ) {
    return errorResponse("Başlangıç saati 08:00–20:00 arasında ve 10 dakikalık aralıklarda olmalıdır.", 422);
  }

  try {
    const appointment = await prisma.$transaction(async (tx) => {
      const barber = await tx.barber.findFirst({
        where: { id: barberId, isActive: true },
        select: { id: true },
      });
      if (!barber) throw new RequestError("Berber bulunamadı veya aktif değil.", 404);

      const service = await tx.service.findFirst({
        where: { id: serviceId, isActive: true },
        select: { id: true, durationMinutes: true, price: true },
      });
      if (!service) throw new RequestError("Hizmet bulunamadı veya aktif değil.", 404);
      if (!Number.isInteger(service.durationMinutes) || service.durationMinutes <= 0 || service.price < 0) {
        throw new Error("Active service has invalid price or duration.");
      }

      const startAt = localTimeToInstant(dateValue, hour, minute);
      const endMinute = startMinute + service.durationMinutes;
      const closingAt = localTimeToInstant(dateValue, 20, 0);
      const endAt = new Date(startAt.getTime() + service.durationMinutes * 60_000);

      if (endMinute > closingMinute || endAt > closingAt) {
        throw new RequestError("Hizmet bitiş saati 20:00'ı geçemez.", 422);
      }
      const bookingInstant = new Date();
      if (dateValue === formatDate(getZonedParts(bookingInstant)) && startAt <= bookingInstant) {
        throw new RequestError("Bugün için geçmiş bir saate randevu oluşturulamaz.", 422);
      }

      const overlappingAppointment = await tx.appointment.findFirst({
        where: {
          barberId: barber.id,
          status: "BOOKED",
          startAt: { lt: endAt },
          endAt: { gt: startAt },
        },
        select: { id: true },
      });
      if (overlappingAppointment) {
        throw new RequestError("Seçilen saat artık müsait değil. Lütfen başka bir saat seçin.", 409);
      }

      const customer = await tx.customer.upsert({
        where: { phone: submittedPhone },
        update: {},
        create: { fullName: submittedName, phone: submittedPhone },
        select: { id: true },
      });

      return tx.appointment.create({
        data: {
          barberId: barber.id,
          serviceId: service.id,
          customerId: customer.id,
          customerName: submittedName,
          startAt,
          endAt,
          price: service.price,
          durationMinutes: service.durationMinutes,
        },
        select: {
          id: true,
          barberId: true,
          serviceId: true,
          customerName: true,
          startAt: true,
          endAt: true,
          durationMinutes: true,
          price: true,
          status: true,
        },
      });
    });

    return Response.json(
      {
        appointment: {
          ...appointment,
          startAt: appointment.startAt.toISOString(),
          endAt: appointment.endAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof RequestError) return errorResponse(error.message, error.status);
    if (isOverlapConstraintError(error)) {
      return errorResponse("Seçilen saat artık müsait değil. Lütfen başka bir saat seçin.", 409);
    }

    console.error("POST /api/appointments failed:", error);
    return errorResponse("Randevu oluşturulurken bir sunucu hatası oluştu.", 500);
  }
}
