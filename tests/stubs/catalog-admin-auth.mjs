export class AdminAuthorizationError extends Error {
  constructor() {
    super("Admin session required for test.");
    this.name = "AdminAuthorizationError";
  }
}

export async function requireAdmin() {
  if (process.env.CATALOG_TEST_ADMIN_AUTH === "allow") return { id: "test-admin", username: "test-admin" };
  throw new AdminAuthorizationError();
}
