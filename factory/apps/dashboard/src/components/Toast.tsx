import { useEffect, useState } from 'react';

export interface Toast {
  id: string;
  message: string;
  type: 'info' | 'success' | 'warn' | 'error';
  duration?: number;
}

const toasts: Toast[] = [];
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

export function showToast(message: string, type: Toast['type'] = 'info', duration = 4000) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const toast: Toast = { id, message, type, duration };
  toasts.push(toast);
  notify();
  if (duration > 0) {
    setTimeout(() => {
      const idx = toasts.findIndex((t) => t.id === id);
      if (idx >= 0) {
        toasts.splice(idx, 1);
        notify();
      }
    }, duration);
  }
  return id;
}

export function hideToast(id: string) {
  const idx = toasts.findIndex((t) => t.id === id);
  if (idx >= 0) {
    toasts.splice(idx, 1);
    notify();
  }
}

export function useToasts() {
  const [, setVersion] = useState(0);
  useEffect(() => {
    const listener = () => setVersion((v) => v + 1);
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);
  return { toasts: [...toasts], showToast, hideToast };
}

export function ToastContainer() {
  const { toasts, hideToast } = useToasts();
  if (toasts.length === 0) return null;
  return (
    <div className="toast-container" role="region" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.type}`} onClick={() => hideToast(toast.id)}>
          <span className="toast-icon">
            {toast.type === 'success' && '✓'}
            {toast.type === 'error' && '✕'}
            {toast.type === 'warn' && '⚠'}
            {toast.type === 'info' && 'ℹ'}
          </span>
          <span className="toast-message">{toast.message}</span>
        </div>
      ))}
    </div>
  );
}