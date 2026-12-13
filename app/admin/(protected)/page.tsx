import { unstable_rethrow } from "next/navigation";
import { getAdminDashboardData } from "@/app/lib/admin/dashboard-data";
import {
  getDisplayAppointmentStatus,
  type AppointmentStatusValue,
} from "@/app/lib/admin/appointment-status";
import styles from "../admin.module.css";

const dateTimeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  dateStyle: "medium",
  timeStyle: "short",
});

function formatPrice(price: number): string {
  return `${new Intl.NumberFormat("tr-TR").format(price)} TL`;
}

function appointmentStatusLabel(status: AppointmentStatusValue, endAt: Date, now: Date): string {
  const displayStatus = getDisplayAppointmentStatus(status, endAt, now);
  if (displayStatus === "cancelled") return "İptal edildi";
  if (displayStatus === "no-show") return "Gelmedi";
  if (displayStatus === "completed") return "Tamamlandı";
  return displayStatus === "requires-completion" ? "Durum bekliyor" : "Aktif";
}

function appointmentStatusClass(status: AppointmentStatusValue, endAt: Date, now: Date): string {
  const displayStatus = getDisplayAppointmentStatus(status, endAt, now);
  if (displayStatus === "cancelled") return styles.statusCancelled;
  if (displayStatus === "no-show") return styles.statusNoShow;
  return displayStatus === "completed" ? styles.statusCompleted : styles.statusBooked;
}

export default async function AdminDashboardPage() {
  let dashboard;

  try {
    dashboard = await getAdminDashboardData();
  } catch (error) {
    unstable_rethrow(error);
    console.error("Admin dashboard data could not be loaded.");

    return (
      <section className={styles.dashboardError} role="alert">
        <p className={styles.eyebrow}>BARBERBOOK · YÖNETİM</p>
        <h1>Veriler şu anda yüklenemiyor.</h1>
        <p>Dashboard bilgileri alınamadı. Biraz sonra sayfayı yeniden deneyin.</p>
      </section>
    );
  }

  const metrics = [
    {
      label: "Bugünkü randevular",
      value: dashboard.todayAppointments,
      note: "Bugün başlayan BOOKED veya COMPLETED randevular",
      marker: "01",
    },
    {
      label: "Aktif randevular",
      value: dashboard.activeAppointments,
      note: "Henüz bitiş zamanı gelmemiş BOOKED randevular",
      marker: "02",
    },
    {
      label: "Toplam iptaller",
      value: dashboard.cancelledAppointments,
      note: "Tüm zamanlardaki CANCELLED randevular",
      marker: "03",
    },
  ];
  const now = new Date();

  return (
    <div className={styles.dashboardPage}>
      <header className={styles.dashboardHeading}>
        <div>
          <p className={styles.eyebrow}>BARBERBOOK · YÖNETİM</p>
          <h1>Dashboard</h1>
        </div>
        <p className={styles.dashboardDate}>{dashboard.todayLabel}</p>
      </header>

      <section className={styles.metricGrid} aria-label="Randevu özeti">
        {metrics.map((metric) => (
          <article className={styles.metricCard} key={metric.label}>
            <div className={styles.metricCardTop}>
              <span className={styles.metricLabel}>{metric.label}</span>
              <span className={styles.metricMarker} aria-hidden="true">{metric.marker}</span>
            </div>
            <strong className={styles.metricValue}>{metric.value}</strong>
            <p className={styles.metricNote}>{metric.note}</p>
          </article>
        ))}
      </section>

      <section className={styles.recentSection} aria-labelledby="recent-appointments-title">
        <div className={styles.recentHeading}>
          <div>
            <p className={styles.eyebrow}>SON HAREKETLER</p>
            <h2 id="recent-appointments-title">Son randevular</h2>
          </div>
          <span className={styles.recentRange}>EN SON 5 KAYIT</span>
        </div>

        {dashboard.recentAppointments.length === 0 ? (
          <div className={styles.dashboardEmpty}>
            <span className={styles.emptyIcon} aria-hidden="true">✳</span>
            <h3>Henüz randevu bulunmuyor</h3>
            <p>Yeni randevular oluşturulduğunda son kayıtlar burada görüntülenecek.</p>
          </div>
        ) : (
          <ul className={styles.recentList}>
            {dashboard.recentAppointments.map((appointment) => (
              <li className={styles.recentItem} key={appointment.id}>
                <div className={styles.recentCustomer}>
                  <span className={styles.rowLabel}>MÜŞTERİ</span>
                  <strong>{appointment.customerName}</strong>
                </div>
                <div className={styles.recentService}>
                  <span className={styles.rowLabel}>HİZMET · BERBER</span>
                  <strong>{appointment.serviceName}</strong>
                  <span>{appointment.barberName}</span>
                </div>
                <div className={styles.recentTime}>
                  <span className={styles.rowLabel}>BAŞLANGIÇ</span>
                  <time dateTime={appointment.startAt.toISOString()}>
                    {dateTimeFormatter.format(appointment.startAt)}
                  </time>
                </div>
                <div className={styles.recentSnapshot}>
                  <span className={styles.rowLabel}>SÜRE · FİYAT</span>
                  <strong>{appointment.durationMinutes} dk</strong>
                  <span>{formatPrice(appointment.price)}</span>
                </div>
                <span
                  className={`${styles.statusBadge} ${appointmentStatusClass(appointment.status, appointment.endAt, now)}`}
                >
                  {appointmentStatusLabel(appointment.status, appointment.endAt, now)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
