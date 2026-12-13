export function hasValidSameOrigin(request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) return false;
  try { return new URL(origin).origin === origin && new URL(origin).host === host; }
  catch { return false; }
}
