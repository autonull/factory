/* Project Page — Static version */

import { openModal, createDifferentiatorModal } from './components/Modal.js';
import { initThemeToggle } from './components/ThemeToggle.js';

document.addEventListener('DOMContentLoaded', () => {
  const project = window.__PROJECT__;
  const allSlugs = window.__ALL_SLUGS__ || [];

  if (!project) return;

  initThemeToggle();
  setupProgressiveDisclosure(project);
  setupKeyboardNav(allSlugs, project.id);
});

function setupProgressiveDisclosure(project) {
  const { differentiators } = project;

  document.querySelectorAll('.diff-card').forEach((card, index) => {
    const diff = differentiators[index];
    if (!diff) return;

    card.style.cursor = 'pointer';

    const handleClick = () => {
      const { title, body } = createDifferentiatorModal(diff);
      openModal(body, { title });
    };

    card.addEventListener('click', handleClick);
    card.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleClick();
      }
    });
  });
}

function setupKeyboardNav(allSlugs, currentSlug) {
  const currentIndex = allSlugs.indexOf(currentSlug);

  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;
    if (document.querySelector('.modal-overlay.open')) return;

    if (e.key === 'ArrowLeft' && currentIndex > 0) {
      e.preventDefault();
      window.location.href = `project/${allSlugs[currentIndex - 1]}.html`;
    } else if (e.key === 'ArrowRight' && currentIndex < allSlugs.length - 1) {
      e.preventDefault();
      window.location.href = `project/${allSlugs[currentIndex + 1]}.html`;
    }
  });
}