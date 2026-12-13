import "server-only";

import { connection } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { getIstanbulFinanceRanges } from "./finance-calendar";

export async function getAdminFinanceData() {
  await connection();

  const now = new Date();
  const ranges = getIstanbulFinanceRanges(now);
  const completed = { status: "COMPLETED" as const };

  const [todayTotals, monthTotals, lifetimeCompletedCount, recentCompletedAppointments] = await Promise.all([
    prisma.appointment.aggregate({
      where: { ...completed, startAt: { gte: ranges.todayStart, lt: ranges.tomorrowStart } },
      _sum: { price: true },
      _count: { _all: true },
    }),
    prisma.appointment.aggregate({
      where: { ...completed, startAt: { gte: ranges.monthStart, lt: ranges.nextMonthStart } },
      _sum: { price: true },
      _count: { _all: true },
    }),
    prisma.appointment.count({ where: completed }),
    prisma.appointment.findMany({
      where: completed,
      orderBy: [{ startAt: "desc" }, { id: "desc" }],
      take: 20,
      select: {
        id: true,
        customerName: true,
        startAt: true,
        completedAt: true,
        durationMinutes: true,
        price: true,
        service: { select: { name: true } },
        barber: { select: { name: true } },
      },
    }),
  ]);

  return {
    todayRevenue: todayTotals._sum.price ?? 0,
    todayCompletedCount: todayTotals._count._all,
    monthRevenue: monthTotals._sum.price ?? 0,
    monthCompletedCount: monthTotals._count._all,
    lifetimeCompletedCount,
    recentCompletedAppointments,
    todayLabel: new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "full" }).format(now),
    monthLabel: new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", month: "long", year: "numeric" }).format(now),
  };
}
