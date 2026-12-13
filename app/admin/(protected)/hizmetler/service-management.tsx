"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import styles from "../../admin.module.css";

export type ServiceAdminItem = { id: string; name: string; price: number; durationMinutes: number; isActive: boolean; barbers: { barberId: string }[]; assignedBarberCount: number };

function responseError(value: unknown, fallback: string) {
  return typeof value === "object" && value !== null && "error" in value && typeof value.error === "string"
    ? value.error
    : fallback;
}

export default function ServiceManagement({ services }: { services: ServiceAdminItem[] }) {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const router = useRouter();

  async function createService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingId) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const input = {
      name: String(form.get("name") ?? "").trim(),
      price: Number(form.get("price")),
      durationMinutes: Number(form.get("durationMinutes")),
      isActive: true,
    };
    setPendingId("new");
    setFeedback(null);
    try {
      const response = await fetch("/api/admin/services", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(input),
      });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(responseError(result, "Hizmet eklenemedi."));
      formElement.reset();
      setFeedback({ message: "Hizmet eklendi. Berber atamalarını Berberler sayfasından yapabilirsiniz.", error: false });
      router.refresh();
    } catch (error) {
      setFeedback({ message: error instanceof Error ? error.message : "Hizmet eklenemedi.", error: true });
    } finally {
      setPendingId(null);
    }
  }

  async function saveService(event: FormEvent<HTMLFormElement>, service: ServiceAdminItem) {
    event.preventDefault();
    if (pendingId) return;
    const form = new FormData(event.currentTarget);
    const input = {
      name: String(form.get("name") ?? "").trim(),
      price: Number(form.get("price")),
      durationMinutes: Number(form.get("durationMinutes")),
      isActive: form.get("isActive") === "on",
    };
    setPendingId(service.id);
    setFeedback(null);
    try {
      const response = await fetch(`/api/admin/services/${encodeURIComponent(service.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(input),
      });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(responseError(result, "Hizmet güncellenemedi."));
      setFeedback({ message: `${input.name} hizmeti güncellendi. Mevcut randevu snapshot'ları korunur.`, error: false });
      router.refresh();
    } catch (error) {
      setFeedback({ message: error instanceof Error ? error.message : "Hizmet güncellenemedi.", error: true });
      router.refresh();
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className={styles.catalogPage}>
      <form className={styles.catalogCreateForm} onSubmit={createService}>
        <div><p className={styles.rowLabel}>YENİ KAYIT</p><h2>Hizmet ekle</h2></div>
        <label className={styles.catalogField}>Hizmet adı<input name="name" maxLength={80} required /></label>
        <label className={styles.catalogField}>Fiyat (TL)<input name="price" type="number" min="0" max="1000000" step="1" required /></label>
        <label className={styles.catalogField}>Süre (dakika)<input name="durationMinutes" type="number" min="1" max="720" step="1" required /></label>
        <button className={styles.primaryLink} type="submit" disabled={pendingId !== null}>{pendingId === "new" ? "Ekleniyor…" : "Hizmet ekle"}</button>
      </form>

      {feedback && <p className={feedback.error ? styles.cancelFeedbackError : styles.cancelFeedbackSuccess} role="status">{feedback.message}</p>}
      {services.length === 0 ? <div className={styles.dashboardEmpty}><h3>Henüz hizmet yok</h3><p>İlk hizmeti eklediğinizde burada görünecek.</p></div> : (
        <div className={styles.catalogGrid}>
          {services.map((service) => (
            <form className={styles.catalogCard} key={service.id} onSubmit={(event) => void saveService(event, service)}>
              <div className={styles.catalogCardHeading}><div><p className={styles.rowLabel}>HİZMET KAYDI · {service.assignedBarberCount} BERBER ATAMASI</p><h2>{service.name}</h2></div><span className={service.isActive ? styles.catalogActive : styles.catalogInactive}>{service.isActive ? "Aktif" : "Pasif"}</span></div>
              <label className={styles.catalogField}>Hizmet adı<input name="name" defaultValue={service.name} maxLength={80} required /></label>
              <div className={styles.catalogFieldsRow}>
                <label className={styles.catalogField}>Fiyat (TL)<input name="price" type="number" min="0" max="1000000" step="1" defaultValue={service.price} required /></label>
                <label className={styles.catalogField}>Süre (dakika)<input name="durationMinutes" type="number" min="1" max="720" step="1" defaultValue={service.durationMinutes} required /></label>
              </div>
              <label className={styles.catalogToggle}><input name="isActive" type="checkbox" defaultChecked={service.isActive} /><span>Yeni randevular için aktif</span></label>
              <button className={styles.catalogSaveButton} type="submit" disabled={pendingId !== null}>{pendingId === service.id ? "Kaydediliyor…" : "Değişiklikleri kaydet"}</button>
            </form>
          ))}
        </div>
      )}
    </div>
  );
}
