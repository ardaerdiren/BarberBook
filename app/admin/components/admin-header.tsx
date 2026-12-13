"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import styles from "../admin.module.css";

export default function AdminHeader({ username }: { username: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  async function handleLogout() {
    if (isLoggingOut) return;

    setIsLoggingOut(true);
    setErrorMessage("");

    try {
      const response = await fetch("/api/admin/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });

      if (!response.ok) {
        const result = (await response.json().catch(() => ({}))) as { error?: string };
        setErrorMessage(result.error ?? "Çıkış yapılamadı. Lütfen tekrar deneyin.");
        return;
      }

      router.replace("/admin/login");
      router.refresh();
    } catch {
      setErrorMessage("Sunucuya ulaşılamadı. Lütfen tekrar deneyin.");
    } finally {
      setIsLoggingOut(false);
    }
  }

  return (
    <header className={styles.adminHeader}>
      <div className={styles.headerInner}>
        <Link className={styles.brand} href="/admin" aria-label="BarberBook yönetim paneli">
          <span className={styles.brandMark}>B<span>.</span></span>
          <span className={styles.brandName}>BARBER<span>BOOK</span></span>
          <span className={styles.adminBadge}>YÖNETİM</span>
        </Link>

        <nav className={styles.adminNav} aria-label="Admin gezinme">
          <Link href="/admin" aria-current={pathname === "/admin" ? "page" : undefined}>
            Dashboard
          </Link>
          <Link
            href="/admin/randevular"
            aria-current={pathname.startsWith("/admin/randevular") ? "page" : undefined}
          >
            Randevular
          </Link>
          <Link href="/admin/guvenlik" aria-current={pathname.startsWith("/admin/guvenlik") ? "page" : undefined}>
            Güvenlik
          </Link>
          <Link href="/admin/finans" aria-current={pathname.startsWith("/admin/finans") ? "page" : undefined}>
            Finans
          </Link>
          <Link href="/admin/berberler" aria-current={pathname.startsWith("/admin/berberler") ? "page" : undefined}>
            Berberler
          </Link>
          <Link href="/admin/hizmetler" aria-current={pathname.startsWith("/admin/hizmetler") ? "page" : undefined}>
            Hizmetler
          </Link>
        </nav>

        <div className={styles.headerActions}>
          <span className={styles.adminIdentity} title={username}>
            <span className={styles.identityDot} aria-hidden="true" />
            {username}
          </span>
          <button
            className={styles.logoutButton}
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
          >
            {isLoggingOut ? "Çıkış…" : "Çıkış Yap"}
          </button>
        </div>
      </div>
      {errorMessage && <p className={styles.logoutError} role="alert">{errorMessage}</p>}
    </header>
  );
}
