import type { ReactNode } from "react";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import {
  AdminAuthorizationError,
  requireAdmin,
} from "@/app/lib/auth/dal";
import AdminHeader from "../components/admin-header";
import styles from "../admin.module.css";

export default function ProtectedAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div className={styles.adminShell}>
      <Suspense fallback={<AdminLoading />}>
        <AuthorizedAdminContent>{children}</AuthorizedAdminContent>
      </Suspense>
      <footer className={styles.adminFooter}>
        <span>© 2026 BARBERBOOK</span>
        <span>ÖZENLİ USTALIK · ZAMANSIZ STİL</span>
      </footer>
    </div>
  );
}

function AdminLoading() {
  return (
    <div className={styles.adminLoading} role="status" aria-live="polite">
      Yönetim paneli açılıyor…
    </div>
  );
}

async function AuthorizedAdminContent({ children }: { children: ReactNode }) {
  let admin;

  try {
    admin = await requireAdmin();
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      redirect("/admin/login");
    }

    throw error;
  }

  return (
    <>
      <AdminHeader username={admin.username} />
      <main className={styles.adminMain}>{children}</main>
    </>
  );
}
