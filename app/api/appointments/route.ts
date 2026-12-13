import { prisma } from "@/app/lib/prisma";
import {
  hashBookingIdentifier,
  consumeBookingFormToken,
  recordBookingIpAttempt,
  resolveBookingClientIp,
  validateBookingFormToken,
} from "@/app/lib/booking/abuse-protection";
import { hasValidSameOrigin } from "@/app/lib/auth/request-security";
import {
  getBookingFormSessionFromCookie,
  isAllowedBookingContentType,
  isSameOriginFetchSite,
} from "@/app/lib/booking/abuse-utils";
import {
  getCustomerCooldownWindow,
  getNextCustomerBookingDate,
  normalizeCustomerNameForMatch,
} from "@/app/lib/booking/customer-cooldown";
import {
  acquireOnlineBookingReadLock,
} from "@/app/lib/booking/online-booking-lock";
import {
  isOnlineBookingEnabled,
  ONLINE_BOOKING_DISABLED_MESSAGE,
} from "@/app/lib/booking/online-booking-policy";
import {
  recordSecurityEvent,
  type SecurityEventAction,
  type SecurityEventType,
} from "@/app/lib/admin/security-event-writer";

const timeZone = "Europe/Istanbul";
const openingMinute = 8 * 60;
const closingMinute = 20 * 60;
const slotIntervalMinutes = 10;
const maxRequestBodyBytes = 8 * 1024;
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
    readonly status: 400 | 404 | 409 | 422 | 429 | 503,
    readonly securityEvent?: { eventType: SecurityEventType; action: SecurityEventAction },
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

function errorResponse(message: string, status: number, headers?: HeadersInit) {
  return Response.json({ error: message }, { status, headers });
}

async function suspiciousResponse(
  message: string,
  status: number,
  ip: string | null,
  eventType: SecurityEventType = "BOOKING_INVALID_REQUEST",
  action: SecurityEventAction = "booking_fields_rejected",
) {
  await recordSecurityEvent({ eventType, ip, action });
  return errorResponse(message, status);
}

