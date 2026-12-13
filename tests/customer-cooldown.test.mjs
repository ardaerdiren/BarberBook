import assert from "node:assert/strict";
import test from "node:test";

import {
  getCustomerCooldownWindow,
  getNextCustomerBookingDate,
  normalizeCustomerNameForMatch,
} from "../app/lib/booking/customer-cooldown.ts";

test("Turkish name matching ignores case and repeated whitespace", () => {
  assert.equal(
    normalizeCustomerNameForMatch("  Işık   YILMAZ  "),
    normalizeCustomerNameForMatch("ışık yılmaz"),
  );
  assert.equal(
    normalizeCustomerNameForMatch("İPEK  ÇAĞLAR"),
    normalizeCustomerNameForMatch("ipek çağlar"),
  );
});

test("blocks booking date and the following two Istanbul calendar dates", () => {
  const window = getCustomerCooldownWindow("2026-12-10");
  assert.deepEqual(window, {
    startDate: "2026-12-08",
    endDateExclusive: "2026-12-11",
  });
  assert.equal(getNextCustomerBookingDate("2026-12-08"), "2026-12-11");
});

test("cooldown calendar arithmetic crosses month and year boundaries", () => {
  assert.deepEqual(getCustomerCooldownWindow("2027-01-01"), {
    startDate: "2026-12-30",
    endDateExclusive: "2027-01-02",
  });
  assert.equal(getNextCustomerBookingDate("2026-12-30"), "2027-01-02");
});
