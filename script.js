// The saved theme is applied by an inline snippet in <head>, before first paint.
const root = document.documentElement;
document.getElementById('theme-toggle').addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('theme', root.dataset.theme);
});

// Mark the menu link for the section being read.
const sections = [...document.querySelectorAll('.nav-links a[href^="#"]')]
  .map(link => ({ link, target: document.querySelector(link.hash) }));
const spy = new IntersectionObserver(entries => entries.forEach(({ target, isIntersecting }) => {
  const { link } = sections.find(s => s.target === target);
  if (isIntersecting) link.setAttribute('aria-current', 'true');
  else link.removeAttribute('aria-current');
}), { rootMargin: '-45% 0px -50% 0px' });
sections.forEach(s => spy.observe(s.target));
