import { cleanupPostgresTest } from "./postgres-test-guard.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { prisma } from "../app/lib/prisma.ts";
import {
  acquireOnlineBookingReadLock,
  acquireOnlineBookingWriteLock,
} from "../app/lib/booking/online-booking-lock.ts";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const resource = `barberbook:test:online-booking:${randomUUID()}`;

async function verifySharedLockBlocksWriter() {
  let releaseReader;
  let readerLocked;
  const readerReady = new Promise((resolve) => { readerLocked = resolve; });
  const readerHold = new Promise((resolve) => { releaseReader = resolve; });
  let writerAcquired = false;

  const reader = prisma.$transaction(async (tx) => {
    await acquireOnlineBookingReadLock(tx, resource);
    readerLocked();
    await readerHold;
  });

  try {
    await readerReady;
    const writer = prisma.$transaction(async (tx) => {
      await acquireOnlineBookingWriteLock(tx, resource);
      writerAcquired = true;
    });
    await sleep(100);
    assert.equal(writerAcquired, false, "exclusive setting updates must wait for booking transactions");
    releaseReader();
    await Promise.all([reader, writer]);
    assert.equal(writerAcquired, true);
  } finally {
    releaseReader?.();
  }
}

async function verifyWriterBlocksReader() {
  let releaseWriter;
  let writerLocked;
  const writerReady = new Promise((resolve) => { writerLocked = resolve; });
  const writerHold = new Promise((resolve) => { releaseWriter = resolve; });
  let readerAcquired = false;

  const writer = prisma.$transaction(async (tx) => {
    await acquireOnlineBookingWriteLock(tx, resource);
    writerLocked();
    await writerHold;
  });

  try {
    await writerReady;
    const reader = prisma.$transaction(async (tx) => {
      await acquireOnlineBookingReadLock(tx, resource);
      readerAcquired = true;
    });
    await sleep(100);
    assert.equal(readerAcquired, false, "booking transactions must wait while the setting is being changed");
    releaseWriter();
    await Promise.all([writer, reader]);
    assert.equal(readerAcquired, true);
  } finally {
    releaseWriter?.();
  }
}

let testFailure;
try {
  await verifySharedLockBlocksWriter();
  console.log("PASS shared booking lock waits for an in-flight booking before an admin setting update");
  await verifyWriterBlocksReader();
  console.log("PASS admin setting update blocks new bookings until its transaction completes");
} catch (error) {
  testFailure = error;
  throw error;
} finally {
  await cleanupPostgresTest(prisma, [], testFailure);
}
