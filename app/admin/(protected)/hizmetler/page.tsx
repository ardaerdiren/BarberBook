import { connection } from "next/server";
import { prisma } from "@/app/lib/prisma";
import styles from "../../admin.module.css";
import ServiceManagement, { type ServiceAdminItem } from "./service-management";

async function loadServices() {
  try {
    const services = await prisma.service.findMany({
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        price: true,
        durationMinutes: true,
        isActive: true,
        barbers: { select: { barberId: true } },
      },
    });
    return { ok: true as const, services };
  } catch {
    console.error("Admin services could not be loaded.");
    return { ok: false as const };
  }
}

export default async function AdminServicesPage() {
  await connection();
  const result = await loadServices();
  if (!result.ok) {
    return <section className={styles.catalogPage} role="alert"><h1>Hizmet listesi yüklenemedi.</h1><p className={styles.catalogHelp}>Veritabanı yanıt vermiyor olabilir. Biraz sonra yeniden deneyin.</p></section>;
  }
  const items: ServiceAdminItem[] = result.services.map((service) => ({ ...service, assignedBarberCount: service.barbers.length }));
  return (
    <section className={styles.catalogPage} aria-labelledby="services-title">
      <header className={styles.appointmentsHeading}>
        <div><p className={styles.eyebrow}>YÖNETİM · KATALOG</p><h1 id="services-title">Hizmetler</h1></div>
        <p className={styles.appointmentsIntro}>Hizmet adını, fiyatını, süresini ve rezervasyon durumunu yönetin.</p>
      </header>
      <ServiceManagement services={items} />
    </section>
  );
}
