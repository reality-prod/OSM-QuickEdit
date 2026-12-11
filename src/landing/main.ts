import '../styles/landing.css';

const toggle = document.querySelector<HTMLButtonElement>('#navToggle');
const nav = document.querySelector<HTMLElement>('.site-nav');

toggle?.addEventListener('click', () => {
  const open = nav?.classList.toggle('open') ?? false;
  toggle.setAttribute('aria-expanded', String(open));
});

nav?.querySelectorAll('a').forEach((link) => {
  link.addEventListener('click', () => {
    nav.classList.remove('open');
    toggle?.setAttribute('aria-expanded', 'false');
  });
});

// Respect the system theme while allowing the editor's choice to carry over.
try {
  const saved = localStorage.getItem('quickedit.theme');
  if (saved === 'dark' || saved === 'light') document.documentElement.dataset.theme = saved;
} catch {
  // The landing page remains usable when browser storage is disabled.
}
