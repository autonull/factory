import { useEffect, type ReactNode } from 'react';

/**
 * Modal popup (`.10` R9): secondary lane surfaces live behind buttons
 * that open a dialog instead of taking visible page area. Closes on
 * Escape, the Close button, or a click on the backdrop.
 */
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="panel modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="row spread modal-head">
          <h2>{title}</h2>
          <button type="button" className="small-btn" onClick={onClose}>Close</button>
        </div>
        <div className="modal-body">{children}</div>
      </section>
    </div>
  );
}
