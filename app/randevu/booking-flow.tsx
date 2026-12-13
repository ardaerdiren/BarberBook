"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { formatDuration, formatPrice } from "../lib/booking/catalog";

const stepNames = ["Berber", "Hizmet", "Tarih", "Saat", "Bilgiler", "Özet"];
const stepHints = [
  "Bir berber seçin.",
  "Size uygun hizmeti belirleyin.",
  "Randevu için bir tarih seçin.",
  "Uygun olduğunu düşündüğünüz bir başlangıç saati seçin.",
  "Önizleme için iletişim bilgilerinizi girin.",
  "Seçimlerinizi gözden geçirin.",
];

type BookingDraft = {
  barberId: string;
  serviceId: string;
  date: string;
  time: string;
  name: string;
  phone: string;
};
type CalendarMonth = { year: number; month: number };
type Barber = { id: string; name: string };
type BookingService = { id: string; name: string; durationMinutes: number; price: number };
type AvailabilitySlot = { start: string; end: string };
type AvailabilityState = { key: string; status: "loading" } |
  { key: string; status: "success"; slots: AvailabilitySlot[] } |
  { key: string; status: "error"; error: string };
type CreatedAppointment = {
  id: string;
  barberId: string;
  serviceId: string;
  customerName: string;
  barberName: string;
  serviceName: string;
  startAt: string;
  endAt: string;
  durationMinutes: number;
  price: number;
  status: "BOOKED";
};

function isBarberArray(value: unknown): value is Barber[] {
  return Array.isArray(value) && value.every((item: unknown) =>
    typeof item === "object" && item !== null &&
    "id" in item && typeof item.id === "string" &&
    "name" in item && typeof item.name === "string",
  );
}

function isServiceArray(value: unknown): value is BookingService[] {
  return Array.isArray(value) && value.every((item: unknown) =>
    typeof item === "object" && item !== null &&
    "id" in item && typeof item.id === "string" &&
    "name" in item && typeof item.name === "string" &&
    "durationMinutes" in item && Number.isInteger(item.durationMinutes) &&
    "price" in item && Number.isInteger(item.price),
  );
}

function isAvailabilityResponse(value: unknown): value is { slots: AvailabilitySlot[] } {
  return typeof value === "object" && value !== null && "slots" in value &&
    Array.isArray(value.slots) && value.slots.every((slot: unknown) =>
      typeof slot === "object" && slot !== null &&
      "start" in slot && typeof slot.start === "string" &&
      "end" in slot && typeof slot.end === "string",
    );
}

function isBookingChallengeResponse(value: unknown): value is { token: string } {
  return typeof value === "object" && value !== null &&
    "token" in value && typeof value.token === "string";
}

function isCreatedAppointmentResponse(value: unknown): value is { appointment: CreatedAppointment } {
  if (typeof value !== "object" || value === null || !("appointment" in value)) return false;
  const appointment = value.appointment;
  return typeof appointment === "object" && appointment !== null &&
    "id" in appointment && typeof appointment.id === "string" &&
    "barberId" in appointment && typeof appointment.barberId === "string" &&
    "serviceId" in appointment && typeof appointment.serviceId === "string" &&
    "customerName" in appointment && typeof appointment.customerName === "string" &&
    "barberName" in appointment && typeof appointment.barberName === "string" &&
    "serviceName" in appointment && typeof appointment.serviceName === "string" &&
    "startAt" in appointment && typeof appointment.startAt === "string" &&
    Number.isFinite(Date.parse(appointment.startAt)) &&
    "endAt" in appointment && typeof appointment.endAt === "string" &&
    Number.isFinite(Date.parse(appointment.endAt)) &&
    "durationMinutes" in appointment && Number.isInteger(appointment.durationMinutes) &&
    "price" in appointment && Number.isInteger(appointment.price) &&
    "status" in appointment && appointment.status === "BOOKED";
}

function isCampaignService(service: BookingService) {
  return service.name === "Saç + Sakal + Bakım";
}

const initialDraft: BookingDraft = { barberId: "", serviceId: "", date: "", time: "", name: "", phone: "" };
const weekdays = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const bookingTimeZone = "Europe/Istanbul";

