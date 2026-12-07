import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "../prisma";

export const ADMIN_SESSION_COOKIE_NAME = "barberbook_admin_session";
export const ADMIN_SESSION_DURATION_SECONDS = 7 * 24 * 60 * 60;

const SESSION_TOKEN_BYTES = 32;
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type AdminSessionUser = {
  id: string;
  username: string;
};

export function generateSessionToken(): string {
  return randomBytes(SESSION_TOKEN_BYTES).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function isSessionToken(token: unknown): token is string {
  return typeof token === "string" && SESSION_TOKEN_PATTERN.test(token);
}

export async function createAdminSession(
  adminId: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateSessionToken();
  const expiresAt = new Date(
    Date.now() + ADMIN_SESSION_DURATION_SECONDS * 1000,
  );

  const session = await prisma.adminSession.create({
    data: {
      adminId,
      tokenHash: hashSessionToken(token),
      expiresAt,
    },
    select: { expiresAt: true },
  });

  // The caller must use the raw token only as the HttpOnly cookie value.
  return { token, expiresAt: session.expiresAt };
}

export async function validateAdminSession(
  token: string | null | undefined,
): Promise<AdminSessionUser | null> {
  if (!isSessionToken(token)) {
    return null;
  }

  const session = await prisma.adminSession.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    select: {
      id: true,
      expiresAt: true,
      admin: { select: { id: true, username: true } },
    },
  });

  if (!session) {
    return null;
  }

  if (session.expiresAt.getTime() <= Date.now()) {
    await prisma.adminSession.deleteMany({
      where: { id: session.id, expiresAt: { lte: new Date() } },
    });
    return null;
  }

  return session.admin;
}

export async function revokeAdminSession(
  token: string | null | undefined,
): Promise<void> {
  if (!isSessionToken(token)) {
    return;
  }

  await prisma.adminSession.deleteMany({
    where: { tokenHash: hashSessionToken(token) },
  });
}

function cookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
    maxAge: Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
  };
}

export async function setAdminSessionCookie(
  token: string,
  expiresAt: Date,
): Promise<void> {
  if (!isSessionToken(token)) {
    throw new Error("Geçersiz admin oturum belirteci.");
  }

  const cookieStore = await cookies();
  cookieStore.set(
    ADMIN_SESSION_COOKIE_NAME,
    token,
    cookieOptions(expiresAt),
  );
}

export async function clearAdminSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_SESSION_COOKIE_NAME, "", {
    ...cookieOptions(new Date(0)),
    maxAge: 0,
  });
}

export async function endAdminSession(
  token: string | null | undefined,
): Promise<void> {
  await revokeAdminSession(token);
  await clearAdminSessionCookie();
}
