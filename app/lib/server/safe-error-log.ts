import "server-only";

export function logSafeServerError(route: string, error: unknown): void {
  const errorType =
    error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name)
      ? error.name
      : "UnknownError";

  const errorCode =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    /^[A-Z][A-Z0-9_]{0,39}$/.test(error.code)
      ? error.code
      : undefined;

  console.error("Request failed.", {
    route,
    errorType,
    ...(errorCode ? { errorCode } : {}),
  });
}
