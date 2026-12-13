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
import FacultyAdminDashboard from './pages/FacultyAdminDashboard';
import ManagementDashboard from './pages/ManagementDashboard';
import { ComplaintProvider } from './context/ComplaintContext.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { ProtectedRoute } from './components/common/ProtectedRoute.jsx';

function PortalAppearanceSync() {
  const location = useLocation();

  useEffect(() => {
    const portal = getCurrentPortal();
    const isPortalRoute = /\/(student|faculty|faculty-admin|hod|admin|management)-dashboard/i.test(location.pathname);

    if (isPortalRoute) {
      loadPortalAppearance(portal);
    } else {
      // Public pages follow the public Light/Dark toggle choice without inheriting portal-specific flags.
      let publicTheme = 'light';
      try {
        const savedPublic = localStorage.getItem('campusResolvePublicTheme');
        if (savedPublic === 'dark' || savedPublic === 'light') {
          publicTheme = savedPublic;
        }
      } catch {
        // Ignore storage access errors
      }
      document.documentElement.dataset.portalTheme = publicTheme;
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
      <AuthProvider>
        <ComplaintProvider>
          <PortalAppearanceSync />
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />

            {/* Protected Role Dashboards */}
            <Route
              path="/student-dashboard"
              element={
                <ProtectedRoute allowedRoles={['Student']}>
                  <StudentDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/faculty-dashboard"
              element={
                <ProtectedRoute allowedRoles={['Staff']}>
                  <FacultyDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/hod-dashboard"
              element={
                <ProtectedRoute allowedRoles={['Department Head']}>
                  <HODDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/faculty-admin-dashboard"
              element={
                <ProtectedRoute allowedRoles={['Faculty Admin']}>
                  <FacultyAdminDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin-dashboard"
              element={
                <ProtectedRoute allowedRoles={['Administrator', 'System Admin']}>
                  <AdminDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/management-dashboard"
              element={
                <ProtectedRoute allowedRoles={['Management']}>
                  <ManagementDashboard />
                </ProtectedRoute>
              }
            />
          </Routes>
        </ComplaintProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
