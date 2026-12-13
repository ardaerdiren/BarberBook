import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { getDisplayAppointmentStatus } from "@/app/lib/admin/appointment-status";
import { buildAppointmentWhatsAppDraft } from "@/app/lib/admin/appointment-messaging";
import styles from "../../admin.module.css";
import AppointmentsList, { type AppointmentListItem } from "./appointments-list";
import BookingSettingsControl from "./booking-settings-control";

type AppointmentStatusFilter = "all" | "BOOKED" | "COMPLETED" | "CANCELLED" | "NO_SHOW" | "archived";
type PageSearchParams = Promise<{
  status?: string | string[];
  page?: string | string[];
}>;

const appointmentsPerPage = 20;

const statusFilters: Array<{ value: AppointmentStatusFilter; label: string }> = [
  { value: "all", label: "Tümü" },
  { value: "BOOKED", label: "Aktif / durum bekliyor" },
  { value: "COMPLETED", label: "Tamamlananlar" },
  { value: "CANCELLED", label: "İptal edilenler" },
  { value: "NO_SHOW", label: "Gelmedi" },
  { value: "archived", label: "Arşivlenenler" },
];

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function getStatusFilter(value: string | undefined): AppointmentStatusFilter {
  return value === "BOOKED" || value === "COMPLETED" || value === "CANCELLED" || value === "NO_SHOW" || value === "archived"
    ? value
    : "all";
}

function getRequestedPage(value: string | undefined) {
  if (!value || !/^\d{1,9}$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

function appointmentsHref(status: AppointmentStatusFilter, page = 1) {
  const query = new URLSearchParams();
  if (status !== "all") query.set("status", status);
  if (page > 1) query.set("page", String(page));
  const search = query.toString();
  return search ? `/admin/randevular?${search}` : "/admin/randevular";
}

async function loadAppointmentPage(
  status: AppointmentStatusFilter,
  requestedPage: number,
) {
  try {
    const where = status === "archived"
      ? { archivedAt: { not: null } }
      : { archivedAt: null, ...(status === "all" ? {} : { status }) };
    const totalCount = await prisma.appointment.count({ where });
    const pageCount = Math.max(1, Math.ceil(totalCount / appointmentsPerPage));
    const currentPage = Math.min(requestedPage, pageCount);
    const appointments = await prisma.appointment.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (currentPage - 1) * appointmentsPerPage,
      take: appointmentsPerPage,
      select: {
        id: true,
        customerName: true,
        barberName: true,
        serviceName: true,
        startAt: true,
        endAt: true,
        createdAt: true,
        price: true,
        durationMinutes: true,
        status: true,
        completedAt: true,
        archivedAt: true,
        customer: { select: { phone: true } },
      },
    });

    return { ok: true as const, totalCount, pageCount, currentPage, appointments };
  } catch {
    console.error("Admin appointments could not be loaded.");
    return { ok: false as const };
  }
}

export default function AdminAppointmentsPage({
  searchParams,
}: {
  searchParams: PageSearchParams;
}) {
  return (
    <section className={styles.appointmentsPage} aria-labelledby="appointments-title">
      <header className={styles.appointmentsHeading}>
        <div>
          <p className={styles.eyebrow}>YÖNETİM · RANDEVULAR</p>
          <h1 id="appointments-title">Randevular</h1>
        </div>
        <p className={styles.appointmentsIntro}>Tüm randevuları görüntüleyin ve durumlarına göre filtreleyin.</p>
      </header>

      <Suspense fallback={<BookingSettingsLoading />}>
        <BookingSettingsPanel />
      </Suspense>

      <Suspense fallback={<AppointmentsLoading />}>
        <AppointmentList searchParams={searchParams} />
      </Suspense>
    </section>
  );
}

async function BookingSettingsPanel() {
  await connection();
  const result = await loadBookingSetting();

  if (result.kind === "missing") {
    return (
      <p className={styles.bookingSettingsUnavailable} role="alert">
        Online randevu ayarı bulunamadı. Gerekli veritabanı migration’ını kontrol edin.
      </p>
    );
  }

  if (result.kind === "error") {
    return (
      <p className={styles.bookingSettingsUnavailable} role="alert">
        Online randevu ayarı yüklenemedi. Veritabanı migration’ı uygulanmış olmalıdır.
      </p>
    );
  }

  return (
    <BookingSettingsControl
      key={result.enabled ? "enabled" : "disabled"}
      initialEnabled={result.enabled}
    />
  );
}

async function loadBookingSetting(): Promise<
  { kind: "ready"; enabled: boolean } | { kind: "missing" } | { kind: "error" }
