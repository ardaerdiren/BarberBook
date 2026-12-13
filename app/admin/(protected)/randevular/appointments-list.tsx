"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createWhatsAppChatUrl, type WhatsAppMessageDraft } from "@/app/lib/admin/appointment-messaging";
import styles from "../../admin.module.css";

type DisplayStatus = "active" | "requires-completion" | "completed" | "cancelled" | "no-show";
type AppointmentStatus = "BOOKED" | "COMPLETED" | "CANCELLED" | "NO_SHOW";

export type AppointmentListItem = {
  id: string;
  customerName: string;
  phone: string;
  barberName: string;
  serviceName: string;
  startAt: string;
  endAt: string;
  createdAt: string;
  durationMinutes: number;
  price: number;
  status: AppointmentStatus;
  completedAt: string | null;
  displayStatus: DisplayStatus;
  archivedAt: string | null;
  whatsAppDraft: WhatsAppMessageDraft;
};

const dateTimeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  dateStyle: "long",
  timeStyle: "short",
});
const priceFormatter = new Intl.NumberFormat("tr-TR", {
  style: "currency",
  currency: "TRY",
  maximumFractionDigits: 0,
});

function statusText(status: DisplayStatus) {
  if (status === "cancelled") return "İptal edildi";
  if (status === "no-show") return "Gelmedi";
  if (status === "completed") return "Tamamlandı";
  return status === "requires-completion" ? "Durum bekliyor" : "Aktif";
}

function statusClass(status: DisplayStatus) {
  if (status === "cancelled") return styles.statusCancelled;
  if (status === "no-show") return styles.statusNoShow;
  return status === "completed" ? styles.statusCompleted : styles.statusBooked;
}

