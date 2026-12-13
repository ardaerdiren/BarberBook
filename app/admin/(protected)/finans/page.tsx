import { unstable_rethrow } from "next/navigation";
import { getAdminFinanceData } from "@/app/lib/admin/finance-data";
import styles from "../../admin.module.css";

const dateTimeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  dateStyle: "medium",
  timeStyle: "short",
});
const priceFormatter = new Intl.NumberFormat("tr-TR", {
  style: "currency",
  currency: "TRY",
  maximumFractionDigits: 0,
});

export default async function AdminFinancePage() {
  let finance;
  try {
    finance = await getAdminFinanceData();
  } catch (error) {
    unstable_rethrow(error);
    console.error("Admin finance data could not be loaded.");
    return (
      <section className={styles.financePage} role="alert">
        <header className={styles.dashboardHeading}>
          <div><p className={styles.eyebrow}>BARBERBOOK · YÖNETİM</p><h1>Finans</h1></div>
        </header>
        <div className={styles.dashboardError}>
          <h2>Finans verileri yüklenemedi.</h2>
          <p>Veritabanı yanıt vermiyor veya randevu tamamlama migration’ı henüz uygulanmadı.</p>
        </div>
      </section>
    );
  }

  const metrics = [
    {
      label: "Bugünkü gelir",
      value: priceFormatter.format(finance.todayRevenue),
      note: `${finance.todayCompletedCount} tamamlanmış randevu · ${finance.todayLabel}`,
      marker: "01",
    },
    {
      label: "Bu ayın geliri",
      value: priceFormatter.format(finance.monthRevenue),
      note: `${finance.monthCompletedCount} tamamlanmış randevu · ${finance.monthLabel}`,
      marker: "02",
    },
    {
      label: "Toplam tamamlanan",
      value: new Intl.NumberFormat("tr-TR").format(finance.lifetimeCompletedCount),
      note: "Yalnızca admin tarafından tamamlandı olarak işaretlenen kayıtlar",
      marker: "03",
    },
  ];

  return (
    <section className={styles.financePage} aria-labelledby="finance-title">
      <header className={styles.dashboardHeading}>
        <div>
          <p className={styles.eyebrow}>BARBERBOOK · YÖNETİM</p>
          <h1 id="finance-title">Finans</h1>
        </div>
        <p className={styles.dashboardDate}>Gelir, randevu başlangıç gününe ve Europe/Istanbul takvimine göre hesaplanır.</p>
      </header>

      <section className={styles.metricGrid} aria-label="Gelir özeti">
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

      <section className={styles.recentSection} aria-labelledby="completed-appointments-title">
        <div className={styles.recentHeading}>
          <div>
            <p className={styles.eyebrow}>GERÇEKLEŞEN HİZMETLER</p>
            <h2 id="completed-appointments-title">Son tamamlanan randevular</h2>
          </div>
          <span className={styles.recentRange}>SON 20 KAYIT</span>
        </div>

        {finance.recentCompletedAppointments.length === 0 ? (
          <div className={styles.dashboardEmpty}>
            <span className={styles.emptyIcon} aria-hidden="true">✳</span>
            <h3>Henüz tamamlanmış randevu yok</h3>
            <p>Geçmiş bir BOOKED randevuyu detaylarından tamamlandı olarak işaretlediğinizde gelir burada görünür.</p>
          </div>
        ) : (
          <ul className={styles.recentList}>
            {finance.recentCompletedAppointments.map((appointment) => (
              <li className={styles.recentItem} key={appointment.id}>
                <div className={styles.recentCustomer}>
                  <span className={styles.rowLabel}>MÜŞTERİ</span>
                  <strong>{appointment.customerName}</strong>
                </div>
                <div className={styles.recentService}>
                  <span className={styles.rowLabel}>HİZMET · BERBER</span>
                  <strong>{appointment.service.name}</strong>
                  <span>{appointment.barber.name}</span>
                </div>
                <div className={styles.recentTime}>
                  <span className={styles.rowLabel}>RANDEVU TARİHİ</span>
                  <time dateTime={appointment.startAt.toISOString()}>{dateTimeFormatter.format(appointment.startAt)}</time>
                </div>
                <div className={styles.recentSnapshot}>
                  <span className={styles.rowLabel}>SÜRE · SNAPSHOT ÜCRET</span>
                  <strong>{appointment.durationMinutes} dk</strong>
                  <span>{priceFormatter.format(appointment.price)}</span>
                </div>
                <div className={styles.financeCompletedAt}>
                  <span className={styles.rowLabel}>TAMAMLANDI</span>
                  <time dateTime={appointment.completedAt?.toISOString()}>
                    {appointment.completedAt ? dateTimeFormatter.format(appointment.completedAt) : "—"}
                  </time>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
