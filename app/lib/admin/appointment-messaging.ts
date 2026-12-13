import type { AppointmentStatusValue } from "./appointment-status";

const timeZone = "Europe/Istanbul";

export type WhatsAppMessageKind = "Memnuniyet" | "Randevu teyidi" | "Hatırlatma";

export type WhatsAppMessageDraft = {
  kind: WhatsAppMessageKind;
  message: string;
} | null;

const calendarDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const dateFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone,
  dateStyle: "long",
});
const timeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function buildAppointmentWhatsAppDraft(
  status: AppointmentStatusValue,
  startAt: Date,
  endAt: Date,
  now = new Date(),
): WhatsAppMessageDraft {
  if (status === "CANCELLED" || status === "NO_SHOW") return null;

  if (status === "COMPLETED") {
    return {
      kind: "Memnuniyet",
      message: "Merhabalar 😊 BarberBook ekibi olarak hizmetimizden memnun kalıp kalmadığınızı öğrenmek isteriz. Görüşleriniz bizim için çok değerli!",
    };
  }

  if (endAt.getTime() <= now.getTime()) return null;

  const time = timeFormatter.format(startAt);
  if (calendarDateFormatter.format(startAt) === calendarDateFormatter.format(now)) {
    return {
      kind: "Randevu teyidi",
      message: `Merhabalar 👋 Bugün saat ${time} için randevunuz bulunuyor. Sizi bekliyor olacağız. Randevunuza gelebilecek misiniz? 😊`,
    };
  }

  if (startAt.getTime() > now.getTime()) {
    return {
      kind: "Hatırlatma",
      message: `Merhabalar 😊 ${dateFormatter.format(startAt)} günü saat ${time} için BarberBook üzerinden oluşturduğunuz randevunuzu hatırlatmak istedik. Sizi bekliyor olacağız!`,
    };
  }

  return null;
}

export function createWhatsAppChatUrl(phone: string, message: string): string {
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0") && digits.length === 11) digits = `90${digits.slice(1)}`;
  else if (digits.length === 10 && digits.startsWith("5")) digits = `90${digits}`;

  const baseUrl = `https://wa.me/${digits}`;
  const trimmedMessage = message.trim();
  return trimmedMessage ? `${baseUrl}?text=${encodeURIComponent(trimmedMessage)}` : baseUrl;
}
