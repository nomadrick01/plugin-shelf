import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle } from "lucide-react";

interface ErrorDialogProps {
  open: boolean;
  title: string;
  message: string;
  okLabel?: string;
  onClose: () => void;
}

export function ErrorDialog({
  open,
  title,
  message,
  okLabel = "OK",
  onClose,
}: ErrorDialogProps) {
  const okBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    okBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="ps-modal-wrap"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="ps-error-modal-title"
          aria-describedby="ps-error-modal-desc"
        >
          <motion.div
            className="ps-modal-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={onClose}
          />
          <motion.div
            className="ps-modal"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="ps-row" style={{ gap: 8, alignItems: "center" }}>
              <AlertTriangle
                size={18}
                style={{ color: "var(--ps-danger-text)", flexShrink: 0 }}
              />
              <h3 id="ps-error-modal-title" className="ps-modal-title" style={{ margin: 0 }}>
                {title}
              </h3>
            </div>
            <p id="ps-error-modal-desc" className="ps-modal-desc" style={{ marginTop: 8 }}>
              {message}
            </p>
            <div className="ps-modal-actions">
              <button
                ref={okBtnRef}
                type="button"
                className="ps-btn ps-btn-primary"
                onClick={onClose}
              >
                {okLabel}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
