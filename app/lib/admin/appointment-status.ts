export type AppointmentStatusValue = "BOOKED" | "COMPLETED" | "CANCELLED" | "NO_SHOW";
export type DisplayAppointmentStatus = "active" | "requires-completion" | "completed" | "cancelled" | "no-show";

export function getDisplayAppointmentStatus(
  status: AppointmentStatusValue,
  endAt: Date,
  now = new Date(),
): DisplayAppointmentStatus {
  if (status === "CANCELLED") return "cancelled";
  if (status === "NO_SHOW") return "no-show";
  if (status === "COMPLETED") return "completed";
  return endAt.getTime() <= now.getTime() ? "requires-completion" : "active";
}
