/* Modal Component — Native <dialog> with focus trap */

let activeModal = null;
let focusCleanup = null;

function trapFocus(element) {
  const focusable = element.querySelectorAll(
    'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
  );
  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  function handleTab(e) {
    if (e.key !== 'Tab') return;
    if (e.shiftKey) {
      if (document.activeElement === first) {
        e.preventDefault();
        last.focus();
      }
    } else {
      if (document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  element.addEventListener('keydown', handleTab);
  first?.focus();
  return () => element.removeEventListener('keydown', handleTab);
}

export function openModal(content, options = {}) {
  closeModal(); // Close any existing modal

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', options.titleId || 'modal-title');

  const modal = document.createElement('div');
  modal.className = 'modal';

  // Header
  const header = document.createElement('div');
  header.className = 'modal-header';

  const title = document.createElement('h3');
  title.id = options.titleId || 'modal-title';
  title.className = 'modal-title';
  title.textContent = options.title || '';

  const closeBtn = document.createElement('button');
  closeBtn.className = 'modal-close';
  closeBtn.setAttribute('aria-label', 'Close modal');
  closeBtn.innerHTML = '✕';
  closeBtn.addEventListener('click', closeModal);

  header.appendChild(title);
  header.appendChild(closeBtn);

  // Body
  const body = document.createElement('div');
  body.className = 'modal-body';
  if (typeof content === 'string') {
    body.innerHTML = content;
  } else if (content instanceof Node) {
    body.appendChild(content);
  }

  modal.appendChild(header);
  modal.appendChild(body);
  overlay.appendChild(modal);

  // Close on backdrop click
  overlay.addEventListener('click', e => {
    if (e.target === overlay) closeModal();
  });

  // Close on Escape
  const handleKeydown = e => {
    if (e.key === 'Escape') {
      closeModal();
      document.removeEventListener('keydown', handleKeydown);
    }
  };
  document.addEventListener('keydown', handleKeydown);

  document.body.appendChild(overlay);

  // Force reflow then open
  requestAnimationFrame(() => {
    overlay.classList.add('open');
    focusCleanup = trapFocus(modal);
    // Focus first focusable element
    const firstFocusable = modal.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    firstFocusable?.focus();
  });

  activeModal = { overlay, cleanup: handleKeydown };
  return { close: closeModal };
}

export function closeModal() {
  if (!activeModal) return;

  const { overlay, cleanup } = activeModal;
  overlay.classList.remove('open');

  // Wait for transition
  setTimeout(() => {
    overlay.remove();
    document.removeEventListener('keydown', cleanup);
    if (focusCleanup) focusCleanup();
    activeModal = null;
    focusCleanup = null;
  }, 200);
}

export function createDifferentiatorModal(diff) {
  const { claim, evidenceClass, evidenceRef, since } = diff;

  const body = document.createElement('div');

  // Claim
  body.appendChild(createElement('p', { class: 'modal-claim' }, [claim]));

  // Evidence details
  const evidence = document.createElement('div');
  evidence.className = 'modal-evidence';

  evidence.appendChild(createElement('div', { class: 'evidence-row' }, [
    createElement('span', { class: 'evidence-label' }, ['Evidence Class']),
    createElement('span', { class: 'evidence-value' }, [
      createElement('span', { class: `evidence-badge ${evidenceClass}` }, [evidenceClass]),
    ]),
  ]));

  if (evidenceRef) {
    evidence.appendChild(createElement('div', { class: 'evidence-row' }, [
      createElement('span', { class: 'evidence-label' }, ['Source']),
      createElement('span', { class: 'evidence-value' }, [evidenceRef]),
    ]));
  }

  if (since) {
    evidence.appendChild(createElement('div', { class: 'evidence-row' }, [
      createElement('span', { class: 'evidence-label' }, ['Since']),
      createElement('span', { class: 'evidence-value' }, [since]),
    ]));
  }

  body.appendChild(evidence);

  return { title: 'Differentiator', body };
}

function createElement(tag, attrs, children) {
  const el = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => el.setAttribute(k, v));
  (children || []).forEach(c => {
    if (typeof c === 'string') el.appendChild(document.createTextNode(c));
    else if (c instanceof Node) el.appendChild(c);
  });
  return el;
}