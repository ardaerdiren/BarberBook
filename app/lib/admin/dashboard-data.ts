import "server-only";

import { connection } from "next/server";
import { prisma } from "@/app/lib/prisma";

const timeZone = "Europe/Istanbul";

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
    zonedDateTimeFormatter
      .formatToParts(instant)
      .map(({ type, value }) => [type, value]),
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

function formatCalendarDate({ year, month, day }: Pick<ZonedParts, "year" | "month" | "day">): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addCalendarDays(dateValue: string, days: number): string {
  const [year, month, day] = dateValue.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function localMidnightToInstant(dateValue: string): Date {
  const [year, month, day] = dateValue.split("-").map(Number);
  const targetWallTime = Date.UTC(year, month - 1, day);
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

export async function getAdminDashboardData() {
  await connection();

  const now = new Date();
  const today = formatCalendarDate(getZonedParts(now));
  const tomorrow = addCalendarDays(today, 1);
  const todayStart = localMidnightToInstant(today);
  const tomorrowStart = localMidnightToInstant(tomorrow);

  const [todayAppointments, activeAppointments, cancelledAppointments, recentAppointments] =
    await Promise.all([
      prisma.appointment.count({
        where: {
          status: { in: ["BOOKED", "COMPLETED"] },
          startAt: { gte: todayStart, lt: tomorrowStart },
        },
      }),
      prisma.appointment.count({
        where: {
          status: "BOOKED",
          endAt: { gt: now },
        },
      }),
      prisma.appointment.count({
        where: { status: "CANCELLED" },
      }),
      prisma.appointment.findMany({
        where: { archivedAt: null },
        take: 5,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          customerName: true,
          barberName: true,
          serviceName: true,
          startAt: true,
          endAt: true,
          price: true,
          durationMinutes: true,
          status: true,
        },
      }),
    ]);

  return {
    todayAppointments,
    activeAppointments,
    cancelledAppointments,
    recentAppointments,
    todayLabel: new Intl.DateTimeFormat("tr-TR", {
      timeZone,
      dateStyle: "full",
    }).format(now),
  };
}
