export const ADMIN_SESSION_COOKIE_NAME = "barberbook_admin_session";
const state = globalThis.__adminLoginSessionState ??= { cookieValue: null };

export async function clearAdminSessionCookie() {
  state.cookieValue = null;
}

export async function createAdminSession() {
  return { token: "test-session-token", expiresAt: new Date(Date.now() + 60_000) };
}

export async function endAdminSession() {
  state.cookieValue = null;
}

export async function revokeAdminSession() {
  state.cookieValue = null;
}

export async function setAdminSessionCookie(token) {
  state.cookieValue = token;
}

export function getMockAdminSessionCookie() {
  return state.cookieValue;
}
