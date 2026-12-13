"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import styles from "../../admin.module.css";

type Props = { initialEnabled: boolean };

export default function BookingSettingsControl({ initialEnabled }: Props) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const router = useRouter();

  async function changeBookingAvailability() {
    const nextValue = !enabled;
    const confirmation = nextValue
      ? "Online randevu alımını yeniden açmak istiyor musunuz?"
      : "Online randevu alımını kapatmak istiyor musunuz? Mevcut randevular etkilenmez.";
    if (!window.confirm(confirmation)) return;

    setPending(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/admin/booking-settings", {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ onlineBookingEnabled: nextValue }),
      });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          result && typeof result === "object" && "error" in result && typeof result.error === "string"
            ? result.error
            : "Ayar kaydedilemedi. Lütfen yeniden deneyin.";
        setFeedback({ message, error: true });
        return;
      }

      if (
        !result ||
        typeof result !== "object" ||
        !("onlineBookingEnabled" in result) ||
        typeof result.onlineBookingEnabled !== "boolean"
      ) {
        setFeedback({ message: "Sunucudan geçerli ayar yanıtı alınamadı.", error: true });
        return;
      }

      setEnabled(result.onlineBookingEnabled);
      setFeedback({
        message: result.onlineBookingEnabled
          ? "Online randevu alımı yeniden açıldı."
          : "Online randevu alımı kapatıldı. Mevcut randevular korundu.",
        error: false,
      });
      router.refresh();
    } catch {
      setFeedback({ message: "Sunucuya ulaşılamadı. Ayar değiştirilmedi.", error: true });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.bookingSettingsPanel} aria-labelledby="booking-settings-title">
      <div className={styles.bookingSettingsCopy}>
        <p className={styles.rowLabel}>ACİL KORUMA</p>
        <h2 id="booking-settings-title">Online randevu alımı</h2>
        <p className={styles.bookingSettingsDescription}>
          {enabled
            ? "Müşteriler yeni randevu oluşturabilir."
            : "Yeni randevular durduruldu; mevcut randevular ve yönetim işlemleri etkilenmez."}
        </p>
        {feedback && (
          <p className={feedback.error ? styles.cancelFeedbackError : styles.cancelFeedbackSuccess} role="status">
            {feedback.message}
          </p>
        )}
      </div>
      <div className={styles.bookingSettingsAction}>
        <span className={enabled ? styles.bookingSettingsOpen : styles.bookingSettingsClosed}>
          {enabled ? "Açık" : "Kapalı"}
        </span>
        <button
          className={styles.bookingSettingsSwitch}
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={`Online randevu alımını ${enabled ? "kapat" : "aç"}`}
          disabled={pending}
          onClick={changeBookingAvailability}
        >
          <span className={styles.bookingSettingsTrack} aria-hidden="true">
            <span className={styles.bookingSettingsThumb} />
          </span>
          <span>{pending ? "Kaydediliyor…" : enabled ? "Kapat" : "Yeniden aç"}</span>
        </button>
      </div>
    </div>
  );
}
