import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/useAuth.js';
import { getDashboardRouteForRole, isRoleAllowed } from '../../utils/auth-roles.js';

/**
 * Route protection wrapper.
 * Ensures only authenticated users with permitted institutional roles can access protected dashboards.
 *
 * @param {object} props
 * @param {string[]} [props.allowedRoles] - List of authorized backend roles
 * @param {React.ReactNode} props.children - Target dashboard component
 */
export function ProtectedRoute({ allowedRoles, children }) {
  const { user, token, loading } = useAuth();
  const location = useLocation();

  // 1. Initial Session Restoration State (zero layout shift placeholder)
  if (loading) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--portal-bg, #f8fafc)',
          color: 'var(--portal-muted, #64748b)',
          fontSize: '14px',
          fontFamily: 'inherit'
        }}
      >
        <span>Verifying institutional session...</span>
      </div>
    );
  }

  // 2. Unauthenticated Access: Redirect to login preserving destination state
  if (!user || !token) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // 3. Unauthorized Role Access: Redirect user to their own assigned dashboard
  if (allowedRoles && !isRoleAllowed(user.role, allowedRoles)) {
    const authorizedDashboard = getDashboardRouteForRole(user.role);
    return <Navigate to={authorizedDashboard} replace />;
  }

  return children;
}

export default ProtectedRoute;