> {
  try {
    const setting = await prisma.bookingSetting.findUnique({
      where: { id: "global" },
      select: { onlineBookingEnabled: true },
    });

    return setting
      ? { kind: "ready", enabled: setting.onlineBookingEnabled }
      : { kind: "missing" };
  } catch {
    console.error("Admin online booking setting could not be loaded.");
    return { kind: "error" };
  }
}

function BookingSettingsLoading() {
  return (
    <div className={styles.bookingSettingsUnavailable} role="status" aria-live="polite">
      Online randevu ayarı yükleniyor…
    </div>
  );
}

function AppointmentsLoading() {
  return (
    <div className={styles.appointmentsLoading} role="status" aria-live="polite">
      <span className={styles.loadingSpinner} aria-hidden="true" />
      Randevular yükleniyor…
    </div>
  );
}

async function AppointmentList({ searchParams }: { searchParams: PageSearchParams }) {
  const params = await searchParams;
  const status = getStatusFilter(firstParam(params.status));
  const requestedPage = getRequestedPage(firstParam(params.page));
  const result = await loadAppointmentPage(status, requestedPage);

  if (!result.ok) {
    return (
      <div className={styles.dashboardError} role="alert">
        <p className={styles.eyebrow}>VERİLERE ULAŞILAMADI</p>
        <h2>Randevu listesi yüklenemedi.</h2>
        <p>Veritabanı yanıt vermiyor olabilir. Lütfen biraz sonra yeniden deneyin.</p>
        <Link className={styles.appointmentRetry} href={appointmentsHref(status, requestedPage)}>
          Yeniden dene
        </Link>
      </div>
    );
  }

  const { totalCount, pageCount, currentPage, appointments } = result;
  const now = new Date();
  const listItems: AppointmentListItem[] = appointments.map((appointment) => ({
    id: appointment.id,
    customerName: appointment.customerName,
    phone: appointment.customer.phone,
    barberName: appointment.barberName,
    serviceName: appointment.serviceName,
    startAt: appointment.startAt.toISOString(),
    endAt: appointment.endAt.toISOString(),
    createdAt: appointment.createdAt.toISOString(),
    durationMinutes: appointment.durationMinutes,
    price: appointment.price,
    status: appointment.status,
    completedAt: appointment.completedAt?.toISOString() ?? null,
    archivedAt: appointment.archivedAt?.toISOString() ?? null,
    displayStatus: getDisplayAppointmentStatus(appointment.status, appointment.endAt, now),
    whatsAppDraft: buildAppointmentWhatsAppDraft(appointment.status, appointment.startAt, appointment.endAt, now),
  }));

  return (
      <>
        <div className={styles.appointmentsToolbar}>
          <nav className={styles.appointmentFilters} aria-label="Randevu durumu filtresi">
            {statusFilters.map((filter) => (
              <Link
                className={`${styles.appointmentFilter} ${status === filter.value ? styles.appointmentFilterActive : ""}`}
                href={appointmentsHref(filter.value)}
                aria-current={status === filter.value ? "page" : undefined}
                key={filter.value}
              >
                {filter.label}
              </Link>
            ))}
          </nav>
          <p className={styles.appointmentCount}>
            {totalCount} randevu
          </p>
        </div>

        {appointments.length === 0 ? (
          <div className={styles.dashboardEmpty}>
            <span className={styles.emptyIcon} aria-hidden="true">✳</span>
            <h3>{status === "all" ? "Henüz randevu bulunmuyor" : "Bu filtrede randevu yok"}</h3>
            <p>{status === "all" ? "Randevular oluşturulduğunda burada görüntülenecek." : "Tüm randevuları görmek için filtreyi değiştirebilirsiniz."}</p>
          </div>
        ) : (
          <>
            <AppointmentsList appointments={listItems} />

            {pageCount > 1 && (
              <nav className={styles.appointmentPagination} aria-label="Randevu sayfaları">
                {currentPage > 1 ? (
                  <Link href={appointmentsHref(status, currentPage - 1)} rel="prev">← Önceki</Link>
                ) : <span aria-disabled="true">← Önceki</span>}
                <span className={styles.pageIndicator}>Sayfa {currentPage} / {pageCount}</span>
                {currentPage < pageCount ? (
                  <Link href={appointmentsHref(status, currentPage + 1)} rel="next">Sonraki →</Link>
                ) : <span aria-disabled="true">Sonraki →</span>}
              </nav>
            )}
          </>
        )}
      </>
  );
}
