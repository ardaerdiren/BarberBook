import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

const minimumFormTimeMs = 2_500;
export const maximumFormAgeMs = 15 * 60 * 1000;
export const BOOKING_FORM_SESSION_COOKIE = "barberbook_booking_session";
export const BOOKING_FORM_SESSION_MAX_AGE_SECONDS = 30 * 60;

export const BOOKING_IP_ATTEMPT_LIMIT = 3;

export function canRegisterBookingIpAttempt(recentAttempts: number): boolean {
  return Number.isInteger(recentAttempts)
    && recentAttempts >= 0
    && recentAttempts < BOOKING_IP_ATTEMPT_LIMIT;
}

function getSecurityKey(): string {
  const configuredSecret = process.env.BOOKING_SECURITY_SECRET?.trim();
  if (configuredSecret) {
    if (Buffer.byteLength(configuredSecret, "utf8") < 32) {
      throw new Error("Booking security secret configuration is invalid.");
    }
    return configuredSecret;
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("Booking security key is unavailable.");
  return databaseUrl;
}

export function hashBookingIdentifier(
  kind: "ip" | "phone" | "ip-lock" | "phone-lock" | "form-token" | "admin-login-ip" | "admin-login-username",
  value: string,
): string {
  return createHmac("sha256", getSecurityKey())
    .update(`barberbook:booking:${kind}:v1:${value}`)
    .digest("hex");
}

const formSessionPattern = /^[A-Za-z0-9_-]{43}$/;
const formChallengePattern = /^[A-Za-z0-9_-]{32}$/;

export function isBookingFormSession(value: unknown): value is string {
  return typeof value === "string" && formSessionPattern.test(value);
}

export function getBookingFormSessionFromCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;

  const values = cookieHeader.split(";").flatMap((part) => {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== BOOKING_FORM_SESSION_COOKIE) return [];
    return [part.slice(separator + 1).trim()];
  });

  return values.length === 1 && isBookingFormSession(values[0]) ? values[0] : null;
}

export function isAllowedBookingContentType(value: string | null): boolean {
  return value?.split(";", 1)[0].trim().toLowerCase() === "application/json";
}

export function isSameOriginFetchSite(value: string | null): boolean {
  return value === null || value.trim().toLowerCase() === "same-origin";
}

export function createBookingFormSession(): string {
  return randomBytes(32).toString("base64url");
}

function signFormChallenge(timestamp: string, challengeId: string, sessionId: string): Buffer {
  return createHmac("sha256", getSecurityKey())
    .update(`barberbook:booking-form:v2:${timestamp}:${challengeId}:${sessionId}`)
    .digest();
}

export function createBookingFormToken(sessionId: string, now = Date.now()): string {
  if (!isBookingFormSession(sessionId)) throw new Error("Booking form session is invalid.");

  const timestamp = String(now);
  const challengeId = randomBytes(24).toString("base64url");
  return `${timestamp}.${challengeId}.${signFormChallenge(timestamp, challengeId, sessionId).toString("hex")}`;
}

export function validateBookingFormToken(
  token: unknown,
  sessionId: unknown,
  now = Date.now(),
): "valid" | "invalid" | "too_fast" | "expired" {
  if (typeof token !== "string" || !isBookingFormSession(sessionId)) return "invalid";
  const match = /^(\d{13})\.([A-Za-z0-9_-]{32})\.([\da-f]{64})$/.exec(token);
  if (!match) return "invalid";

  const [, timestamp, challengeId, signature] = match;
  if (!formChallengePattern.test(challengeId)) return "invalid";
  const actualSignature = Buffer.from(signature, "hex");
  const expectedSignature = signFormChallenge(timestamp, challengeId, sessionId);
  if (!timingSafeEqual(actualSignature, expectedSignature)) return "invalid";

  const elapsed = now - Number(timestamp);
  if (elapsed < 0) return "invalid";
  if (elapsed < minimumFormTimeMs) return "too_fast";
  if (elapsed > maximumFormAgeMs) return "expired";
  return "valid";
}

function canonicalizeIp(value: string): string | null {
  if (isIP(value) === 4) {
    return value.split(".").map((part) => String(Number(part))).join(".");
  }
  if (isIP(value) !== 6) return null;

  try {
    return new URL(`http://[${value}]/`).hostname.slice(1, -1).toLowerCase();
  } catch {
    return null;
  }
}

export function resolveBookingClientIp(request: Request): string | null {
  const trustedHeader = process.env.BOOKING_TRUSTED_CLIENT_IP_HEADER?.trim().toLowerCase();
  if (!trustedHeader) {
    return process.env.NODE_ENV === "production" ? null : "127.0.0.1";
  }
  if (!/^[a-z0-9-]+$/.test(trustedHeader)) return null;

  const suppliedIp = request.headers.get(trustedHeader)?.trim();
  if (!suppliedIp || suppliedIp.includes(",")) return null;
  return canonicalizeIp(suppliedIp);
}
