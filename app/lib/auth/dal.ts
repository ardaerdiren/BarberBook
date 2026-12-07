import "server-only";

import { cookies } from "next/headers";
import {
  ADMIN_SESSION_COOKIE_NAME,
  validateAdminSession,
  type AdminSessionUser,
} from "./session";

export class AdminAuthorizationError extends Error {
  constructor() {
    super("Admin oturumu gerekli.");
    this.name = "AdminAuthorizationError";
  }
}

export async function requireAdmin(): Promise<AdminSessionUser> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value;
  const admin = await validateAdminSession(token);

  if (!admin) {
    throw new AdminAuthorizationError();
  }

  return admin;
}
