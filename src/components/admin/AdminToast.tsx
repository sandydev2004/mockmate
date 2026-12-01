"use client";

import React, { createContext, useCallback, useContext, useState } from "react";
import { CheckCircle2, AlertCircle, X } from "lucide-react";

interface ToastItem {
  id: string;
  type: "success" | "error";
  message: string;
}

interface AdminToastContextValue {
  success: (message: string) => void;
  error: (message: string) => void;
}

const AdminToastContext = createContext<AdminToastContextValue>({
  success: () => {},
  error: () => {},
});

export function AdminToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((type: "success" | "error", message: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const value: AdminToastContextValue = {
    success: useCallback((msg: string) => pushToast("success", msg), [pushToast]),
    error: useCallback((msg: string) => pushToast("error", msg), [pushToast]),
  };

  return (
    <AdminToastContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-[70] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)]"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              role="status"
              className={`p-3.5 rounded-xl border shadow-lg flex items-start justify-between gap-3 text-xs font-medium bg-card ${
                t.type === "success"
                  ? "border-emerald-200 dark:border-emerald-800/80 text-emerald-800 dark:text-emerald-200"
                  : "border-rose-200 dark:border-rose-800/80 text-rose-800 dark:text-rose-200"
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                {t.type === "success" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                )}
                <span className="break-words">{t.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
                className="p-0.5 rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </AdminToastContext.Provider>
  );
}

export function useAdminToast() {
  return useContext(AdminToastContext);
}
