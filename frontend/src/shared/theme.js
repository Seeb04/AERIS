import { useCallback, useEffect, useState } from 'react';

export const THEME_STORAGE_KEY = 'aeris-theme';

export const THEMES = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'legacy', label: 'Dark mode (legacy)' },
];

const THEME_IDS = THEMES.map((theme) => theme.id);
export const DEFAULT_THEME = 'dark';

export function getInitialTheme() {
  if (typeof window === 'undefined') {
    return DEFAULT_THEME;
  }
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (THEME_IDS.includes(stored)) {
      return stored;
    }
  } catch {
    // Fall through to the default dark theme when storage is unavailable.
  }
  return DEFAULT_THEME;
}

export function applyTheme(theme) {
  const root = document.documentElement;
  const isLight = theme === 'light';
  root.dataset.theme = theme;
  root.dataset.mode = isLight ? 'light' : 'dark';
  root.style.colorScheme = isLight ? 'light' : 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', isLight ? '#f3f5f8' : '#0a111a');
  }
}

export function useTheme() {
  const [theme, setThemeState] = useState(getInitialTheme);

  useEffect(() => {
    applyTheme(theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Theme still applies for the current session when storage is blocked.
    }
  }, [theme]);

  const setTheme = useCallback((next) => {
    if (!THEME_IDS.includes(next)) {
      return;
    }
    const root = document.documentElement;
    root.classList.add('theme-transition');
    window.setTimeout(() => root.classList.remove('theme-transition'), 400);
    setThemeState(next);
  }, []);

  return { theme, setTheme };
}
