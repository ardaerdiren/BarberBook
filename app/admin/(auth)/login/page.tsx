import type { Metadata } from "next";
import Link from "next/link";
import LoginForm from "./login-form";
import styles from "../../admin.module.css";

export const metadata: Metadata = {
  title: "Admin Girişi | BarberBook",
  robots: { index: false, follow: false },
};

export default function AdminLoginPage() {
  return (
    <main className={styles.loginPage}>
      <div className={styles.loginTopbar}>
        <Link className={styles.brand} href="/" aria-label="BarberBook ana sayfa">
          <span className={styles.brandMark}>B<span>.</span></span>
          <span className={styles.brandName}>BARBER<span>BOOK</span></span>
        </Link>
        <span className={styles.loginTopNote}>YÖNETİM PANELİ</span>
      </div>

      <section className={styles.loginCard} aria-labelledby="login-title">
        <p className={styles.eyebrow}>GÜVENLİ YÖNETİCİ GİRİŞİ</p>
        <h1 id="login-title">Tekrar hoş geldiniz.</h1>
        <p className={styles.loginIntro}>Devam etmek için yönetici bilgilerinizi girin.</p>
        <LoginForm />
        <Link className={styles.backLink} href="/">← Ana sayfaya dön</Link>
      </section>

      <p className={styles.loginFooter}>BARBERBOOK · ÖZENLİ USTALIK, ZAMANSIZ STİL</p>
    </main>
  );
}
