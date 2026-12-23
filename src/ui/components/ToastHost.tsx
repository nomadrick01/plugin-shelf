import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import type { ToastMessage } from "../hooks/useShelfApp";

interface ToastHostProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastHost({ toasts, onDismiss }: ToastHostProps) {
  return (
    <div className="ps-toast-host" role="status" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const Icon =
            toast.variant === "success"
              ? CheckCircle2
              : toast.variant === "error"
                ? AlertCircle
                : Info;
          return (
            <motion.button
              key={toast.id}
              type="button"
              layout
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
              className={`ps-toast ps-toast-${toast.variant}`}
              onClick={() => onDismiss(toast.id)}
              title="Click to dismiss"
            >
              <Icon size={14} style={{ flexShrink: 0 }} />
              <span>{toast.text}</span>
            </motion.button>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
