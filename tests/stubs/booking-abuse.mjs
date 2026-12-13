import {
  hashBookingIdentifier,
  validateBookingFormToken,
} from "../../app/lib/booking/abuse-utils.ts";

const consumedTokens = new Set();

export { hashBookingIdentifier, validateBookingFormToken };

export function resolveBookingClientIp() {
  return "127.0.0.1";
}

export async function recordBookingIpAttempt() {
  return true;
}

export async function consumeBookingFormToken(token, sessionId) {
  const status = validateBookingFormToken(token, sessionId);
  if (status !== "valid") return status;
  if (consumedTokens.has(token)) return "replayed";
  consumedTokens.add(token);
  return "valid";
}

export function resetConsumedBookingTokens() {
  consumedTokens.clear();
}