export async function POST(request: Request) {
  const clientIp = resolveBookingClientIp(request);
  if (!clientIp) {
    return errorResponse("Randevu güvenlik kontrolü yapılandırılamadığı için istek işlenemiyor.", 503);
  }

  let ipAttemptAllowed: boolean;
  try {
    ipAttemptAllowed = await recordBookingIpAttempt(clientIp);
  } catch {
    console.error("POST /api/appointments IP rate limit check failed.");
    return errorResponse("Randevu güvenlik kontrolü şu anda kullanılamıyor.", 503);
  }
  if (!ipAttemptAllowed) {
    await recordSecurityEvent({
      eventType: "BOOKING_IP_LIMIT_EXCEEDED",
      ip: clientIp,
      action: "ip_rate_limit",
    });
    return errorResponse(
      "Bu ağdan bir saat içinde en fazla 3 randevu denemesi yapılabilir. Lütfen daha sonra tekrar deneyin.",
      429,
      { "Retry-After": "3600" },
    );
  }

  if (!hasValidSameOrigin(request)) {
    return suspiciousResponse("İstek kaynağı doğrulanamadı.", 403, clientIp, "BOOKING_INVALID_REQUEST", "request_body_rejected");
  }

  const fetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
  if (!isSameOriginFetchSite(fetchSite ?? null)) {
    return suspiciousResponse("İstek kaynağı doğrulanamadı.", 403, clientIp, "BOOKING_INVALID_REQUEST", "request_body_rejected");
  }

  if (!isAllowedBookingContentType(request.headers.get("content-type"))) {
    return suspiciousResponse("İstek application/json biçiminde olmalıdır.", 415, clientIp, "BOOKING_INVALID_REQUEST", "request_body_rejected");
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > maxRequestBodyBytes) {
    return suspiciousResponse("İstek boyutu izin verilen sınırı aşıyor.", 413, clientIp, "BOOKING_INVALID_REQUEST", "request_body_rejected");
  }

  let body: unknown;
  try {
    const bodyText = await request.text();
    if (Buffer.byteLength(bodyText, "utf8") > maxRequestBodyBytes) {
      return suspiciousResponse("İstek boyutu izin verilen sınırı aşıyor.", 413, clientIp, "BOOKING_INVALID_REQUEST", "request_body_rejected");
    }
    body = JSON.parse(bodyText) as unknown;
  } catch {
    return suspiciousResponse("İstek gövdesi geçerli JSON olmalıdır.", 400, clientIp, "BOOKING_INVALID_REQUEST", "request_body_rejected");
  }

  if (!isRecord(body)) return suspiciousResponse("İstek gövdesi bir JSON nesnesi olmalıdır.", 400, clientIp, "BOOKING_INVALID_REQUEST", "request_body_rejected");

  const honeypot = body.company_website;
  if (honeypot !== undefined && (typeof honeypot !== "string" || honeypot.trim())) {
    return suspiciousResponse("İstek doğrulanamadı. Lütfen formu yeniden gönderin.", 400, clientIp, "BOOKING_HONEYPOT_TRIGGERED", "honeypot");
  }

  const formSessionId = getBookingFormSessionFromCookie(request.headers.get("cookie"));
  let formTokenStatus: ReturnType<typeof validateBookingFormToken>;
  try {
    formTokenStatus = validateBookingFormToken(body.bookingFormToken, formSessionId);
  } catch {
    console.error("POST /api/appointments form token validation failed.");
    return errorResponse("Randevu güvenlik doğrulaması şu anda kullanılamıyor.", 503);
  }
  if (formTokenStatus === "too_fast") {
    return suspiciousResponse("Form çok hızlı gönderildi. Bilgilerinizi kontrol edip tekrar deneyin.", 422, clientIp, "BOOKING_FORM_TOO_FAST", "form_too_fast");
  }
  if (formTokenStatus !== "valid") {
    return suspiciousResponse("Randevu formu doğrulanamadı veya zaman aşımına uğradı. Sayfayı yenileyip tekrar deneyin.", 422, clientIp, "BOOKING_INVALID_REQUEST", "form_token_rejected");
  }

  const barberId = typeof body.barberId === "string" ? body.barberId.trim() : "";
  const serviceId = typeof body.serviceId === "string" ? body.serviceId.trim() : "";
  const dateValue = typeof body.date === "string" ? body.date.trim() : "";
  const startTime = typeof body.startTime === "string" ? body.startTime.trim() : "";
  const submittedName = typeof body.customerName === "string" ? normalizeCustomerName(body.customerName) : null;
  const submittedPhone = typeof body.customerPhone === "string" ? normalizeTurkishMobile(body.customerPhone.trim()) : null;

  if (!barberId || !serviceId || !dateValue || !startTime || !submittedName || !submittedPhone) {
    return suspiciousResponse(
      "barberId, serviceId, geçerli bir tarih ve saat, ad-soyad ve Türkiye cep telefonu zorunludur.",
      400,
      clientIp,
      "BOOKING_INVALID_REQUEST",
      "booking_fields_rejected",
    );
  }

  if (!isValidDateValue(dateValue)) {
    return suspiciousResponse("date, YYYY-MM-DD biçiminde geçerli bir tarih olmalıdır.", 400, clientIp);
  }

  const timeMatch = /^(\d{2}):(\d{2})$/.exec(startTime);
  if (!timeMatch) return suspiciousResponse("startTime, HH:mm biçiminde geçerli bir saat olmalıdır.", 400, clientIp);

  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  if (hour > 23 || minute > 59) {
    return suspiciousResponse("startTime, HH:mm biçiminde geçerli bir saat olmalıdır.", 400, clientIp);
  }

  const now = new Date();
  const today = formatDate(getZonedParts(now));
  if (dateValue < today || dateValue > addCalendarDays(today, 7)) {
    return suspiciousResponse("Yalnızca bugün ve sonraki 7 gün için randevu alınabilir.", 422, clientIp);
  }

  const startMinute = hour * 60 + minute;
  if (
    startMinute < openingMinute ||
    startMinute >= closingMinute ||
    minute % slotIntervalMinutes !== 0
  ) {
    return suspiciousResponse("Başlangıç saati 08:00–20:00 arasında ve 10 dakikalık aralıklarda olmalıdır.", 422, clientIp);
  }

  let tokenConsumption: Awaited<ReturnType<typeof consumeBookingFormToken>>;
  try {
    tokenConsumption = await consumeBookingFormToken(body.bookingFormToken, formSessionId);
  } catch {
    console.error("POST /api/appointments form token consumption failed.");
    return errorResponse("Randevu güvenlik doğrulaması şu anda kullanılamıyor.", 503);
  }
  if (tokenConsumption === "replayed") {
    return suspiciousResponse("Bu randevu formu daha önce gönderilmiş. Lütfen formu yeniden doğrulayın.", 422, clientIp, "BOOKING_INVALID_REQUEST", "form_token_rejected");
  }
  if (tokenConsumption !== "valid") {
    return suspiciousResponse("Randevu formu doğrulanamadı veya zaman aşımına uğradı. Lütfen tekrar deneyin.", 422, clientIp, "BOOKING_INVALID_REQUEST", "form_token_rejected");
  }

  try {
    const appointment = await prisma.$transaction(async (tx) => {
      await acquireOnlineBookingReadLock(tx);
      const bookingSetting = await tx.bookingSetting.findUnique({
        where: { id: "global" },
        select: { onlineBookingEnabled: true },
      });
      if (!isOnlineBookingEnabled(bookingSetting)) {
        throw new RequestError(ONLINE_BOOKING_DISABLED_MESSAGE, 503);
      }

      const bookingInstant = new Date();
      const phoneLock = hashBookingIdentifier("phone-lock", submittedPhone);
      await tx.$queryRaw`SELECT 1::int AS locked WHERE pg_advisory_xact_lock(hashtextextended(${`booking-phone:${phoneLock}`}, 0)) IS NOT NULL`;

      const oneHourAgo = new Date(bookingInstant.getTime() - 60 * 60 * 1000);
      const recentSuccessfulAppointments = await tx.appointment.count({
        where: {
          customer: { is: { phone: submittedPhone } },
          createdAt: { gte: oneHourAgo },
        },
      });
      if (recentSuccessfulAppointments >= 2) {
        throw new RequestError(
          "Bu telefon numarasıyla bir saat içinde en fazla 2 başarılı randevu oluşturulabilir.",
          429,
          { eventType: "BOOKING_REPEAT_PHONE_BLOCKED", action: "phone_hourly_limit" },
        );
      }

      const futureActiveAppointments = await tx.appointment.count({
        where: {
          customer: { is: { phone: submittedPhone } },
          status: "BOOKED",
          startAt: { gt: bookingInstant },
        },
      });
      if (futureActiveAppointments >= 3) {
        throw new RequestError(
          "Bu telefon numarasıyla en fazla 3 gelecek aktif randevu bulunabilir.",
          429,
          { eventType: "BOOKING_REPEAT_PHONE_BLOCKED", action: "phone_active_limit" },
        );
      }

      const barber = await tx.barber.findFirst({
        where: { id: barberId, isActive: true },
        select: { id: true, name: true },
      });
      if (!barber) throw new RequestError("Berber bulunamadı veya aktif değil.", 404);

      const service = await tx.service.findFirst({
        where: { id: serviceId, isActive: true },
        select: { id: true, name: true, durationMinutes: true, price: true },
      });
      if (!service) throw new RequestError("Hizmet bulunamadı veya aktif değil.", 404);
      const assignment = await tx.barberService.findUnique({
        where: { barberId_serviceId: { barberId, serviceId } },
        select: { barberId: true },
      });
      if (!assignment) throw new RequestError("Bu berber seçilen hizmeti sunmuyor.", 404);
      if (!Number.isInteger(service.durationMinutes) || service.durationMinutes <= 0 || service.price < 0) {
        throw new Error("Active service has invalid price or duration.");
      }

      const cooldownWindow = getCustomerCooldownWindow(dateValue);
      const samePhoneAppointments = await tx.appointment.findMany({
        where: {
          customer: { is: { phone: submittedPhone } },
          status: { in: ["BOOKED", "COMPLETED"] },
          startAt: {
            gte: localTimeToInstant(cooldownWindow.startDate, 0, 0),
            lt: localTimeToInstant(cooldownWindow.endDateExclusive, 0, 0),
          },
        },
        select: { customerName: true, startAt: true },
      });
      const matchingCustomerAppointments = samePhoneAppointments.filter(
        (existing) => normalizeCustomerNameForMatch(existing.customerName)
          === normalizeCustomerNameForMatch(submittedName),
      );
      if (matchingCustomerAppointments.length > 0) {
        const nextAllowedDate = matchingCustomerAppointments
          .map((existing) => getNextCustomerBookingDate(formatDate(getZonedParts(existing.startAt))))
          .sort()
          .at(-1);
        if (nextAllowedDate) {
          throw new RequestError(
            `Aynı ad ve telefon numarasıyla en erken ${nextAllowedDate} tarihinden itibaren yeni randevu alabilirsiniz.`,
            429,
            { eventType: "BOOKING_REPEAT_PHONE_BLOCKED", action: "phone_name_cooldown" },
          );
        }
      }

      const startAt = localTimeToInstant(dateValue, hour, minute);
      const endMinute = startMinute + service.durationMinutes;
      const closingAt = localTimeToInstant(dateValue, 20, 0);
      const endAt = new Date(startAt.getTime() + service.durationMinutes * 60_000);

      if (endMinute > closingMinute || endAt > closingAt) {
        throw new RequestError("Hizmet bitiş saati 20:00'ı geçemez.", 422);
      }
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
          barberName: barber.name,
          serviceName: service.name,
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
          barberName: true,
          serviceName: true,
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
    if (error instanceof RequestError) {
      if (error.securityEvent) {
        await recordSecurityEvent({ ...error.securityEvent, ip: clientIp });
      }
      return errorResponse(error.message, error.status);
    }
    if (isOverlapConstraintError(error)) {
      return errorResponse("Seçilen saat artık müsait değil. Lütfen başka bir saat seçin.", 409);
    }

    console.error("POST /api/appointments failed.");
    return errorResponse("Randevu oluşturulurken bir sunucu hatası oluştu.", 500);
  }
}
