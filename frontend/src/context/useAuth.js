import { useContext } from 'react';
import { AuthContext } from './AuthContext.jsx';

/**
 * Hook to consume the centralized authentication context.
 */
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return context;
}

export default useAuth;
