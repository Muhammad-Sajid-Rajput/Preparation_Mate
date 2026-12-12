// Theme preference: explicit choice in localStorage wins, otherwise
// the operating system preference. The pre-paint script in index.html
// applies the same rule before first render to avoid a flash.
const KEY = 'pm_theme';

export const getTheme = () => {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch { /* storage unavailable */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

export const applyTheme = (theme) => {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#070D18' : '#0F52BA');
};

export const setTheme = (theme) => {
  try { localStorage.setItem(KEY, theme); } catch { /* ignore */ }
  applyTheme(theme);
  window.dispatchEvent(new CustomEvent('pm:theme', { detail: theme }));
};
