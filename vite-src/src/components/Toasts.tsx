import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertCircle, Check, X } from "lucide-react";

type ToastKind = "info" | "error";
interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

const ToastContext = createContext<{
  toast: (message: string, kind?: ToastKind) => void;
}>({ toast: () => {} });

export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, kind: ToastKind = "info") => {
      const id = nextId.current++;
      setItems((prev) => [...prev.slice(-3), { id, kind, message }]);
      // Errors stay long enough to read; confirmations get out of the way.
      setTimeout(() => dismiss(id), kind === "error" ? 6500 : 2600);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed bottom-9 right-3 z-50 flex w-[320px] flex-col items-end gap-2"
        role="status"
        aria-live="polite"
      >
        {items.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex w-full animate-toast-in items-start gap-2.5 rounded-lg border border-line-strong bg-raised px-3 py-2.5 shadow-[0_8px_24px_rgb(0_0_0/0.35)]"
          >
            {t.kind === "error" ? (
              <AlertCircle size={16} className="mt-0.5 flex-none text-bad" />
            ) : (
              <Check size={16} className="mt-0.5 flex-none text-ok" />
            )}
            <p className="flex-1 text-base text-hi">{t.message}</p>
            <button
              onClick={() => dismiss(t.id)}
              className="-mr-1 rounded p-0.5 text-faint hover:text-hi"
              aria-label="Dismiss"
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
