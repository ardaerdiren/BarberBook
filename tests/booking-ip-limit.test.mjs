import assert from "node:assert/strict";
import test from "node:test";

import {
  BOOKING_IP_ATTEMPT_LIMIT,
  canRegisterBookingIpAttempt,
} from "../app/lib/booking/abuse-utils.ts";

test("allows the first three attempts within the IP window", () => {
  assert.equal(BOOKING_IP_ATTEMPT_LIMIT, 3);
  for (let attempts = 0; attempts < BOOKING_IP_ATTEMPT_LIMIT; attempts += 1) {
    assert.equal(canRegisterBookingIpAttempt(attempts), true);
  }
});

test("blocks the fourth and later attempts within the IP window", () => {
  assert.equal(canRegisterBookingIpAttempt(3), false);
  assert.equal(canRegisterBookingIpAttempt(4), false);
});

test("rejects invalid attempt counts safely", () => {
  assert.equal(canRegisterBookingIpAttempt(-1), false);
  assert.equal(canRegisterBookingIpAttempt(1.5), false);
});
