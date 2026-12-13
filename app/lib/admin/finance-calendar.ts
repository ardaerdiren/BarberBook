const timeZone = "Europe/Istanbul";

const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

type ZonedParts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

function getZonedParts(instant: Date): ZonedParts {
  const values = Object.fromEntries(formatter.formatToParts(instant).map(({ type, value }) => [type, value]));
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

function addCalendarDays(dateValue: string, days: number) {
  const [year, month, day] = dateValue.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function localMidnightToInstant(dateValue: string) {
  const [year, month, day] = dateValue.split("-").map(Number);
  const targetWallTime = Date.UTC(year, month - 1, day);
  let instant = targetWallTime;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const zoned = getZonedParts(new Date(instant));
    const representedAsUtc = Date.UTC(zoned.year, zoned.month - 1, zoned.day, zoned.hour, zoned.minute, zoned.second);
    const adjustedInstant = targetWallTime - (representedAsUtc - instant);
    if (adjustedInstant === instant) break;
    instant = adjustedInstant;
  }

  return new Date(instant);
}

export function getIstanbulFinanceRanges(now: Date) {
  const parts = getZonedParts(now);
  const today = formatDate(parts);
  const tomorrow = addCalendarDays(today, 1);
  const monthStart = `${today.slice(0, 7)}-01`;
  const nextMonthStart = parts.month === 12
    ? `${parts.year + 1}-01-01`
    : `${parts.year}-${String(parts.month + 1).padStart(2, "0")}-01`;

  return {
    todayStart: localMidnightToInstant(today),
    tomorrowStart: localMidnightToInstant(tomorrow),
    monthStart: localMidnightToInstant(monthStart),
    nextMonthStart: localMidnightToInstant(nextMonthStart),
  };
}
