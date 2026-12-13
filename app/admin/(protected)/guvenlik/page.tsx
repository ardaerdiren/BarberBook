import Link from "next/link";
import { connection } from "next/server";
import { loadSecurityEventPage, parseSecurityEventFilters, securityEventSeverities, securityEventTypes } from "@/app/lib/admin/security-events";
import type { SecurityEventSeverity, SecurityEventType } from "@/app/lib/admin/security-event-writer";
import styles from "../../admin.module.css";

type PageSearchParams = Promise<{
  type?: string | string[];
  severity?: string | string[];
  sort?: string | string[];
  page?: string | string[];
}>;

const typeLabels: Record<SecurityEventType, string> = {
  BOOKING_IP_LIMIT_EXCEEDED: "Randevu IP sınırı",
  BOOKING_HONEYPOT_TRIGGERED: "Honeypot kontrolü",
  BOOKING_FORM_TOO_FAST: "Hızlı form gönderimi",
  BOOKING_REPEAT_PHONE_BLOCKED: "Telefon randevu sınırı",
  BOOKING_INVALID_REQUEST: "Geçersiz randevu isteği",
  ADMIN_LOGIN_FAILED: "Başarısız admin girişi",
  ADMIN_LOGIN_RATE_LIMIT_EXCEEDED: "Admin giriş sınırı",
  ADMIN_LOGIN_INVALID_REQUEST: "Geçersiz admin giriş isteği",
};

const severityLabels: Record<SecurityEventSeverity, string> = {
  INFO: "Bilgi",
  WARNING: "Uyarı",
  CRITICAL: "Kritik",
};

const actionLabels: Record<string, string> = {
  ip_rate_limit: "IP deneme sınırı",
  honeypot: "Bot form alanı",
  form_too_fast: "Form zaman kontrolü",
  form_token_rejected: "Form doğrulaması",
  request_body_rejected: "İstek gövdesi doğrulaması",
  booking_fields_rejected: "Randevu alanı doğrulaması",
  phone_hourly_limit: "Saatlik telefon sınırı",
  phone_active_limit: "Aktif randevu sınırı",
  phone_name_cooldown: "Müşteri bekleme kuralı",
  credentials_rejected: "Kimlik bilgileri reddedildi",
  login_rate_limit: "Giriş deneme sınırı",
  origin_rejected: "Kaynak doğrulaması",
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function eventHref(filters: { type?: string; severity?: string; sort?: string; page?: number }) {
  const query = new URLSearchParams();
  if (filters.type) query.set("type", filters.type);
  if (filters.severity) query.set("severity", filters.severity);
  if (filters.sort && filters.sort !== "desc") query.set("sort", filters.sort);
  if (filters.page && filters.page > 1) query.set("page", String(filters.page));
  const search = query.toString();
  return search ? `/admin/guvenlik?${search}` : "/admin/guvenlik";
}

const dateTimeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  dateStyle: "medium",
  timeStyle: "short",
});

