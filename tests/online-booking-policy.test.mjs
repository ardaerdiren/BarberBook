import assert from "node:assert/strict";
import test from "node:test";

import {
  isOnlineBookingChangeBody,
  isOnlineBookingEnabled,
  ONLINE_BOOKING_DISABLED_MESSAGE,
} from "../app/lib/booking/online-booking-policy.ts";

test("allows booking only when the persisted setting is explicitly enabled", () => {
  assert.equal(isOnlineBookingEnabled({ onlineBookingEnabled: true }), true);
  assert.equal(isOnlineBookingEnabled({ onlineBookingEnabled: false }), false);
  assert.equal(isOnlineBookingEnabled(null), false);
  assert.equal(isOnlineBookingEnabled(undefined), false);
});

test("validates only a single boolean toggle value", () => {
  assert.equal(isOnlineBookingChangeBody({ onlineBookingEnabled: true }), true);
  assert.equal(isOnlineBookingChangeBody({ onlineBookingEnabled: false }), true);
  assert.equal(isOnlineBookingChangeBody({ onlineBookingEnabled: "false" }), false);
  assert.equal(isOnlineBookingChangeBody({ onlineBookingEnabled: true, extra: 1 }), false);
  assert.equal(isOnlineBookingChangeBody(null), false);
  assert.equal(isOnlineBookingChangeBody([]), false);
});

test("closed-booking message explains the temporary unavailability", () => {
  assert.match(ONLINE_BOOKING_DISABLED_MESSAGE, /geçici olarak kapalı/i);
});
