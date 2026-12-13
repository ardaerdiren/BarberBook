import { connection } from "next/server";
import { prisma } from "@/app/lib/prisma";
import styles from "../../admin.module.css";
import BarberManagement, { type BarberAdminItem } from "./barber-management";

async function loadCatalog() {
  try {
    const [barbers, services] = await Promise.all([
      prisma.barber.findMany({
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { id: true, name: true, isActive: true, services: { select: { serviceId: true } } },
      }),
      prisma.service.findMany({ orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, isActive: true } }),
    ]);
    return { ok: true as const, barbers, services };
  } catch {
    console.error("Admin barbers could not be loaded.");
    return { ok: false as const };
  }
}

export default async function AdminBarbersPage() {
  await connection();
  const result = await loadCatalog();
  if (!result.ok) {
    return <section className={styles.catalogPage} role="alert"><h1>Berber listesi yüklenemedi.</h1><p className={styles.catalogHelp}>Veritabanı yanıt vermiyor olabilir. Biraz sonra yeniden deneyin.</p></section>;
  }
  const barberItems: BarberAdminItem[] = result.barbers.map((barber) => ({
    ...barber,
    serviceIds: barber.services.map(({ serviceId }) => serviceId),
  }));
  return (
    <section className={styles.catalogPage} aria-labelledby="barbers-title">
      <header className={styles.appointmentsHeading}>
        <div><p className={styles.eyebrow}>YÖNETİM · KATALOG</p><h1 id="barbers-title">Berberler</h1></div>
        <p className={styles.appointmentsIntro}>Berber bilgilerini ve sunabildikleri hizmetleri yönetin.</p>
      </header>
      <BarberManagement barbers={barberItems} services={result.services} />
    </section>
  );
}
