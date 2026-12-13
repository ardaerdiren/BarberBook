import { connection } from "next/server";
import { AdminAuthorizationError, requireAdmin } from "@/app/lib/auth/dal";
import { loadSecurityEventPage, parseSecurityEventFilters } from "@/app/lib/admin/security-events";

function jsonResponse(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request): Promise<Response> {
  await connection();
  try {
    await requireAdmin();
    const url = new URL(request.url);
    const params = url.searchParams;
    if (["type", "severity", "sort", "page"].some((key) => params.getAll(key).length > 1)) {
      return jsonResponse({ error: "Filtre parametreleri geçersiz." }, 400);
    }

    const filters = parseSecurityEventFilters({
      eventType: params.get("type"),
      severity: params.get("severity"),
      sort: params.get("sort"),
      page: params.get("page"),
    });
    if (!filters) return jsonResponse({ error: "Filtre parametreleri geçersiz." }, 400);

    const result = await loadSecurityEventPage(filters);
    return jsonResponse({
      events: result.events.map((event) => ({
        ...event,
        occurredAt: event.occurredAt.toISOString(),
        lastOccurredAt: event.lastOccurredAt.toISOString(),
      })),
      pagination: {
        page: result.currentPage,
        pageCount: result.pageCount,
        totalCount: result.totalCount,
      },
    }, 200);
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      return jsonResponse({ error: "Bu kayıtları görmek için admin oturumu gerekli." }, 401);
    }

    console.error("GET /api/admin/security-events failed.");
    return jsonResponse({ error: "Güvenlik kayıtları yüklenemedi." }, 500);
  }
}
