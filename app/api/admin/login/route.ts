import { cookies } from "next/headers";
import { prisma } from "@/app/lib/prisma";
import { hashPassword, verifyPassword } from "@/app/lib/auth/password";
import {
  ADMIN_SESSION_COOKIE_NAME,
  clearAdminSessionCookie,
  createAdminSession,
  endAdminSession,
  revokeAdminSession,
  setAdminSessionCookie,
} from "@/app/lib/auth/session";
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  getRequestClientIp,
  hasValidSameOrigin,
} from "@/app/lib/auth/request-security";

const MAX_BODY_BYTES = 4 * 1024;
const MAX_PASSWORD_BYTES = 1024;
const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const DUMMY_PASSWORD = "barberbook-dummy-password-never-used";

let dummyPasswordHash: Promise<string> | undefined;

type LoginStage =
  | "admin_lookup"
  | "password_verification"
  | "previous_session_cleanup"
  | "new_session_creation"
  | "session_cookie_write";

type BodyResult =
  | { ok: true; value: unknown }
  | { ok: false; status: 400 | 413 | 415; message: string };

function jsonResponse(body: unknown, status: number, headers?: HeadersInit): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", "no-store");
  return Response.json(body, { status, headers: responseHeaders });
}

async function readJsonBody(request: Request): Promise<BodyResult> {
  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    return { ok: false, status: 415, message: "İstek JSON biçiminde olmalıdır." };
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const byteLength = Number(contentLength);
    if (!Number.isSafeInteger(byteLength) || byteLength < 0) {
      return { ok: false, status: 400, message: "İstek boyutu geçersiz." };
    }
    if (byteLength > MAX_BODY_BYTES) {
      return { ok: false, status: 413, message: "İstek gövdesi çok büyük." };
    }
  }

  const reader = request.body?.getReader();
  if (!reader) {
    return { ok: false, status: 400, message: "İstek gövdesi boş veya geçersiz." };
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      totalBytes += value.byteLength;
      if (totalBytes > MAX_BODY_BYTES) {
        await reader.cancel();
        return { ok: false, status: 413, message: "İstek gövdesi çok büyük." };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, message: "İstek gövdesi okunamadı." };
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return { ok: true, value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) };
  } catch {
    return { ok: false, status: 400, message: "İstek gövdesi geçerli JSON olmalıdır." };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function getDummyPasswordHash(): Promise<string> {
  dummyPasswordHash ??= hashPassword(DUMMY_PASSWORD);
  return dummyPasswordHash;
}

function getSafeErrorMetadata(error: unknown): { errorType: string; errorCode?: string } {
  const errorType =
    error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name)
      ? error.name
      : "UnknownError";

  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    /^[A-Z][A-Z0-9_]{0,39}$/.test(error.code)
  ) {
    return { errorType, errorCode: error.code };
  }

  return { errorType };
}

export async function POST(request: Request): Promise<Response> {
  if (!hasValidSameOrigin(request)) {
    return jsonResponse({ error: "İstek kaynağı doğrulanamadı." }, 403);
  }

  const clientIp = getRequestClientIp(request);
  const rateLimit = checkLoginRateLimit(clientIp);
  if (!rateLimit.allowed) {
    return jsonResponse(
      { error: "Çok fazla giriş denemesi yapıldı. Lütfen daha sonra tekrar deneyin." },
      429,
      { "Retry-After": String(rateLimit.retryAfterSeconds) },
    );
  }

  const parsedBody = await readJsonBody(request);
  if (!parsedBody.ok) {
    return jsonResponse({ error: parsedBody.message }, parsedBody.status);
  }

  if (!isRecord(parsedBody.value)) {
    return jsonResponse({ error: "Kullanıcı adı ve şifre zorunludur." }, 400);
  }

  const rawUsername = parsedBody.value.username;
  const password = parsedBody.value.password;
  if (
    typeof rawUsername !== "string" ||
    typeof password !== "string" ||
    rawUsername.length > 128 ||
    Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES
  ) {
    return jsonResponse({ error: "Kullanıcı adı ve şifre geçerli biçimde girilmelidir." }, 400);
  }

  // Keep this normalization identical to scripts/create-admin.ts.
  const username = rawUsername.normalize("NFKC").trim().toLowerCase();
  if (!usernamePattern.test(username) || Array.from(password).length < 12) {
    return jsonResponse({ error: "Kullanıcı adı ve şifre geçerli biçimde girilmelidir." }, 400);
  }

  let newSessionToken: string | undefined;
  let stage: LoginStage = "admin_lookup";

  try {
    const admin = await prisma.admin.findUnique({
      where: { username },
      select: { id: true, username: true, passwordHash: true },
    });

    stage = "password_verification";
    const storedHash = admin?.passwordHash ?? (await getDummyPasswordHash());
    const validPassword = await verifyPassword(password, storedHash);
    if (!admin || !validPassword) {
      return jsonResponse({ error: "Kullanıcı adı veya şifre hatalı." }, 401);
    }

    stage = "previous_session_cleanup";
    const cookieStore = await cookies();
    const previousToken = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value;
    await endAdminSession(previousToken);

    stage = "new_session_creation";
    const session = await createAdminSession(admin.id);
    newSessionToken = session.token;

    stage = "session_cookie_write";
    await setAdminSessionCookie(session.token, session.expiresAt);
    clearLoginRateLimit(clientIp);

    return jsonResponse({ admin: { id: admin.id, username: admin.username } }, 200);
  } catch (error: unknown) {
    if (newSessionToken) {
      await revokeAdminSession(newSessionToken).catch(() => undefined);
      await clearAdminSessionCookie().catch(() => undefined);
    }

    console.error("POST /api/admin/login failed.", {
      stage,
      ...getSafeErrorMetadata(error),
    });
    return jsonResponse({ error: "Giriş sırasında bir sunucu hatası oluştu." }, 500);
  }
}
