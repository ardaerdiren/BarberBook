import { connection } from "next/server";
import { hasValidSameOrigin } from "@/app/lib/auth/request-security";
import {
  BOOKING_FORM_SESSION_COOKIE,
  BOOKING_FORM_SESSION_MAX_AGE_SECONDS,
  createBookingFormSession,
  createBookingFormToken,
  getBookingFormSessionFromCookie,
  isSameOriginFetchSite,
} from "@/app/lib/booking/abuse-utils";

export async function GET(request: Request): Promise<Response> {
  await connection();

  const fetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
  if (!isSameOriginFetchSite(fetchSite ?? null)) {
    return Response.json({ error: "İstek kaynağı doğrulanamadı." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  if (request.headers.has("origin") && !hasValidSameOrigin(request)) {
    return Response.json({ error: "İstek kaynağı doğrulanamadı." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const sessionId = getBookingFormSessionFromCookie(request.headers.get("cookie")) ?? createBookingFormSession();
    const headers = new Headers({ "Cache-Control": "no-store" });
    const cookie = [
      `${BOOKING_FORM_SESSION_COOKIE}=${sessionId}`,
      "HttpOnly",
      "SameSite=Strict",
      "Path=/api",
      `Max-Age=${BOOKING_FORM_SESSION_MAX_AGE_SECONDS}`,
    ];
    if (process.env.NODE_ENV === "production") cookie.push("Secure");
    headers.append("Set-Cookie", cookie.join("; "));

    return Response.json({ token: createBookingFormToken(sessionId) }, { headers });
  } catch {
    console.error("GET /api/booking-challenge failed.");
    return Response.json({ error: "Randevu formu güvenlik doğrulaması alınamadı." }, { status: 503 });
  }
}