export default async function AdminSecurityPage({ searchParams }: { searchParams: PageSearchParams }) {
  await connection();
  const params = await searchParams;
  if ([params.type, params.severity, params.sort, params.page].some(Array.isArray)) {
    return <SecurityError message="Filtre parametreleri geçersiz." />;
  }

  const filters = parseSecurityEventFilters({
    eventType: first(params.type),
    severity: first(params.severity),
    sort: first(params.sort),
    page: first(params.page),
  });
  if (!filters) return <SecurityError message="Filtre parametreleri geçersiz." />;

  let result;
  try {
    result = await loadSecurityEventPage(filters);
  } catch {
    console.error("Admin security events could not be loaded.");
    return <SecurityError message="Güvenlik kayıtları yüklenemedi. Veritabanı migration’ı uygulanmış olmalıdır." />;
  }

  return (
    <section className={styles.securityPage} aria-labelledby="security-title">
      <header className={styles.appointmentsHeading}>
        <div>
          <p className={styles.eyebrow}>YÖNETİM · GÜVENLİK</p>
          <h1 id="security-title">Güvenlik kayıtları</h1>
        </div>
        <p className={styles.appointmentsIntro}>Şüpheli istekler ve başarısız girişler. Kişisel bilgiler kaydedilmez.</p>
      </header>

      <form className={styles.securityFilters} method="get">
        <label>
          Olay türü
          <select name="type" defaultValue={filters.eventType ?? ""}>
            <option value="">Tüm olaylar</option>
            {securityEventTypes.map((type) => <option value={type} key={type}>{typeLabels[type]}</option>)}
          </select>
        </label>
        <label>
          Önem seviyesi
          <select name="severity" defaultValue={filters.severity ?? ""}>
            <option value="">Tüm seviyeler</option>
            {securityEventSeverities.map((severity) => <option value={severity} key={severity}>{severityLabels[severity]}</option>)}
          </select>
        </label>
        <label>
          Tarih sırası
          <select name="sort" defaultValue={filters.sort}>
            <option value="desc">En yeni önce</option>
            <option value="asc">En eski önce</option>
          </select>
        </label>
        <button className={styles.appointmentRetry} type="submit">Filtrele</button>
        <Link className={styles.securityClear} href="/admin/guvenlik">Filtreleri temizle</Link>
      </form>

      <div className={styles.securityResultHeading}>
        <p>{result.totalCount} güvenlik kaydı</p>
        <span>Olaylar son görülme zamanına göre sıralanır.</span>
      </div>

      {result.events.length === 0 ? (
        <div className={styles.dashboardEmpty}>
          <span className={styles.emptyIcon} aria-hidden="true">✳</span>
          <h3>{result.totalCount === 0 ? "Henüz güvenlik olayı yok" : "Bu filtrede kayıt bulunamadı"}</h3>
          <p>Yeni kayıtlar oluştuğunda burada görüntülenecek. Kayıt oluşturma müşteri işlemlerini durdurmaz.</p>
        </div>
      ) : (
        <ol className={styles.securityEventList}>
          {result.events.map((event) => {
            return (
              <li className={styles.securityEvent} key={event.id}>
                <div className={styles.securityEventTop}>
                  <div className={styles.securityEventTitle}>
                    <span className={`${styles.securitySeverity} ${styles[`securitySeverity${event.severity}`]}`}>
                      {severityLabels[event.severity as SecurityEventSeverity] ?? "Uyarı"}
                    </span>
                    <h2>{typeLabels[event.eventType as SecurityEventType] ?? "Güvenlik olayı"}</h2>
                    {event.isNew && <span className={styles.securityNew}>YENİ</span>}
                  </div>
                  <time dateTime={event.lastOccurredAt.toISOString()}>{dateTimeFormatter.format(event.lastOccurredAt)}</time>
                </div>
                <p className={styles.securityDescription}>{event.description}</p>
                <div className={styles.securityEventMeta}>
                  {event.action && <span>{actionLabels[event.action] ?? "İşlem kontrolü"}</span>}
                  {event.occurrenceCount > 1 && <span>{event.occurrenceCount} kez · 15 dakikalık toplu kayıt</span>}
                  <span>İlk olay: {dateTimeFormatter.format(event.occurredAt)}</span>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {result.pageCount > 1 && (
        <nav className={styles.appointmentPagination} aria-label="Güvenlik kayıtları sayfaları">
          {result.currentPage > 1
            ? <Link href={eventHref({ type: filters.eventType ?? undefined, severity: filters.severity ?? undefined, sort: filters.sort, page: result.currentPage - 1 })}>← Önceki</Link>
            : <span aria-disabled="true">← Önceki</span>}
          <span className={styles.pageIndicator}>Sayfa {result.currentPage} / {result.pageCount}</span>
          {result.currentPage < result.pageCount
            ? <Link href={eventHref({ type: filters.eventType ?? undefined, severity: filters.severity ?? undefined, sort: filters.sort, page: result.currentPage + 1 })}>Sonraki →</Link>
            : <span aria-disabled="true">Sonraki →</span>}
        </nav>
      )}
    </section>
  );
}

function SecurityError({ message }: { message: string }) {
  return (
    <section className={styles.securityPage} aria-labelledby="security-title">
      <header className={styles.appointmentsHeading}>
        <div><p className={styles.eyebrow}>YÖNETİM · GÜVENLİK</p><h1 id="security-title">Güvenlik kayıtları</h1></div>
      </header>
      <div className={styles.dashboardError} role="alert">
        <h2>{message}</h2>
        <p>Kayıtlar görüntülenemedi; örnek veya sahte veri gösterilmiyor.</p>
      </div>
    </section>
  );
}
