import "server-only";

import { isIP } from "node:net";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_ATTEMPT_LIMIT = 5;
const MAX_TRACKED_CLIENTS = 5_000;

type LoginAttemptWindow = {
  count: number;
  expiresAt: number;
};

const loginAttempts = new Map<string, LoginAttemptWindow>();

export function hasValidSameOrigin(request: Request): boolean {
  const originHeader = request.headers.get("origin");
  const hostHeader = request.headers.get("host")?.toLowerCase();

  if (!originHeader || !hostHeader) {
    return false;
  }

  try {
    const origin = new URL(originHeader);
    if (origin.origin !== originHeader || origin.host.toLowerCase() !== hostHeader) {
      return false;
    }

    return process.env.NODE_ENV !== "production" || origin.protocol === "https:";
  } catch {
    return false;
  }
}

export function getRequestClientIp(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const candidates = [forwardedFor?.split(",")[0]?.trim(), realIp?.trim()];

  return candidates.find((candidate) => candidate && isIP(candidate)) ?? "unknown";
}

function pruneExpiredWindows(now: number): void {
  for (const [key, window] of loginAttempts) {
    if (window.expiresAt <= now) {
      loginAttempts.delete(key);
    }
  }
}

export function checkLoginRateLimit(
  clientIp: string,
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const now = Date.now();
  let window = loginAttempts.get(clientIp);

  if (!window || window.expiresAt <= now) {
    if (loginAttempts.size >= MAX_TRACKED_CLIENTS) {
      pruneExpiredWindows(now);
    }

    if (loginAttempts.size >= MAX_TRACKED_CLIENTS && !window) {
      return { allowed: false, retryAfterSeconds: Math.ceil(LOGIN_WINDOW_MS / 1000) };
    }

    window = { count: 0, expiresAt: now + LOGIN_WINDOW_MS };
    loginAttempts.set(clientIp, window);
  }

  if (window.count >= LOGIN_ATTEMPT_LIMIT) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((window.expiresAt - now) / 1000)),
    };
  }

  window.count += 1;
  return { allowed: true };
}

export function clearLoginRateLimit(clientIp: string): void {
  loginAttempts.delete(clientIp);
}
