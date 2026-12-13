import assert from "node:assert/strict";
import "dotenv/config";
import test from "node:test";
import { registerHooks } from "node:module";
import {
  BOOKING_FORM_SESSION_COOKIE,
  createBookingFormSession,
  createBookingFormToken,
} from "../app/lib/booking/abuse-utils.ts";

registerHooks({
  resolve(specifier, context, nextResolve) {
    const aliases = {
      "@/app/lib/prisma": "./stubs/booking-prisma.mjs",
      "@/app/lib/booking/abuse-protection": "./stubs/booking-abuse.mjs",
      "@/app/lib/booking/online-booking-lock": "./stubs/booking-lock.mjs",
      "@/app/lib/booking/online-booking-policy": "../app/lib/booking/online-booking-policy.ts",
      "@/app/lib/auth/request-security": "../app/lib/auth/request-security.ts",
      "@/app/lib/admin/security-event-writer": "./stubs/booking-security-events.mjs",
      "@/app/lib/booking/customer-cooldown": "../app/lib/booking/customer-cooldown.ts",
    };
    if (specifier === "server-only") {
      return { url: new URL("./stubs/server-only.cjs", import.meta.url).href, shortCircuit: true };
    }
    if (specifier in aliases) {
      return { url: new URL(aliases[specifier], import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const [{ POST }, mockPrisma, mockAbuse] = await Promise.all([
  import("../app/api/appointments/route.ts"),
  import("./stubs/booking-prisma.mjs"),
  import("./stubs/booking-abuse.mjs"),
]);

function nextDateInIstanbul() {
  const values = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day) + 1)).toISOString().slice(0, 10);
}

function bookingRequest({ origin = "http://localhost", contentType = "application/json", fetchSite = "same-origin", token, sessionId }) {
  return new Request("http://localhost/api/appointments", {
    method: "POST",
    headers: {
      host: "localhost",
      origin,
      "content-type": contentType,
      "sec-fetch-site": fetchSite,
      cookie: `${BOOKING_FORM_SESSION_COOKIE}=${sessionId}`,
    },
    body: JSON.stringify({
      barberId: "test-barber-id",
      serviceId: "test-service-id",
      date: nextDateInIstanbul(),
      startTime: "10:00",
      customerName: "Test Müşteri",
      customerPhone: "+905551234567",
      bookingFormToken: token,
    }),
  });
}

test("valid same-origin JSON booking request follows the normal creation path", async () => {
  mockPrisma.resetBookingPrisma();
  mockAbuse.resetConsumedBookingTokens();
  const sessionId = createBookingFormSession();
  const token = createBookingFormToken(sessionId, Date.now() - 3_000);
  const response = await POST(bookingRequest({ token, sessionId }));
  const result = await response.json();

  assert.equal(response.status, 201);
  assert.equal(result.appointment.id, "test-appointment-id");
  assert.equal(result.appointment.customerName, "Test Müşteri");
  assert.equal(result.appointment.barberName, "Test Berber");
  assert.equal(result.appointment.status, "BOOKED");
});

test("appointments endpoint rejects foreign Origin, non-JSON and cross-site Fetch Metadata", async () => {
  const sessionId = createBookingFormSession();
  const token = createBookingFormToken(sessionId, Date.now() - 3_000);

  const foreignOrigin = await POST(bookingRequest({ token, sessionId, origin: "https://attacker.invalid", fetchSite: "cross-site" }));
  assert.equal(foreignOrigin.status, 403);

  const wrongContentType = await POST(bookingRequest({ token, sessionId, contentType: "text/plain" }));
  assert.equal(wrongContentType.status, 415);

  const crossSiteMetadata = await POST(bookingRequest({ token, sessionId, fetchSite: "same-site" }));
  assert.equal(crossSiteMetadata.status, 403);
});

test("appointments endpoint rejects an expired form token", async () => {
  const sessionId = createBookingFormSession();
  const token = createBookingFormToken(sessionId, Date.now() - 16 * 60 * 1000);
  const response = await POST(bookingRequest({ token, sessionId }));

  assert.equal(response.status, 422);
});