function localDateValue(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: bookingTimeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function addCalendarDays(dateValue: string, days: number) {
  const [year, month, day] = dateValue.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function dateWindowError(dateValue: string, todayValue: string) {
  if (dateValue < todayValue) return "Geçmiş bir tarih seçilemez.";
  if (dateValue > addCalendarDays(todayValue, 7)) return "En fazla 7 gün sonrasına randevu seçebilirsiniz.";
  return "";
}

function getPhoneError(phone: string) {
  if (!phone) return "Telefon numarası zorunludur.";
  if (!/^5\d{9}$/.test(phone)) return "+90'dan sonra 5 ile başlayan 10 rakam girin.";
  return "";
}

function formatNationalPhone(digits: string) {
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 10)}`;
}

function caretAfterDigitCount(formatted: string, digitCount: number) {
  if (digitCount === 0) return 0;
  let seen = 0;
  for (let index = 0; index < formatted.length; index += 1) {
    if (/\d/.test(formatted[index])) seen += 1;
    if (seen === digitCount) return index + 1;
  }
  return formatted.length;
}

function capitalizeName(value: string) {
  return value.replace(/^\s+/, "").replace(/(^|\s)(\S)/gu, (_, spacing: string, letter: string) => `${spacing}${letter.toLocaleUpperCase("tr-TR")}`);
}

function displayDate(dateValue: string) {
  if (!dateValue) return "";
  const [year, month, day] = dateValue.split("-").map(Number);
  return new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: bookingTimeZone }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function displayAppointmentTime(value: string) {
  return new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: bookingTimeZone,
  }).format(new Date(value));
}

function BookingPrivacyNotice() {
  return (
    <section className="booking-privacy-notice" aria-labelledby="booking-privacy-title">
      <p className="booking-privacy-kicker">KİŞİSEL VERİLER HAKKINDA</p>
      <h3 id="booking-privacy-title">KVKK aydınlatma bilgisi</h3>
      <p className="booking-privacy-lead">
        Bu bilgilendirme, randevu talebinizde işlenen veriler hakkındadır; açık rıza talebi değildir.
        Berber, hizmet ve tarih seçimleri müsait saatleri göstermek için son onaydan önce sunucuya iletilir; bu sorgu randevu oluşturmaz. Ad ve telefon bilgileri oluşturma isteğiyle son onayda gönderilir.
      </p>
      <dl>
        <div>
          <dt>Veri sorumlusu</dt>
          <dd>[İşletmenin resmi unvanı, adresi ve iletişim bilgileri işletme tarafından eklenmelidir.]</dd>
        </div>
        <div>
          <dt>İşlenen veriler</dt>
          <dd>Ad ve soyad, telefon numarası, seçilen berber/hizmet ve randevu tarih-saat bilgileri. Güvenlik amacıyla uygulama veritabanında IP adresinden HMAC ile üretilmiş bir değer ve form güvenlik kayıtları da işlenebilir.</dd>
        </div>
        <div>
          <dt>Amaçlar</dt>
          <dd>Randevu talebini almak ve yönetmek, randevu hizmetini sunmak, randevu hakkında iletişim kurmak ve kötüye kullanım girişimlerini önlemek/güvenlik kayıtlarını tutmak.</dd>
        </div>
        <div>
          <dt>Hukuki sebepler</dt>
          <dd>[Her amaç ve veri grubu için uygulanacak KVKK hukuki sebepleri işletme tarafından değerlendirilip eklenmelidir; burada hukuki sebep varsayılmamıştır.]</dd>
        </div>
        <div>
          <dt>Aktarım</dt>
          <dd>
            Veriler, yetkili işletme personeli ile randevu sisteminin barındırma/veritabanı hizmet sağlayıcılarına aktarılabilir; sağlayıcı ve veri konumu bilgileri işletme tarafından açıklanmalıdır.
            İşletme WhatsApp ile iletişim kurmayı seçerse telefon numaranız ve açılan/düzenlenen mesaj WhatsApp hizmetine iletilir. Mesaj kendiliğinden gönderilmez.
          </dd>
        </div>
        <div>
          <dt>Saklama ve haklar</dt>
          <dd>
            [Verilerin saklama ve imha süreleri ile veri sorumlusuna başvuru kanalı/adresi işletme tarafından eklenmelidir.]
            KVKK’nın 11. maddesi kapsamında verilerinizin işlenip işlenmediğini ve işlenme bilgilerini öğrenme; amacını ve aktarım yapılan tarafları öğrenme; eksik/yanlış verilerin düzeltilmesini; kanundaki koşullarda silinmesini/yok edilmesini ve bu işlemlerin aktarım yapılanlara bildirilmesini isteme; münhasıran otomatik analiz sonucuna itiraz etme ve kanuna aykırı işleme nedeniyle zararın giderilmesini talep etme haklarınız bulunur.
          </dd>
        </div>
      </dl>
      <p className="booking-privacy-completion">
        Bu metindeki köşeli parantezli işletme bilgileri yayından önce tamamlanmalıdır. Randevu için gerekmeyen pazarlama izni istenmez.
      </p>
    </section>
  );
}

export default function BookingFlow() {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<BookingDraft>(initialDraft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [barbers, setBarbers] = useState<Barber[]>([]);
  const [barbersLoading, setBarbersLoading] = useState(true);
  const [barbersError, setBarbersError] = useState("");
  const [barberServicesState, setBarberServicesState] = useState<
    | { barberId: string; status: "success"; services: BookingService[] }
    | { barberId: string; status: "error"; error: string }
    | null
  >(null);
  const [availabilityState, setAvailabilityState] = useState<AvailabilityState | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState("");
  const [createdAppointment, setCreatedAppointment] = useState<CreatedAppointment | null>(null);
  const [today, setToday] = useState("");
  const [bookingFormToken, setBookingFormToken] = useState("");
  const [bookingSecurityError, setBookingSecurityError] = useState("");
  const [calendarMonth, setCalendarMonth] = useState<CalendarMonth>({ year: 2000, month: 0 });

  async function refreshBookingChallenge(signal?: AbortSignal) {
    const response = await fetch("/api/booking-challenge", {
      cache: "no-store",
      signal,
    });
    const result: unknown = await response.json();
    if (!response.ok || !isBookingChallengeResponse(result)) {
      throw new Error("Booking challenge could not be loaded.");
    }
    setBookingFormToken(result.token);
    setBookingSecurityError("");
  }

  useEffect(() => {
    const controller = new AbortController();

    async function loadBookingChallenge() {
      try {
        await refreshBookingChallenge(controller.signal);
      } catch {
        if (!controller.signal.aborted) {
          setBookingSecurityError("Randevu güvenlik doğrulaması alınamadı. Lütfen sayfayı yenileyin.");
        }
      }
    }

    void loadBookingChallenge();
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const controller = new AbortController();

    async function loadBarbers() {
      try {
        const response = await fetch("/api/barbers", { signal: controller.signal });
        if (!response.ok) throw new Error("Barber API request failed.");

        const result: unknown = await response.json();
        if (!isBarberArray(result)) {
          throw new Error("Barber API returned an invalid response.");
        }

        setBarbers(result);
      } catch {
        if (!controller.signal.aborted) {
          setBarbersError("Berber listesi şu anda yüklenemiyor. Lütfen daha sonra tekrar deneyin.");
        }
      } finally {
        if (!controller.signal.aborted) setBarbersLoading(false);
      }
    }

    void loadBarbers();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!draft.barberId) return;

    const controller = new AbortController();

    async function loadServices() {
      try {
        const params = new URLSearchParams({ barberId: draft.barberId });
        const response = await fetch(`/api/services?${params.toString()}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Service API request failed.");

        const result: unknown = await response.json();
        if (!isServiceArray(result)) throw new Error("Service API returned an invalid response.");
        setBarberServicesState({ barberId: draft.barberId, status: "success", services: result });
      } catch {
        if (!controller.signal.aborted) {
          setBarberServicesState({
            barberId: draft.barberId,
            status: "error",
            error: "Bu berberin hizmet listesi şu anda yüklenemiyor. Lütfen tekrar deneyin.",
          });
        }
      }
    }

    void loadServices();
    return () => controller.abort();
  }, [draft.barberId]);

  const currentBarberServices = barberServicesState?.barberId === draft.barberId ? barberServicesState : null;
  const services = currentBarberServices?.status === "success" ? currentBarberServices.services : [];
  const servicesLoading = Boolean(draft.barberId) && currentBarberServices === null;
  const servicesError = currentBarberServices?.status === "error" ? currentBarberServices.error : "";
  const selectedBarber = barbers.find((barber) => barber.id === draft.barberId);
  const selectedService = services.find((service) => service.id === draft.serviceId);
  const availabilityKey = JSON.stringify([draft.barberId, draft.serviceId, draft.date]);
  const currentAvailability = availabilityState?.key === availabilityKey ? availabilityState : null;
  const availabilitySlots = currentAvailability?.status === "success" ? currentAvailability.slots : [];
  const availabilityLoading = step === 3 && (currentAvailability === null || currentAvailability.status === "loading");
  const availabilityError = currentAvailability?.status === "error" ? currentAvailability.error : "";
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadAvailability() {
      try {
        await Promise.resolve();
        if (!active || controller.signal.aborted || step !== 3) return;

        if (!draft.barberId || !draft.serviceId || !draft.date) {
          setAvailabilityState({ key: availabilityKey, status: "error", error: "Müsait saatleri görmek için berber, hizmet ve tarih seçin." });
          return;
        }

        const todayValue = localDateValue(new Date());
        const rangeError = dateWindowError(draft.date, todayValue);
        if (rangeError) {
          setAvailabilityState({ key: availabilityKey, status: "error", error: rangeError });
          return;
        }

        setAvailabilityState({ key: availabilityKey, status: "loading" });
        const params = new URLSearchParams({
          barberId: draft.barberId,
          serviceId: draft.serviceId,
          date: draft.date,
        });
        const response = await fetch(`/api/availability?${params.toString()}`, { signal: controller.signal });
        const result: unknown = await response.json();
        if (!response.ok) {
          const message = typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
            ? result.error
            : "Müsait saatler yüklenemedi. Lütfen tekrar deneyin.";
          throw new Error(message);
        }
        if (!isAvailabilityResponse(result)) throw new Error("Müsait saat yanıtı beklenen biçimde değil.");

        if (!active || controller.signal.aborted) return;
        setAvailabilityState({ key: availabilityKey, status: "success", slots: result.slots });
        setDraft((current) => current.time && !result.slots.some((slot) => slot.start === current.time)
          ? { ...current, time: "" }
          : current);
      } catch (error) {
        if (active && !controller.signal.aborted) {
          setAvailabilityState({
            key: availabilityKey,
            status: "error",
            error: error instanceof Error ? error.message : "Müsait saatler yüklenemedi. Lütfen tekrar deneyin.",
          });
        }
      }
    }

    void loadAvailability();
    return () => {
      active = false;
      controller.abort();
    };
  }, [availabilityKey, draft.barberId, draft.date, draft.serviceId, step]);
  const calendarCells = useMemo(() => {
    const { year, month } = calendarMonth;
    const firstWeekday = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return [...Array<number | null>(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, index) => index + 1)];
  }, [calendarMonth]);

  function select<K extends keyof BookingDraft>(key: K, value: BookingDraft[K]) {
    setDraft((current) => ({
      ...current,
      [key]: value,
      ...(key === "barberId" || key === "serviceId" || key === "date" ? { time: "" } : {}),
    }));
    setErrors((current) => ({ ...current, [key]: "", time: "" }));
  }

  function validateCurrentStep() {
    const nextErrors: Record<string, string> = {};
    if (step === 0 && !draft.barberId) nextErrors.barberId = "Devam etmek için bir berber seçin.";
    if (step === 1 && !draft.serviceId) nextErrors.serviceId = "Devam etmek için bir hizmet seçin.";
    if (step === 2) {
      if (!draft.date) nextErrors.date = "Lütfen bir tarih seçin.";
      else {
        const todayValue = localDateValue(new Date());
        setToday(todayValue);
        const rangeError = dateWindowError(draft.date, todayValue);
        if (rangeError) nextErrors.date = rangeError;
      }
    }
    if (step === 3 && !draft.time) nextErrors.time = "Devam etmek için bir saat seçin.";
    else if (step === 3 && (!availabilitySlots.some((slot) => slot.start === draft.time) || currentAvailability?.status !== "success")) {
      nextErrors.time = "Seçilen saat artık müsait değil. Lütfen başka bir saat seçin.";
    }
    if (step === 4) {
      const nameParts = draft.name.trim().split(/\s+/).filter(Boolean);
      if (nameParts.length === 0) nextErrors.name = "Ad ve soyad alanı zorunludur.";
      else if (nameParts.length < 2) nextErrors.name = "Lütfen soyadınızı da girin.";
      const phoneError = getPhoneError(draft.phone);
      if (phoneError) nextErrors.phone = phoneError;
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  function goForward(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!validateCurrentStep()) return;
    if (step === 1) {
      const todayValue = localDateValue(new Date());
      const [year, month] = todayValue.split("-").map(Number);
      setToday(todayValue);
      if (!draft.date) setCalendarMonth({ year, month: month - 1 });
    }
    setStep((current) => Math.min(current + 1, stepNames.length - 1));
  }

  function goBack() {
    setErrors({});
    setSubmissionError("");
    setStep((current) => Math.max(current - 1, 0));
  }

  async function submitAppointment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || createdAppointment) return;

    if (!bookingFormToken) {
      setSubmissionError(bookingSecurityError || "Randevu güvenlik doğrulaması yükleniyor. Lütfen biraz sonra tekrar deneyin.");
      return;
    }

    if (
      !selectedBarber ||
      !selectedService ||
      !draft.date ||
      !draft.time ||
      !availabilitySlots.some((slot) => slot.start === draft.time)
    ) {
      setSubmissionError("Randevu bilgileriniz eksik veya seçilen saat artık müsait değil. Lütfen seçimlerinizi kontrol edin.");
      return;
    }

    const formData = new FormData(event.currentTarget);
    const honeypot = formData.get("company_website");
    setIsSubmitting(true);
    setSubmissionError("");

    try {
      const response = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          barberId: draft.barberId,
          serviceId: draft.serviceId,
          date: draft.date,
          startTime: draft.time,
          customerName: draft.name.trim(),
          customerPhone: `+90${draft.phone}`,
          bookingFormToken,
          company_website: typeof honeypot === "string" ? honeypot : "",
        }),
      });
      const result: unknown = await response.json().catch(() => null);

      if (response.status === 409) {
        setSubmissionError("Seçilen saat artık müsait değil. Lütfen geri dönüp başka bir saat seçin.");
        return;
      }
      if (response.status === 429) {
        const message = typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
          ? result.error
          : "Randevu deneme sınırına ulaşıldı. Lütfen daha sonra tekrar deneyin.";
        setSubmissionError(message);
        return;
      }
      if (response.status === 503) {
        const message = typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
          ? result.error
          : "Randevu güvenlik kontrolü şu anda kullanılamıyor. Lütfen daha sonra tekrar deneyin.";
        setSubmissionError(message);
        return;
      }
      if (response.status === 404) {
        setSubmissionError("Seçtiğiniz berber veya hizmet artık kullanılamıyor. Lütfen seçimlerinizi güncelleyin.");
        return;
      }
      if (response.status === 400 || response.status === 422) {
        const message = typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
          ? result.error
          : "Bilgileriniz doğrulanamadı. Lütfen randevu bilgilerinizi kontrol edin.";
        setSubmissionError(message);
        return;
      }
      if (response.status !== 201 || !isCreatedAppointmentResponse(result)) {
        setSubmissionError("Randevu şu anda oluşturulamadı. Lütfen daha sonra tekrar deneyin.");
        return;
      }

      setCreatedAppointment(result.appointment);
    } catch {
      setSubmissionError("Sunucuya ulaşılamadı. Lütfen bağlantınızı kontrol edip tekrar deneyin.");
    } finally {
      try {
        await refreshBookingChallenge();
      } catch {
        setBookingFormToken("");
        setBookingSecurityError("Randevu güvenlik doğrulaması yenilenemedi. Lütfen sayfayı yenileyin.");
      }
      setIsSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (step === stepNames.length - 1) {
      void submitAppointment(event);
      return;
    }
    goForward(event);
  }

  function changeDate(value: string) {
    const todayValue = localDateValue(new Date());
    setToday(todayValue);
    const rangeError = value ? dateWindowError(value, todayValue) : "";
    if (rangeError) {
      select("date", "");
      setErrors((current) => ({ ...current, date: rangeError }));
      return;
    }
    select("date", value);
    if (value) {
      const [year, month] = value.split("-").map(Number);
      setCalendarMonth({ year, month: month - 1 });
    }
  }

  function changeName(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    const formatted = capitalizeName(input.value);
    const formattedStart = capitalizeName(input.value.slice(0, start)).length;
    const formattedEnd = capitalizeName(input.value.slice(0, end)).length;
    select("name", formatted);
    requestAnimationFrame(() => {
      input.setSelectionRange(formattedStart, formattedEnd);
    });
  }

  function finishName() {
    select("name", draft.name.trim());
  }

  function changePhone(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const caret = input.selectionStart ?? input.value.length;
    const digitsBeforeCaret = input.value.slice(0, caret).replace(/\D/g, "").length;
    const digits = input.value.replace(/\D/g, "").slice(0, 10);
    const formatted = formatNationalPhone(digits);
    select("phone", digits);
    requestAnimationFrame(() => {
      input.setSelectionRange(caretAfterDigitCount(formatted, Math.min(digitsBeforeCaret, digits.length)), caretAfterDigitCount(formatted, Math.min(digitsBeforeCaret, digits.length)));
    });
  }

  function chooseCalendarDate(day: number) {
    const value = `${calendarMonth.year}-${String(calendarMonth.month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    changeDate(value);
  }

  return (
    <main className="booking-page">
      <header className="site-header">
        <div className="shell header-inner">
          <Link className="brand" href="/" aria-label="BarberBook ana sayfa">
            <span className="brand-mark">B<span>.</span></span>
            <span className="brand-name">BARBER<span>BOOK</span></span>
          </Link>
          <Link className="booking-back-home" href="/">← Ana sayfaya dön</Link>
        </div>
      </header>

      <div className="booking-shell">
        <div className="booking-heading">
          <p className="eyebrow"><span className="eyebrow-line"></span> BARBERBOOK · RANDEVU</p>
          <h1>{createdAppointment ? <>Randevunuz <em>oluşturuldu.</em></> : <>Size göre bir <em>zaman.</em></>}</h1>
          <p>{createdAppointment ? "Randevu bilgileriniz başarıyla kaydedildi." : "Berberinizi ve hizmetinizi seçerek randevu önizlemesi oluşturun."}</p>
        </div>

        <aside className="booking-preview-notice" aria-label="Önizleme hakkında bilgi">
          <span aria-hidden="true">✳</span>
          <p><strong>{createdAppointment ? "Randevunuz kaydedildi" : "Randevu önizlemesi"}</strong> · {createdAppointment ? "Randevu bilgileriniz aşağıda." : "Saatler mevcut kayıtlarla kontrol edilir; randevu yalnızca son onayınızdan sonra kaydedilir."}</p>
        </aside>

        <section className="booking-panel" aria-label={createdAppointment ? "Oluşturulan randevu özeti" : "Randevu adımları"}>
          <ol className="booking-steps" aria-label="Randevu adımları">
            {stepNames.map((name, index) => (
              <li className={index === step ? "active" : index < step ? "complete" : ""} key={name} aria-current={index === step ? "step" : undefined}>
                <span className="step-number">{index < step ? "✓" : `0${index + 1}`}</span>
                <span className="step-name">{name}</span>
              </li>
            ))}
          </ol>

          <form className="booking-content" onSubmit={handleSubmit} noValidate>
            <div className="booking-honeypot" aria-hidden="true">
              <label htmlFor="company-website">Website</label>
              <input id="company-website" name="company_website" type="text" tabIndex={-1} autoComplete="off" />
            </div>
            <div className="booking-step-heading">
              <div><span className="booking-step-count">ADIM 0{step + 1} / 06</span><h2>{createdAppointment ? "Randevunuz oluşturuldu" : step === 5 ? "Seçimlerinizi kontrol edin" : stepNames[step]}</h2></div>
              <p>{createdAppointment ? "Randevu özetiniz aşağıda yer alıyor." : stepHints[step]}</p>
            </div>

            {step === 0 && (barbersLoading ? (
              <p className="field-help" role="status" aria-live="polite">Berber listesi yükleniyor…</p>
            ) : barbersError ? (
              <p className="field-error" role="alert">{barbersError}</p>
            ) : barbers.length === 0 ? (
              <p className="field-help" role="status">Şu anda aktif berber bulunmuyor.</p>
            ) : (
              <fieldset role="radiogroup" className="choice-grid barber-grid"><legend className="visually-hidden">Berber seçin</legend>
                {barbers.map((barber, index) => <button type="button" role="radio" aria-checked={draft.barberId === barber.id} className={`choice-card barber-choice ${draft.barberId === barber.id ? "selected" : ""}`} key={barber.id} onClick={() => select("barberId", barber.id)}><span className="choice-index">BERBER · 0{index + 1}</span><span className="barber-avatar" aria-hidden="true">{barber.name.slice(-1)}</span><strong>{barber.name}</strong><span className="choice-detail">Usta berber</span></button>)}
              </fieldset>
            ))}

            {step === 1 && (servicesLoading ? (
              <p className="field-help" role="status" aria-live="polite">Hizmet listesi yükleniyor…</p>
            ) : servicesError ? (
              <p className="field-error" role="alert">{servicesError}</p>
            ) : services.length === 0 ? (
              <p className="field-help" role="status">Şu anda aktif hizmet bulunmuyor.</p>
            ) : (
              <fieldset role="radiogroup" className="choice-grid service-choice-grid"><legend className="visually-hidden">Hizmet seçin</legend>
                {services.map((service, index) => {
                  const campaign = isCampaignService(service);
                  return <button type="button" role="radio" aria-checked={draft.serviceId === service.id} className={`choice-card service-choice ${draft.serviceId === service.id ? "selected" : ""} ${campaign ? "campaign-choice" : ""}`} key={service.id} onClick={() => select("serviceId", service.id)}><span className="choice-index">HİZMET · 0{index + 1}</span>{campaign && <span className="campaign-label">Kampanyalı Paket</span>}<strong>{service.name}</strong><span className="choice-detail">{formatDuration(service.durationMinutes)}</span><span className="choice-price">{formatPrice(service.price)}</span></button>;
                })}
              </fieldset>
            ))}

            {step === 2 && <div className="calendar-step"><div className="calendar-head"><button type="button" aria-label="Önceki ay" disabled={Boolean(today && calendarMonth.year === Number(today.slice(0, 4)) && calendarMonth.month === Number(today.slice(5, 7)) - 1)} onClick={() => setCalendarMonth((month) => { const previous = new Date(Date.UTC(month.year, month.month - 1, 1)); return { year: previous.getUTCFullYear(), month: previous.getUTCMonth() }; })}>←</button><h3>{new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric", timeZone: bookingTimeZone }).format(new Date(Date.UTC(calendarMonth.year, calendarMonth.month, 1, 12)))}</h3><button type="button" aria-label="Sonraki ay" onClick={() => setCalendarMonth((month) => { const next = new Date(Date.UTC(month.year, month.month + 1, 1)); return { year: next.getUTCFullYear(), month: next.getUTCMonth() }; })}>→</button></div><div className="calendar-grid" role="group" aria-label="Tarih seçimi">{weekdays.map((day) => <span className="calendar-weekday" key={day}>{day}</span>)}{calendarCells.map((day, index) => day === null ? <span className="calendar-empty" key={`empty-${index}`} aria-hidden="true"></span> : (() => { const dateValue = `${calendarMonth.year}-${String(calendarMonth.month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`; const isPast = Boolean(today && dateValue < today); const isFutureLocked = Boolean(today && dateValue > addCalendarDays(today, 7)); const isDateDisabled = isPast || isFutureLocked; const isSelected = draft.date === dateValue; const isToday = Boolean(today && dateValue === today); return <button type="button" aria-pressed={isSelected} aria-label={isFutureLocked ? `${displayDate(dateValue)} — henüz randevuya açılmadı` : displayDate(dateValue)} title={isFutureLocked ? "Henüz randevuya açılmadı" : undefined} disabled={isDateDisabled} className={`calendar-day ${isSelected ? "selected" : ""} ${isToday ? "today" : ""} ${isPast ? "past-date" : ""} ${isFutureLocked ? "future-unavailable" : ""}`} key={dateValue} onClick={() => chooseCalendarDate(day)}>{isFutureLocked && <span className="calendar-lock" aria-hidden="true"><svg viewBox="0 0 12 12" fill="none"><path d="M3.5 5V3.75a2.5 2.5 0 0 1 5 0V5" stroke="currentColor" strokeWidth="1" /><rect x="2.5" y="5" width="7" height="5.5" rx="1" stroke="currentColor" strokeWidth="1" /><path d="M6 7v1.5" stroke="currentColor" strokeWidth="1" /></svg></span>}{day}</button>; })())}</div><p id={errors.date ? "date-error" : "date-help"} className={errors.date ? "field-error" : "field-help"}>{errors.date || (draft.date ? `Seçilen tarih: ${displayDate(draft.date)}` : "Bugün ve sonraki 7 gün içinde bir tarih seçin.")}</p></div>}

            {step === 3 && <div className="time-step"><div className="preview-day"><span>{displayDate(draft.date)}</span><span>{selectedBarber?.name} · {selectedService ? formatDuration(selectedService.durationMinutes) : ""}</span></div><p className="field-help">08:00–20:00 çalışma aralığı · 10 dakikalık başlangıç aralıkları</p>{availabilityLoading ? <p className="field-help" role="status" aria-live="polite">Müsait saatler kontrol ediliyor…</p> : availabilityError ? <p className="field-error" role="alert">{availabilityError}</p> : availabilitySlots.length === 0 ? <p className="field-help" role="status">Bu tarih için uygun müsait saat bulunamadı. Başka bir tarih deneyin.</p> : <><div className="time-grid" role="radiogroup" aria-label="Müsait başlangıç saatleri">
              {availabilitySlots.map((slot) => { const hourStart = slot.start.endsWith(":00"); return <button type="button" role="radio" aria-checked={draft.time === slot.start} className={`time-option ${hourStart ? "hour-start" : ""} ${draft.time === slot.start ? "selected" : ""}`} key={slot.start} onClick={() => select("time", slot.start)}>{slot.start}</button>; })}
            </div><div className="time-legend"><span><i className="legend-hour"></i> Tam saat</span></div><p className="time-disclaimer">Saatler mevcut randevu kayıtlarına göre listelenir; seçim bu aşamada rezervasyon oluşturmaz.</p></>}{errors.time && <p className="field-error" role="alert">{errors.time}</p>}</div>}

            {step === 4 && <>
              <BookingPrivacyNotice />
              <div className="customer-fields">
                <div className="field-group"><label htmlFor="customer-name">Ad ve soyad</label><input id="customer-name" name="name" type="text" autoComplete="name" maxLength={100} value={draft.name} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "name-error" : undefined} onChange={changeName} onBlur={finishName} placeholder="Adınızı ve soyadınızı yazın" />{errors.name && <p id="name-error" className="field-error" role="alert">{errors.name}</p>}</div>
                <div className="field-group"><label htmlFor="customer-phone">Telefon numarası</label><div className="phone-input-wrap"><span className="phone-prefix" aria-hidden="true">+90</span><input id="customer-phone" name="tel-national" type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={12} value={formatNationalPhone(draft.phone)} aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? "phone-error" : "phone-help"} onChange={changePhone} onKeyDown={(event) => { if (event.ctrlKey || event.metaKey || event.altKey || ["Backspace", "Delete", "Tab", "Enter", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) || /^\d$/.test(event.key)) return; event.preventDefault(); }} placeholder="5__ ___ ____" /><span className="visually-hidden">Ülke kodu +90 sabittir. 5 ile başlayan 10 rakam girin.</span></div><p id={errors.phone ? "phone-error" : "phone-help"} className={errors.phone ? "field-error" : "field-help"}>{errors.phone || "+90 sabit ülke kodudur; 5 ile başlayan 10 rakam girin. Ad ve telefonunuz, son onayınıza kadar bu sayfada kalır; randevu isteği son onayla sunucuya gönderilir."}</p></div>
              </div>
            </>}

            {step === 5 && <>
              <BookingPrivacyNotice />
              <div className="summary-card">
              <div className="summary-notice" role={createdAppointment ? "status" : undefined}>
                {createdAppointment ? "Randevu başarıyla oluşturuldu." : "Bu, henüz kaydedilmemiş bir randevu önizlemesidir."}
              </div>
              <dl>
                <div><dt>Berber</dt><dd>{createdAppointment?.barberName ?? selectedBarber?.name}</dd></div>
                <div><dt>Hizmet</dt><dd>{createdAppointment?.serviceName ?? selectedService?.name}{selectedService && isCampaignService(selectedService) && <span className="summary-campaign">Kampanyalı Paket</span>}</dd></div>
                <div><dt>Süre</dt><dd>{formatDuration(createdAppointment?.durationMinutes ?? selectedService?.durationMinutes ?? 0)}</dd></div>
                <div><dt>Fiyat</dt><dd className="summary-price">{formatPrice(createdAppointment?.price ?? selectedService?.price ?? 0)}</dd></div>
                <div><dt>Tarih</dt><dd>{createdAppointment ? displayDate(localDateValue(new Date(createdAppointment.startAt))) : displayDate(draft.date)}</dd></div>
                <div><dt>Saat</dt><dd>{createdAppointment ? `${displayAppointmentTime(createdAppointment.startAt)}–${displayAppointmentTime(createdAppointment.endAt)}` : `${draft.time}–${selectedService ? (() => { const [hours, minutes] = draft.time.split(":").map(Number); const end = hours * 60 + minutes + selectedService.durationMinutes; return `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`; })() : ""}`}</dd></div>
                <div><dt>Müşteri</dt><dd>{createdAppointment?.customerName ?? draft.name}</dd></div>
                <div><dt>Telefon</dt><dd>+90 {formatNationalPhone(draft.phone)}</dd></div>
                {createdAppointment && <><div><dt>Randevu numarası</dt><dd>{createdAppointment.id}</dd></div><div><dt>Durum</dt><dd>Kaydedildi</dd></div></>}
              </dl>
              </div>
            </>}

            {submissionError && <p className="field-error" role="alert">{submissionError}</p>}
            <div className="booking-controls">
              {step > 0 && !createdAppointment ? <button type="button" className="booking-previous" disabled={isSubmitting} onClick={goBack}>← <span>Geri</span></button> : <span></span>}
              {step < stepNames.length - 1 && <button type="submit" className="button booking-next">{step === 4 ? "Özeti Görüntüle" : "Devam Et"} <span aria-hidden="true">→</span></button>}
              {step === stepNames.length - 1 && !createdAppointment && <button type="submit" className="button booking-next" disabled={isSubmitting} aria-busy={isSubmitting}>{isSubmitting ? "Randevu oluşturuluyor…" : "Randevuyu Onayla"} {!isSubmitting && <span aria-hidden="true">→</span>}</button>}
            </div>
          </form>
        </section>
        <p className="booking-footer-note">{createdAppointment ? "Randevu kaydınız tamamlandı." : "Ad ve telefon bilgileriniz bu sayfada kalır. Randevu oluşturma isteği yalnızca son onay düğmesine bastığınızda gönderilir; kayıt başarılı olduğunda randevunuz oluşturulur."}</p>
      </div>
    </main>
  );
}
