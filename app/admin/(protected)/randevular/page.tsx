import styles from "../../admin.module.css";

export default function AdminAppointmentsPage() {
  return (
    <section className={styles.pageHeading} aria-labelledby="appointments-title">
      <p className={styles.eyebrow}>YÖNETİM · RANDEVULAR</p>
      <h1 id="appointments-title">Randevular</h1>
      <div className={styles.emptyState}>
        <span className={styles.emptyIcon} aria-hidden="true">✳</span>
        <h2>Randevu listesi sıradaki adımda</h2>
        <p>Bu alan, randevu listeleme ve detay yönetimi geliştirildiğinde kullanılacak.</p>
      </div>
    </section>
  );
}
