"use client";

import Link from "next/link";
import styles from "./error-state.module.css";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="tr">
      <body>
        <main className={styles.page}>
          <section className={styles.panel} role="alert">
            <p className={styles.eyebrow}>BARBERBOOK · GEÇİCİ HATA</p>
            <h1>Bir sorun oluştu.</h1>
            <p>Sayfa yüklenemedi. Yeniden deneyebilir veya ana sayfaya dönebilirsiniz.</p>
            <div className={styles.actions}>
              <button className={styles.action} type="button" onClick={reset}>Tekrar dene</button>
              <Link className={`${styles.action} ${styles.secondary}`} href="/">Ana sayfa</Link>
            </div>
          </section>
        </main>
      </body>
    </html>
  );
}
