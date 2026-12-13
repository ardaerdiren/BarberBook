import Link from "next/link";
import styles from "./error-state.module.css";

export const metadata = {
  title: "Sayfa bulunamadı | BarberBook",
  description: "Aradığınız sayfa bulunamadı.",
};

export default function NotFound() {
  return (
    <main className={styles.page}>
      <section className={styles.panel}>
        <p className={styles.eyebrow}>BARBERBOOK · 404</p>
        <h1>Bu sayfa bulunamadı.</h1>
        <p>Bağlantı değişmiş veya sayfa kaldırılmış olabilir.</p>
        <div className={styles.actions}>
          <Link className={styles.action} href="/">Ana sayfaya dön</Link>
          <Link className={`${styles.action} ${styles.secondary}`} href="/randevu">Randevu al</Link>
        </div>
      </section>
    </main>
  );
}
