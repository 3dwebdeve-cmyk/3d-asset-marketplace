import { Navigate, Outlet, useLocation } from 'react-router-dom'

import { SEO_LOGIN } from '../config/adminPaths'
import { SeoLayout } from '../layouts/SeoLayout'
import { isConsoleStaff } from '../lib/roles'
import { useAuthStore } from '../store/authStore'

/** Guards /console/seo: SEO Editors and Administrators only. ``bare``: the page draws without
 * the console's frame (the blog preview shows the site's own header instead). */
export function SeoRoute({ bare = false }: { bare?: boolean }) {
  const location = useLocation()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const accessToken = useAuthStore((state) => state.accessToken)
  const user = useAuthStore((state) => state.user)
  const postLogoutRedirect = useAuthStore((state) => state.postLogoutRedirect)

  if (!isAuthenticated || !accessToken) {
    if (postLogoutRedirect) {
      return <Navigate to={postLogoutRedirect} replace />
    }

    return <Navigate to={SEO_LOGIN} replace state={{ from: location }} />
  }

  if (!isConsoleStaff(user?.role)) {
    return <Navigate to="/dashboard" replace />
  }

  return bare ? <Outlet /> : <SeoLayout />
}
