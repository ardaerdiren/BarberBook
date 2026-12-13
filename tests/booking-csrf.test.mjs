import assert from "node:assert/strict";
import "dotenv/config";
import test from "node:test";
import { registerHooks } from "node:module";
import {
  BOOKING_FORM_SESSION_COOKIE,
  createBookingFormSession,
  createBookingFormToken,
  getBookingFormSessionFromCookie,
  isAllowedBookingContentType,
  isSameOriginFetchSite,
  maximumFormAgeMs,
  validateBookingFormToken,
} from "../app/lib/booking/abuse-utils.ts";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") {
      return { url: "data:text/javascript,export%20async%20function%20connection()%20%7B%7D", shortCircuit: true };
    }
    if (specifier === "server-only") {
      return { url: new URL("./stubs/server-only.cjs", import.meta.url).href, shortCircuit: true };
    }
    if (specifier.startsWith("@/app/lib/")) {
      return { url: new URL(`../app/lib/${specifier.slice("@/app/lib/".length)}.ts`, import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { GET: getBookingChallenge } = await import("../app/api/booking-challenge/route.ts");
const { hasValidSameOrigin } = await import("../app/lib/auth/request-security.ts");

function challengeRequest(cookie = "", headers = {}) {
  return new Request("http://localhost/api/booking-challenge", {
    headers: {
      host: "localhost",
      "sec-fetch-site": "same-origin",
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
  });
}

test("booking token is bound to its HttpOnly session cookie and expires quickly", () => {
  const sessionId = createBookingFormSession();
  const tokenTime = Date.now() - 3_000;
  const token = createBookingFormToken(sessionId, tokenTime);

  assert.equal(validateBookingFormToken(token, sessionId, Date.now()), "valid");
  assert.equal(validateBookingFormToken(token, createBookingFormSession(), Date.now()), "invalid");
  assert.equal(validateBookingFormToken(`${token}x`, sessionId, Date.now()), "invalid");
  assert.equal(validateBookingFormToken(token, sessionId, tokenTime + 1_000), "too_fast");
  assert.equal(validateBookingFormToken(token, sessionId, tokenTime + maximumFormAgeMs + 1), "expired");
});

test("duplicate session cookies are rejected instead of selecting either value", () => {
  const sessionId = createBookingFormSession();
  const cookie = `${BOOKING_FORM_SESSION_COOKIE}=${sessionId}`;

  assert.equal(getBookingFormSessionFromCookie(cookie), sessionId);
  assert.equal(getBookingFormSessionFromCookie(`${cookie}; theme=dark`), sessionId);
  assert.equal(getBookingFormSessionFromCookie(`${cookie}; ${cookie}`), null);
  assert.equal(getBookingFormSessionFromCookie(`${BOOKING_FORM_SESSION_COOKIE}=bad`), null);
});

test("booking requests require JSON and reject cross-site Fetch Metadata", () => {
  assert.equal(isAllowedBookingContentType("application/json"), true);
  assert.equal(isAllowedBookingContentType("Application/JSON; charset=utf-8"), true);
  assert.equal(isAllowedBookingContentType("text/plain"), false);
  assert.equal(isAllowedBookingContentType(null), false);

  assert.equal(isSameOriginFetchSite("same-origin"), true);
  assert.equal(isSameOriginFetchSite(null), true);
  assert.equal(isSameOriginFetchSite("same-site"), false);
  assert.equal(isSameOriginFetchSite("cross-site"), false);
});

test("Origin validation accepts local and HTTPS same-origin requests only", () => {
  const request = (origin, host = "localhost") => new Request("http://localhost/api/appointments", {
    method: "POST",
    headers: { origin, host },
  });
  assert.equal(hasValidSameOrigin(request("http://localhost")), true);
  assert.equal(hasValidSameOrigin(request("http://attacker.invalid")), false);
  assert.equal(hasValidSameOrigin(request("http://localhost", "attacker.invalid")), false);

  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    assert.equal(hasValidSameOrigin(request("https://localhost")), true);
    assert.equal(hasValidSameOrigin(request("http://localhost")), false);
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});

test("challenge refresh retains the existing session, rotates token, and scopes cookie to /api", async () => {
  const first = await getBookingChallenge(challengeRequest());
  assert.equal(first.status, 200);
  const firstCookie = first.headers.get("set-cookie");
  assert.ok(firstCookie?.includes("Path=/api"));
  assert.ok(firstCookie?.includes("HttpOnly"));
  assert.ok(firstCookie?.includes("SameSite=Strict"));
  const firstSession = getBookingFormSessionFromCookie(firstCookie?.split(";")[0] ?? null);
  assert.ok(firstSession);
  const firstToken = (await first.json()).token;

  const second = await getBookingChallenge(challengeRequest(`${BOOKING_FORM_SESSION_COOKIE}=${firstSession}`));
  assert.equal(second.status, 200);
  const secondCookie = second.headers.get("set-cookie");
  const secondSession = getBookingFormSessionFromCookie(secondCookie?.split(";")[0] ?? null);
  const secondToken = (await second.json()).token;

  assert.equal(secondSession, firstSession);
  assert.notEqual(secondToken, firstToken);
  assert.equal(validateBookingFormToken(firstToken, firstSession, Date.now()), "too_fast");
  assert.equal(validateBookingFormToken(secondToken, secondSession, Date.now()), "too_fast");
});

test("challenge endpoint rejects cross-site metadata and foreign Origin", async () => {
  const crossSite = await getBookingChallenge(challengeRequest("", { "sec-fetch-site": "cross-site" }));
  assert.equal(crossSite.status, 403);

  const foreignOrigin = await getBookingChallenge(challengeRequest("", { origin: "https://attacker.invalid" }));
  assert.equal(foreignOrigin.status, 403);
});