export default function AppointmentsList({ appointments }: { appointments: AppointmentListItem[] }) {
  const [openAppointmentId, setOpenAppointmentId] = useState<string | null>(null);
  const [processingAppointmentId, setProcessingAppointmentId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const router = useRouter();

  async function runAction(appointment: AppointmentListItem, action: "cancel" | "no-show" | "archive" | "complete") {
    const confirmation = action === "complete"
      ? `${appointment.customerName} randevusu tamamlandı olarak işaretlensin mi?`
      : action === "no-show"
        ? `${appointment.customerName} randevuya gelmedi olarak işaretlensin mi?`
      : action === "archive"
        ? "Bu randevuyu listeden kaldırmak istediğinize emin misiniz?"
        : `${appointment.customerName} adına olan randevuyu iptal etmek istiyor musunuz?`;
    if (!window.confirm(confirmation)) return;

    setProcessingAppointmentId(appointment.id);
    setFeedback(null);

    try {
      const response = await fetch(
        `/api/admin/appointments/${encodeURIComponent(appointment.id)}/${action}`,
        { method: "POST", headers: { Accept: "application/json" } },
      );
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          result && typeof result === "object" && "error" in result && typeof result.error === "string"
            ? result.error
            : "İşlem gerçekleştirilemedi. Lütfen yeniden deneyin.";
        setFeedback({ message, error: true });
        return;
      }

      setFeedback({
        message: action === "complete"
          ? "Randevu tamamlandı olarak kaydedildi."
          : action === "no-show"
          ? "Randevu 'Gelmedi' olarak işaretlendi."
          : action === "archive" ? "Randevu arşivlendi." : "Randevu iptal edildi.",
        error: false,
      });
      router.refresh();
    } catch {
      setFeedback({
        message: "Sunucuya ulaşılamadı. Lütfen bağlantınızı kontrol edip yeniden deneyin.",
        error: true,
      });
    } finally {
      setProcessingAppointmentId(null);
    }
  }

  return (
    <>
      {feedback && (
        <p className={feedback.error ? styles.cancelFeedbackError : styles.cancelFeedbackSuccess} role="status">
          {feedback.message}
        </p>
      )}
      <ul className={styles.appointmentList} aria-label="Randevu listesi">
        {appointments.map((appointment) => {
          const isOpen = openAppointmentId === appointment.id;
          const isProcessing = processingAppointmentId === appointment.id;
          const canResolvePastBooking = appointment.status === "BOOKED" && appointment.displayStatus === "requires-completion";
          const canArchive = appointment.displayStatus !== "completed"
            && appointment.displayStatus !== "requires-completion"
            && appointment.archivedAt === null;

          return (
            <li className={styles.appointmentListItem} key={appointment.id}>
              <div className={styles.appointmentRow}>
                <div className={styles.appointmentContact}>
                  <span className={styles.rowLabel}>MÜŞTERİ · TELEFON</span>
                  <strong>{appointment.customerName}</strong>
                  <a href={`tel:${appointment.phone}`}>{appointment.phone}</a>
                </div>
                <div className={styles.appointmentService}>
                  <span className={styles.rowLabel}>HİZMET · BERBER</span>
                  <strong>{appointment.serviceName}</strong>
                  <span>{appointment.barberName}</span>
                </div>
                <div className={styles.appointmentDate}>
                  <span className={styles.rowLabel}>TARİH · SAAT</span>
                  <time dateTime={appointment.startAt}>{dateTimeFormatter.format(new Date(appointment.startAt))}</time>
                </div>
                <div className={styles.appointmentSnapshot}>
                  <span className={styles.rowLabel}>SÜRE · ÜCRET</span>
                  <strong>{appointment.durationMinutes} dk</strong>
                  <span>{priceFormatter.format(appointment.price)}</span>
                </div>
                <div className={styles.appointmentRowControls}>
                  <span className={`${styles.statusBadge} ${statusClass(appointment.displayStatus)}`}>
                    {statusText(appointment.displayStatus)}
                  </span>
                  <button
                    className={styles.appointmentDisclosure}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`appointment-details-${appointment.id}`}
                    onClick={() => setOpenAppointmentId(isOpen ? null : appointment.id)}
                  >
                    {isOpen ? "Kapat" : "Detaylar"}
                    <span aria-hidden="true">{isOpen ? "−" : "+"}</span>
                  </button>
                </div>
              </div>

              {isOpen && (
                <section
                  className={styles.appointmentDetails}
                  id={`appointment-details-${appointment.id}`}
                  aria-label={`${appointment.customerName} randevu detayları`}
                >
                  <dl className={styles.appointmentDetailsGrid}>
                    <div><dt>Müşteri</dt><dd>{appointment.customerName}</dd></div>
                    <div><dt>Telefon</dt><dd><a href={`tel:${appointment.phone}`}>{appointment.phone}</a></dd></div>
                    <div><dt>Berber</dt><dd>{appointment.barberName}</dd></div>
                    <div><dt>Hizmet</dt><dd>{appointment.serviceName}</dd></div>
                    <div><dt>Randevu tarihi ve saati</dt><dd>{dateTimeFormatter.format(new Date(appointment.startAt))}</dd></div>
                    <div><dt>Süre · Ücret</dt><dd>{appointment.durationMinutes} dk · {priceFormatter.format(appointment.price)}</dd></div>
                    <div><dt>Oluşturulma tarihi</dt><dd>{dateTimeFormatter.format(new Date(appointment.createdAt))}</dd></div>
                    <div><dt>Güncel durum</dt><dd>{statusText(appointment.displayStatus)}</dd></div>
                    {appointment.completedAt && (
                      <div><dt>Tamamlanma tarihi</dt><dd>{dateTimeFormatter.format(new Date(appointment.completedAt))}</dd></div>
                    )}
                    {appointment.archivedAt && (
                      <div><dt>Arşivlenme tarihi</dt><dd>{dateTimeFormatter.format(new Date(appointment.archivedAt))}</dd></div>
                    )}
                  </dl>
                  <div className={styles.appointmentDetailActions}>
                    <WhatsAppMessageDraftEditor
                      key={`${appointment.id}-${appointment.status}-${appointment.startAt}-${appointment.endAt}-${appointment.whatsAppDraft?.kind ?? "none"}`}
                      appointmentId={appointment.id}
                      phone={appointment.phone}
                      draft={appointment.whatsAppDraft}
                    />
                    {appointment.displayStatus === "active" && (
                      <button
                        className={styles.cancelAppointmentButton}
                        type="button"
                        disabled={isProcessing}
                        onClick={() => void runAction(appointment, "cancel")}
                      >
                        {isProcessing ? "İşleniyor…" : "Randevuyu iptal et"}
                      </button>
                    )}
                    {canResolvePastBooking && (
                      <button
                        className={styles.completeAppointmentButton}
                        type="button"
                        disabled={isProcessing}
                        onClick={() => void runAction(appointment, "complete")}
                      >
                        {isProcessing ? "İşleniyor…" : "Tamamlandı olarak işaretle"}
                      </button>
                    )}
                    {canResolvePastBooking && (
                      <button
                        className={styles.noShowButton}
                        type="button"
                        disabled={isProcessing}
                        onClick={() => void runAction(appointment, "no-show")}
                      >
                        {isProcessing ? "İşleniyor…" : "Müşteri gelmedi"}
                      </button>
                    )}
                    {canArchive && (
                      <button
                        className={styles.archiveAppointmentButton}
                        type="button"
                        disabled={isProcessing}
                        onClick={() => void runAction(appointment, "archive")}
                      >
                        {isProcessing ? "İşleniyor…" : "Listeden kaldır"}
                      </button>
                    )}
                  </div>
                </section>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function WhatsAppMessageDraftEditor({
  appointmentId,
  phone,
  draft,
}: {
  appointmentId: string;
  phone: string;
  draft: WhatsAppMessageDraft;
}) {
  const [message, setMessage] = useState(draft?.message ?? "");
  const labelId = `whatsapp-draft-${appointmentId}`;

  return (
    <div className={styles.whatsappComposer}>
      <label className={styles.whatsappDraftLabel} htmlFor={labelId}>Mesaj taslağı</label>
      <textarea
        className={styles.whatsappDraftInput}
        id={labelId}
        value={message}
        onChange={(event) => setMessage(event.currentTarget.value)}
        rows={3}
      />
      <div className={styles.whatsappActionRow}>
        <a
          className={styles.whatsappLink}
          href={createWhatsAppChatUrl(phone, message)}
          target="_blank"
          rel="noreferrer"
        >
          WhatsApp ile ulaş
        </a>
        <span className={styles.whatsappMessageKind}>{draft?.kind ?? "Hazır mesaj yok"}</span>
      </div>
      <p className={styles.whatsappSendNote}>Mesaj WhatsApp&apos;ta açılır; gönderme işlemini siz yaparsınız.</p>
    </div>
  );
}
