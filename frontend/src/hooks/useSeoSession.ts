import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useNavigate } from 'react-router-dom'

import { getSeoCurrentUser } from '../api/authApi'
import { ADMIN_LOGIN, SEO_LOGIN } from '../config/adminPaths'
import { isAdministrator, isConsoleStaff } from '../lib/roles'
import { useAuthStore } from '../store/authStore'
import { useSignOut } from './useSignOut'

/**
 * Session check for the SEO console (/console/seo), for SEO Editors and Administrators.
 *
 * A 401 means the session is over: sign in again. A 403 is the office-network lock
 * (SEO_CONSOLE_ALLOWED_IPS): the session stays, and the layout explains it, so an administrator
 * working from elsewhere is not signed out of the admin console by opening this one.
 */
export function useSeoSession() {
  const navigate = useNavigate()
  const accessToken = useAuthStore((state) => state.accessToken)
  const storedUser = useAuthStore((state) => state.user)
  const setUser = useAuthStore((state) => state.setUser)
  const clearSession = useAuthStore((state) => state.clearSession)
  const signInAt = isAdministrator(storedUser?.role) ? ADMIN_LOGIN : SEO_LOGIN

  const seoUserQuery = useQuery({
    queryKey: ['auth', 'seo', 'me', accessToken],
    queryFn: getSeoCurrentUser,
    enabled: Boolean(accessToken),
    retry: false,
    staleTime: 5 * 60 * 1000,
    initialData: storedUser && isConsoleStaff(storedUser.role) ? storedUser : undefined,
    // Draw the console from the stored user at once, but always ask the server too: this probe
    // is how the shell learns about the office-network lock.
    initialDataUpdatedAt: 0,
  })

  useEffect(() => {
    if (seoUserQuery.data) {
      setUser(seoUserQuery.data)
    }
  }, [seoUserQuery.data, setUser])

  const status = isAxiosError(seoUserQuery.error)
    ? seoUserQuery.error.response?.status
    : undefined

  useEffect(() => {
    if (status === 401) {
      clearSession({ redirectTo: signInAt })
      navigate(signInAt, { replace: true })
    }
  }, [status, clearSession, navigate, signInAt])

  // Signed out from another device or browser: check again as soon as the tab is looked at.
  const { refetch } = seoUserQuery
  useEffect(() => {
    if (!accessToken) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refetch()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [accessToken, refetch])

  const signOut = useSignOut(signInAt)

  return {
    user: seoUserQuery.data ?? storedUser,
    isLoading: seoUserQuery.isLoading,
    isError: seoUserQuery.isError,
    /** The office-network lock refused this browser. */
    isOutsideOffice: status === 403,
    error: seoUserQuery.error,
    isFetching: seoUserQuery.isFetching,
    refetch: seoUserQuery.refetch,
    signOut,
  }
}
