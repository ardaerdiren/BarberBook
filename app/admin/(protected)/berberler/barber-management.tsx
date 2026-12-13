"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import styles from "../../admin.module.css";

export type ServiceAdminOption = { id: string; name: string; isActive: boolean };
export type BarberAdminItem = { id: string; name: string; isActive: boolean; services: { serviceId: string }[]; serviceIds: string[] };

function responseError(value: unknown, fallback: string) {
  return typeof value === "object" && value !== null && "error" in value && typeof value.error === "string"
    ? value.error
    : fallback;
}

export default function BarberManagement({ barbers, services }: { barbers: BarberAdminItem[]; services: ServiceAdminOption[] }) {
  const [name, setName] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const router = useRouter();

  async function createBarber(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingId) return;
    setPendingId("new");
    setFeedback(null);
    try {
      const response = await fetch("/api/admin/barbers", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ name: name.trim(), isActive: true }),
      });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(responseError(result, "Berber eklenemedi."));
      setName("");
      setFeedback({ message: "Berber eklendi. Hizmet atamalarını düzenleyebilirsiniz.", error: false });
      router.refresh();
    } catch (error) {
      setFeedback({ message: error instanceof Error ? error.message : "Berber eklenemedi.", error: true });
    } finally {
      setPendingId(null);
    }
  }

  async function saveBarber(event: FormEvent<HTMLFormElement>, barber: BarberAdminItem) {
    event.preventDefault();
    if (pendingId) return;
    const formData = new FormData(event.currentTarget);
    const nextName = String(formData.get("name") ?? "").trim();
    const isActive = formData.get("isActive") === "on";
    const serviceIds = formData.getAll("serviceIds").map(String);
    setPendingId(barber.id);
    setFeedback(null);
    try {
      const update = await fetch(`/api/admin/barbers/${encodeURIComponent(barber.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ name: nextName, isActive, serviceIds }),
      });
      const updateResult: unknown = await update.json().catch(() => null);
      if (!update.ok) throw new Error(responseError(updateResult, "Berber bilgileri ve hizmet atamaları kaydedilemedi."));

      setFeedback({ message: `${nextName} bilgileri ve hizmet atamaları kaydedildi.`, error: false });
      router.refresh();
    } catch (error) {
      setFeedback({ message: error instanceof Error ? error.message : "Berber bilgileri kaydedilemedi.", error: true });
      router.refresh();
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className={styles.catalogPage}>
      <form className={styles.catalogCreateForm} onSubmit={createBarber}>
        <div><p className={styles.rowLabel}>YENİ KAYIT</p><h2>Berber ekle</h2></div>
        <label className={styles.catalogField}>Berber adı<input name="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required /></label>
        <button className={styles.primaryLink} type="submit" disabled={pendingId !== null}>{pendingId === "new" ? "Ekleniyor…" : "Berber ekle"}</button>
      </form>

      {feedback && <p className={feedback.error ? styles.cancelFeedbackError : styles.cancelFeedbackSuccess} role="status">{feedback.message}</p>}
      {barbers.length === 0 ? <div className={styles.dashboardEmpty}><h3>Henüz berber yok</h3><p>İlk berberi eklediğinizde burada görünecek.</p></div> : (
        <div className={styles.catalogGrid}>
          {barbers.map((barber) => (
            <form className={styles.catalogCard} key={barber.id} onSubmit={(event) => void saveBarber(event, barber)}>
              <div className={styles.catalogCardHeading}><div><p className={styles.rowLabel}>BERBER KAYDI</p><h2>{barber.name}</h2></div><span className={barber.isActive ? styles.catalogActive : styles.catalogInactive}>{barber.isActive ? "Aktif" : "Pasif"}</span></div>
              <label className={styles.catalogField}>Berber adı<input name="name" defaultValue={barber.name} maxLength={80} required /></label>
              <label className={styles.catalogToggle}><input name="isActive" type="checkbox" defaultChecked={barber.isActive} /><span>Yeni randevular için aktif</span></label>
              <fieldset className={styles.catalogAssignments}>
                <legend>Sunabildiği hizmetler</legend>
                {services.length === 0 ? <p className={styles.catalogHelp}>Önce hizmet ekleyin.</p> : services.map((service) => (
                  <label className={styles.catalogCheckbox} key={service.id}>
                    <input type="checkbox" name="serviceIds" value={service.id} defaultChecked={barber.serviceIds.includes(service.id)} />
                    <span>{service.name}{!service.isActive && <small> · Pasif</small>}</span>
                  </label>
                ))}
              </fieldset>
              <button className={styles.catalogSaveButton} type="submit" disabled={pendingId !== null}>{pendingId === barber.id ? "Kaydediliyor…" : "Değişiklikleri kaydet"}</button>
            </form>
          ))}
        </div>
      )}
    </div>
  );
}
