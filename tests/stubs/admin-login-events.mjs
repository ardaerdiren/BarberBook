export const events = [];

export async function recordSecurityEvent(event) {
  events.push(event);
}

export function resetSecurityEvents() {
  events.length = 0;
}
