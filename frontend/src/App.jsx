import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import {
  loadPortalAppearance,
  getCurrentPortal,
  getPortalStorageKey,
  getPortalAppearancePreference,
  applyPortalAppearance,
} from './utils/portalAppearance';

import Home from './pages/Home';
import Login from './pages/Login';
import Register from './pages/Register';

import StudentDashboard from './pages/StudentDashboard';
import FacultyDashboard from './pages/FacultyDashboard';
import HODDashboard from './pages/HODDashboard';
import AdminDashboard from './pages/AdminDashboard';
import ManagementDashboard from './pages/ManagementDashboard';
import { ComplaintProvider } from './context/ComplaintContext.jsx';

function PortalAppearanceSync() {
  const location = useLocation();

  useEffect(() => {
    const portal = getCurrentPortal();
    const isPortalRoute = /\/(student|faculty|hod|admin|management)-dashboard/i.test(location.pathname);

    if (isPortalRoute) {
      loadPortalAppearance(portal);
    } else {
      // Public pages should not inherit a previous portal's theme.
      document.documentElement.dataset.portalTheme = 'light';
      document.documentElement.dataset.portalCompact = 'false';
      delete document.documentElement.dataset.portalRole;
    }

    const onStorage = (event) => {
      if (event.key === getPortalStorageKey(portal) && isPortalRoute) {
        loadPortalAppearance(portal);
      }
    };

    const onSystemTheme = () => {
      if (!isPortalRoute) return;
      const saved = getPortalAppearancePreference(portal);
      if (saved.theme === 'System') {
        applyPortalAppearance(saved.theme, saved.compactView, false, portal);
      }
    };

    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    window.addEventListener('storage', onStorage);
    media?.addEventListener?.('change', onSystemTheme);

    return () => {
      window.removeEventListener('storage', onStorage);
      media?.removeEventListener?.('change', onSystemTheme);
    };
  }, [location.pathname]);

  return null;
}

function App() {
  return (
    <BrowserRouter>
      <ComplaintProvider>
        <PortalAppearanceSync />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/student-dashboard" element={<StudentDashboard />} />
          <Route path="/faculty-dashboard" element={<FacultyDashboard />} />
          <Route path="/hod-dashboard" element={<HODDashboard />} />
          <Route path="/admin-dashboard" element={<AdminDashboard />} />
          <Route path="/management-dashboard" element={<ManagementDashboard />} />
        </Routes>
      </ComplaintProvider>
    </BrowserRouter>
  );
}

export default App;
