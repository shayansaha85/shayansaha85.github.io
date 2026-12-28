// The saved theme is applied by an inline snippet in <head>, before first paint.
const root = document.documentElement;
document.getElementById('theme-toggle').addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('theme', root.dataset.theme);
});

const menuButton = document.getElementById('menu-button');
const navLinks = document.getElementById('nav-links');
const setMenu = open => {
  navLinks.classList.toggle('open', open);
  menuButton.setAttribute('aria-expanded', open);
};
menuButton.addEventListener('click', () => setMenu(!navLinks.classList.contains('open')));
navLinks.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && navLinks.classList.contains('open')) { setMenu(false); menuButton.focus(); }
});
