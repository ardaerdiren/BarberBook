function shiftCalendarDate(dateValue: string, days: number): string {
  const [year, month, day] = dateValue.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export function normalizeCustomerNameForMatch(value: string): string {
  return value
    .normalize("NFC")
    .trim()
    .replace(/\s+/gu, " ")
    .toLocaleLowerCase("tr-TR")
    .normalize("NFC");
}

export function getCustomerCooldownWindow(dateValue: string): {
  startDate: string;
  endDateExclusive: string;
} {
  return {
    startDate: shiftCalendarDate(dateValue, -2),
    endDateExclusive: shiftCalendarDate(dateValue, 1),
  };
}

export function getNextCustomerBookingDate(existingAppointmentDate: string): string {
  return shiftCalendarDate(existingAppointmentDate, 3);
}
