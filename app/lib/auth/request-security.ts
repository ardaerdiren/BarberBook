import "server-only";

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
