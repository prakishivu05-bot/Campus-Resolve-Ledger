import { useEffect, useState } from 'react';
import { Sun, Moon } from 'lucide-react';
import {
  applyPortalAppearance,
  getCurrentPortal,
  getPortalAppearancePreference,
} from '../../utils/portalAppearance';

const PUBLIC_THEME_STORAGE_KEY = 'campusResolvePublicTheme';

function readThemeState(mode) {
  if (mode === 'public') {
    try {
      const saved = localStorage.getItem(PUBLIC_THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // Ignore storage failures
    }
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  }
  const portal = getCurrentPortal();
  const pref = getPortalAppearancePreference(portal);
  if (pref.theme === 'Dark') return 'dark';
  if (pref.theme === 'System') {
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }
  return 'light';
}

/**
 * Unified Light/Dark theme toggle for public pages and all six role dashboards.
 * Visual only — persists preference client-side without touching auth or backend.
 */
function ThemeToggle({ mode = 'portal', className = '' }) {
  const [theme, setTheme] = useState(() => readThemeState(mode));

  useEffect(() => {
    if (mode === 'public') {
      document.documentElement.dataset.portalTheme = theme;
      try {
        localStorage.setItem(PUBLIC_THEME_STORAGE_KEY, theme);
      } catch {
        // Ignore storage failures
      }
      return undefined;
    }

    const onAppearanceChange = (event) => {
      const nextRaw = String(event?.detail?.theme || '').toLowerCase();
      if (nextRaw === 'dark' || nextRaw === 'light') {
        setTheme(nextRaw);
      } else {
        setTheme(readThemeState('portal'));
      }
    };
    window.addEventListener('campus-resolve-appearance-change', onAppearanceChange);
    return () => window.removeEventListener('campus-resolve-appearance-change', onAppearanceChange);
  }, [mode, theme]);

  const handleToggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (mode === 'public') {
      document.documentElement.dataset.portalTheme = next;
      try {
        localStorage.setItem(PUBLIC_THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage failures
      }
      return;
    }
    const portal = getCurrentPortal();
    const current = getPortalAppearancePreference(portal);
    applyPortalAppearance(
      next === 'dark' ? 'Dark' : 'Light',
      current.compactView,
      true,
      portal
    );
  };

  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      className={`crl-theme-toggle ${className}`}
      onClick={handleToggle}
      aria-label={isDark ? 'Switch to Light mode' : 'Switch to Dark mode'}
      title={isDark ? 'Switch to Light mode' : 'Switch to Dark mode'}
    >
      {isDark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

export default ThemeToggle;
