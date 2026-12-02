import { useEffect } from "react";
import { pl } from "../i18n/pl";
import { CheckIcon, CloseIcon, FlameIcon, StarIcon } from "./Icons";

export interface Toast {
  id: string;
  kind: "level" | "badge" | "info";
  text: string;
}

const LIFETIME_MS = 5000;

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onDismiss, LIFETIME_MS);
    return () => window.clearTimeout(t);
  }, [onDismiss]);
  return (
    <div className={`toast toast-${toast.kind}`} role="status">
      <span className="toast-icon">{toast.kind === "level" ? <FlameIcon size={22} /> : toast.kind === "info" ? <CheckIcon size={20} /> : <StarIcon size={22} />}</span>
      <span className="toast-text">{toast.text}</span>
      <button type="button" className="toast-close" onClick={onDismiss} aria-label={pl.toast.close}>
        <CloseIcon size={14} />
      </button>
    </div>
  );
}

/** Level-up, badge and short info notifications in the corner. */
export function Toasts({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: string) => void }) {
  if (!toasts.length) return null;
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={() => onDismiss(t.id)} />
      ))}
    </div>
  );
}
