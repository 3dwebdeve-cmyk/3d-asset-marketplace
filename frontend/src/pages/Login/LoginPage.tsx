import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { useLayoutEffect } from 'react'
import { Navigate, useLocation } from 'react-router-dom'

import { safeReturnLocation } from '../../lib/safePostLoginPath'
import { consoleHomeFor } from '../../lib/roles'
import { useAuthStore } from '../../store/authStore'
import { useAuthUiStore } from '../../store/authUiStore'

export function LoginPage() {
  useDocumentSeo({
    title: 'Sign in | AssetHive 3D',
    description: 'Sign in to your AssetHive3D account to manage interactive 3D files, orders, downloads and your wishlist.',
    robots: 'noindex, nofollow',
  })

  const location = useLocation()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const user = useAuthStore((state) => state.user)
  const openAuthModal = useAuthUiStore((state) => state.open)
  const redirectFrom = safeReturnLocation(
    (location.state as { from?: { pathname?: string; search?: string; hash?: string } } | null)
      ?.from,
  )

  useLayoutEffect(() => {
    if (isAuthenticated) {
      return
    }
    openAuthModal({ mode: 'login', returnTo: redirectFrom })
  }, [isAuthenticated, openAuthModal, redirectFrom])

  const consoleHome = consoleHomeFor(user?.role)
  if (isAuthenticated && consoleHome) {
    return <Navigate to={consoleHome} replace />
  }

  if (isAuthenticated) {
    return <Navigate to={redirectFrom ?? '/'} replace />
  }

  return <Navigate to="/" replace />
}
