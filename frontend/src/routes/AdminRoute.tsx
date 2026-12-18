import { Navigate, useLocation } from 'react-router-dom'

import { ADMIN_LOGIN, SEO_BASE } from '../config/adminPaths'
import { AdminLayout } from '../layouts/AdminLayout'
import { isAdministrator, isSeoEditor } from '../lib/roles'
import { useAuthStore } from '../store/authStore'

export function AdminRoute() {
  const location = useLocation()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const accessToken = useAuthStore((state) => state.accessToken)
  const user = useAuthStore((state) => state.user)
  const postLogoutRedirect = useAuthStore((state) => state.postLogoutRedirect)

  if (!isAuthenticated || !accessToken) {
    if (postLogoutRedirect) {
      return <Navigate to={postLogoutRedirect} replace />
    }

    return <Navigate to={ADMIN_LOGIN} replace state={{ from: location }} />
  }

  // An SEO Editor's console is the SEO console: every admin address leads back there.
  if (isSeoEditor(user?.role)) {
    return <Navigate to={SEO_BASE} replace />
  }

  if (!isAdministrator(user?.role)) {
    return <Navigate to="/dashboard" replace />
  }

  return <AdminLayout />
}
