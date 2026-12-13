"use client";

import Link from "next/link";
import styles from "./error-state.module.css";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className={styles.page}>
      <section className={styles.panel} role="alert">
        <p className={styles.eyebrow}>BARBERBOOK · BİR SORUN OLUŞTU</p>
        <h1>Sayfa şu anda açılamıyor.</h1>
        <p>Beklenmeyen bir hata oluştu. Tekrar deneyebilir veya ana sayfaya dönebilirsiniz.</p>
        <div className={styles.actions}>
          <button className={styles.action} type="button" onClick={reset}>Tekrar dene</button>
          <Link className={`${styles.action} ${styles.secondary}`} href="/">Ana sayfa</Link>
        </div>
      </section>
    </main>
  );
}
