import assert from "node:assert/strict";
import test from "node:test";
import { getDisplayAppointmentStatus } from "../app/lib/admin/appointment-status.ts";
import { buildAppointmentWhatsAppDraft } from "../app/lib/admin/appointment-messaging.ts";
import { getIstanbulFinanceRanges } from "../app/lib/admin/finance-calendar.ts";

test("past BOOKED appointments require an explicit completion action", () => {
  const now = new Date("2026-12-09T12:00:00.000Z");
  assert.equal(getDisplayAppointmentStatus("BOOKED", new Date("2026-12-09T11:59:59.000Z"), now), "requires-completion");
  assert.equal(getDisplayAppointmentStatus("BOOKED", new Date("2026-12-09T12:00:01.000Z"), now), "active");
  assert.equal(getDisplayAppointmentStatus("CANCELLED", new Date(0), now), "cancelled");
  assert.equal(getDisplayAppointmentStatus("NO_SHOW", new Date(0), now), "no-show");
  assert.equal(getDisplayAppointmentStatus("COMPLETED", new Date(0), now), "completed");
});

test("only persisted COMPLETED appointments receive a satisfaction message", () => {
  const startAt = new Date("2026-12-08T10:00:00.000Z");
  const endAt = new Date("2026-12-08T11:00:00.000Z");
  const now = new Date("2026-12-09T12:00:00.000Z");
  assert.equal(buildAppointmentWhatsAppDraft("BOOKED", startAt, endAt, now), null);
  assert.equal(buildAppointmentWhatsAppDraft("CANCELLED", startAt, endAt, now), null);
  assert.equal(buildAppointmentWhatsAppDraft("NO_SHOW", startAt, endAt, now), null);
  assert.equal(buildAppointmentWhatsAppDraft("COMPLETED", startAt, endAt, now)?.kind, "Memnuniyet");
});

test("finance ranges use Europe/Istanbul calendar days across UTC midnight", () => {
  const ranges = getIstanbulFinanceRanges(new Date("2026-12-08T21:30:00.000Z"));
  assert.equal(ranges.todayStart.toISOString(), "2026-12-08T21:00:00.000Z");
  assert.equal(ranges.tomorrowStart.toISOString(), "2026-12-09T21:00:00.000Z");
  assert.equal(ranges.monthStart.toISOString(), "2026-11-30T21:00:00.000Z");
  assert.equal(ranges.nextMonthStart.toISOString(), "2026-12-31T21:00:00.000Z");
});

test("finance ranges handle Istanbul month and year boundaries", () => {
  const ranges = getIstanbulFinanceRanges(new Date("2026-12-31T20:30:00.000Z"));
  assert.equal(ranges.todayStart.toISOString(), "2026-12-30T21:00:00.000Z");
  assert.equal(ranges.tomorrowStart.toISOString(), "2026-12-31T21:00:00.000Z");
  assert.equal(ranges.monthStart.toISOString(), "2026-11-30T21:00:00.000Z");
  assert.equal(ranges.nextMonthStart.toISOString(), "2026-12-31T21:00:00.000Z");
});
