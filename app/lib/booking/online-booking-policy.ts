export const ONLINE_BOOKING_DISABLED_MESSAGE =
  "Online randevu alımı geçici olarak kapalı. Lütfen daha sonra tekrar deneyin.";

export type OnlineBookingSettingState = {
  onlineBookingEnabled: boolean;
};

export function isOnlineBookingEnabled(
  setting: OnlineBookingSettingState | null | undefined,
): boolean {
  return setting?.onlineBookingEnabled === true;
}

export function isOnlineBookingChangeBody(
  value: unknown,
): value is { onlineBookingEnabled: boolean } {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === 1 &&
    "onlineBookingEnabled" in value &&
    typeof value.onlineBookingEnabled === "boolean"
  );
}
