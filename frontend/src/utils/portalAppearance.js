const PORTAL_STORAGE_KEYS = {
  Student: 'campusResolveStudentAppearance',
  Faculty: 'campusResolveFacultyAppearance',
  FacultyAdmin: 'campusResolveFacultyAdminAppearance',
  HOD: 'campusResolveHODAppearance',
  Admin: 'campusResolveAdminAppearance',
  Management: 'campusResolveManagementAppearance',
};

const LEGACY_STORAGE_KEY = 'campusResolveGlobalAppearance';

export function getCurrentPortal() {
  const path = window.location.pathname.toLowerCase();
  if (path.includes('student')) return 'Student';
  if (path.includes('faculty-admin')) return 'FacultyAdmin';
  if (path.includes('faculty')) return 'Faculty';
  if (path.includes('hod')) return 'HOD';
  if (path.includes('admin')) return 'Admin';
  if (path.includes('management')) return 'Management';
  return 'Student';
}

export function getPortalStorageKey(portal = getCurrentPortal()) {
  return PORTAL_STORAGE_KEYS[portal] || PORTAL_STORAGE_KEYS.Student;
}

function normalizePreference(saved = {}) {
  const rawTheme = saved.theme;
  return {
    theme: rawTheme === 'System Default' || rawTheme === 'System'
      ? 'System'
      : (['Light', 'Dark'].includes(rawTheme) ? rawTheme : 'Light'),
    compactView: Boolean(saved.compactView),
  };
}

export function getPortalAppearancePreference(portal = getCurrentPortal()) {
  const storageKey = getPortalStorageKey(portal);
  try {
    const existing = localStorage.getItem(storageKey);
    if (existing) return normalizePreference(JSON.parse(existing));

    // One-time migration: retain the old shared preference for the HOD portal
    // only. Other portals start independently with their own Light preference.
    if (portal === 'HOD') {
      const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy) {
        const migrated = normalizePreference(JSON.parse(legacy));
        localStorage.setItem(storageKey, JSON.stringify(migrated));
        return migrated;
      }
    }

    // Management previously kept its theme inside the broader settings object.
    if (portal === 'Management') {
      const oldSettings = JSON.parse(
        localStorage.getItem('campusResolveManagementSettings') || '{}'
      );
      if (oldSettings.theme) {
        const migrated = normalizePreference({
          theme: oldSettings.theme,
          compactView: oldSettings.compactView,
        });
        localStorage.setItem(storageKey, JSON.stringify(migrated));
        return migrated;
      }
    }
  } catch {
    // Use safe defaults if localStorage is unavailable or contains invalid JSON.
  }
  return { theme: 'Light', compactView: false };
}

export function applyPortalAppearance(
  theme = 'Light',
  compactView = false,
  persist = true,
  portal = getCurrentPortal()
) {
  const preference = normalizePreference({ theme, compactView });
  const storageKey = getPortalStorageKey(portal);

  if (persist) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(preference));
    } catch {
      // The current page still receives the appearance if storage is unavailable.
    }
  }

  const root = document.documentElement;
  root.dataset.portalTheme = preference.theme === 'System'
    ? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : preference.theme.toLowerCase();
  root.dataset.portalCompact = preference.compactView ? 'true' : 'false';
  root.dataset.portalRole = portal.toLowerCase();

  window.dispatchEvent(new CustomEvent('campus-resolve-appearance-change', {
    detail: { ...preference, portal },
  }));
}

export function loadPortalAppearance(portal = getCurrentPortal()) {
  const saved = getPortalAppearancePreference(portal);
  applyPortalAppearance(saved.theme, saved.compactView, false, portal);
}

export { PORTAL_STORAGE_KEYS, LEGACY_STORAGE_KEY };
