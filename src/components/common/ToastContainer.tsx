import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { ToastMessage } from '../../types/outreach';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
  /** Lift toasts above a sticky page footer so they never cover its actions. */
  aboveFooter?: boolean;
}

const ICONS = {
  success: <CheckCircle2 className="size-4 text-emerald-400 dark:text-emerald-600 shrink-0" />,
  error: <XCircle className="size-4 text-rose-400 dark:text-rose-600 shrink-0" />,
  warning: <AlertTriangle className="size-4 text-amber-400 dark:text-amber-600 shrink-0" />,
  info: <Info className="size-4 text-sky-400 dark:text-sky-600 shrink-0" />,
};

export function ToastContainer({ toasts, onDismiss, aboveFooter = false }: ToastContainerProps) {
  return (
    <div
      aria-live="polite"
      className={`fixed right-4 left-4 sm:right-6 sm:left-auto z-[80] flex flex-col items-end gap-2 pointer-events-none ${
        aboveFooter ? 'bottom-20' : 'bottom-4 sm:bottom-6'
      }`}
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout
            role={toast.type === 'error' ? 'alert' : 'status'}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className={`pointer-events-auto flex w-full gap-3 rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-white shadow-xl dark:border-zinc-200 dark:bg-zinc-100 dark:text-zinc-900 ${
              toast.description ? 'items-start' : 'items-center'
            } ${toast.action ? 'sm:w-auto sm:max-w-[420px]' : 'sm:w-auto sm:min-w-[260px] sm:max-w-[380px]'}`}
          >
            {ICONS[toast.type]}
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium">{toast.title}</p>
              {toast.description && <p className="text-xs text-zinc-400 dark:text-zinc-600 mt-0.5">{toast.description}</p>}
            </div>
              {toast.action && (
                <button
                  type="button"
                  onClick={() => {
                    toast.action!.onClick();
                    onDismiss(toast.id);
                  }}
                  className="shrink-0 rounded-md bg-orange-600 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-orange-500 focus-visible:outline-2 focus-visible:outline-current"
                >
                  {toast.action.label}
                </button>
              )}
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="-m-1 p-1 rounded text-zinc-400 transition-colors hover:text-white dark:text-zinc-500 dark:hover:text-zinc-900"
            >
              <X className="size-3.5" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
