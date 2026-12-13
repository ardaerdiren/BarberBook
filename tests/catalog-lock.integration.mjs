import { cleanupPostgresTest } from "./postgres-test-guard.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../app/lib/prisma.ts";
import { acquireOnlineBookingReadLock, acquireOnlineBookingWriteLock } from "../app/lib/booking/online-booking-lock.ts";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const resource = `barberbook:test:catalog-lock:${randomUUID()}`;

async function readLockBlocksCatalogChange() {
  let releaseReader;
  let readerReady;
  const readerReadyPromise = new Promise((resolve) => { readerReady = resolve; });
  const readerHold = new Promise((resolve) => { releaseReader = resolve; });
  let catalogChangeAcquired = false;
  const booking = prisma.$transaction(async (tx) => {
    await acquireOnlineBookingReadLock(tx, resource);
    readerReady();
    await readerHold;
  });
  try {
    await readerReadyPromise;
    const catalogChange = prisma.$transaction(async (tx) => {
      await acquireOnlineBookingWriteLock(tx, resource);
      catalogChangeAcquired = true;
    });
    await sleep(100);
    assert.equal(catalogChangeAcquired, false, "catalog writes must wait for an in-flight booking check and insert");
    releaseReader();
    await Promise.all([booking, catalogChange]);
    assert.equal(catalogChangeAcquired, true);
  } finally {
    releaseReader?.();
  }
}

async function catalogWriteBlocksBooking() {
  let releaseWriter;
  let writerReady;
  const writerReadyPromise = new Promise((resolve) => { writerReady = resolve; });
  const writerHold = new Promise((resolve) => { releaseWriter = resolve; });
  let bookingAcquired = false;
  const catalogChange = prisma.$transaction(async (tx) => {
    await acquireOnlineBookingWriteLock(tx, resource);
    writerReady();
    await writerHold;
  });
  try {
    await writerReadyPromise;
    const booking = prisma.$transaction(async (tx) => {
      await acquireOnlineBookingReadLock(tx, resource);
      bookingAcquired = true;
    });
    await sleep(100);
    assert.equal(bookingAcquired, false, "bookings must wait until catalog mutation commits");
    releaseWriter();
    await Promise.all([catalogChange, booking]);
    assert.equal(bookingAcquired, true);
  } finally {
    releaseWriter?.();
  }
}

let testFailure;
try {
  await readLockBlocksCatalogChange();
  await catalogWriteBlocksBooking();
  console.log("PASS PostgreSQL advisory locks serialize booking transactions and catalog mutations");
} catch (error) {
  testFailure = error;
  throw error;
} finally {
  await cleanupPostgresTest(prisma, [], testFailure);
}
