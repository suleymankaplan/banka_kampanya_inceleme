import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message?: string;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const TOAST_STYLES: Record<
  ToastItem['type'],
  { border: string; iconColor: string; bg: string }
> = {
  success: {
    border: 'border-emerald-200',
    iconColor: 'text-emerald-600',
    bg: 'bg-white',
  },
  error: {
    border: 'border-red-200',
    iconColor: 'text-red-600',
    bg: 'bg-white',
  },
  warning: {
    border: 'border-amber-200',
    iconColor: 'text-amber-600',
    bg: 'bg-white',
  },
  info: {
    border: 'border-sky-200',
    iconColor: 'text-sky-600',
    bg: 'bg-white',
  },
};

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 top-3 z-50 flex flex-col gap-2 sm:inset-x-auto sm:right-6 sm:w-full sm:max-w-sm md:top-20"
    >
      {toasts.map((toast) => {
        const style = TOAST_STYLES[toast.type];
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto animate-slide-up flex items-start gap-3 rounded-xl border p-3.5 shadow-lg ${style.border} ${style.bg}`}
          >
            <div className={`mt-0.5 shrink-0 ${style.iconColor}`}>
              {toast.type === 'success' && <CheckCircle2 className="h-4.5 w-4.5" />}
              {toast.type === 'error' && <XCircle className="h-4.5 w-4.5" />}
              {toast.type === 'warning' && <AlertTriangle className="h-4.5 w-4.5" />}
              {toast.type === 'info' && <Info className="h-4.5 w-4.5" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900">{toast.title}</p>
              {toast.message && (
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                  {toast.message}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Bildirimi kapat"
              className="shrink-0 rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
