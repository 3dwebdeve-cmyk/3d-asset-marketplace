import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useNavigate } from 'react-router-dom'

import { getAdminCurrentUser } from '../api/authApi'
import { ADMIN_LOGIN } from '../config/adminPaths'
import { isAdministrator } from '../lib/roles'
import { useAuthStore } from '../store/authStore'
import { useSignOut } from './useSignOut'

export function useAdminSession() {
  const navigate = useNavigate()
  const accessToken = useAuthStore((state) => state.accessToken)
  const storedUser = useAuthStore((state) => state.user)
  const setUser = useAuthStore((state) => state.setUser)
  const clearSession = useAuthStore((state) => state.clearSession)

  const adminUserQuery = useQuery({
    queryKey: ['auth', 'admin', 'me', accessToken],
    queryFn: getAdminCurrentUser,
    enabled: Boolean(accessToken),
    retry: false,
    staleTime: 5 * 60 * 1000,
    initialData:
      storedUser && isAdministrator(storedUser.role) ? storedUser : undefined,
  })

  useEffect(() => {
    if (adminUserQuery.data) {
      setUser(adminUserQuery.data)
    }
  }, [adminUserQuery.data, setUser])

  useEffect(() => {
    if (!adminUserQuery.isError || !adminUserQuery.error) {
      return
    }

    const status = isAxiosError(adminUserQuery.error)
      ? adminUserQuery.error.response?.status
      : undefined

    if (status === 401 || status === 403) {
      clearSession({ redirectTo: ADMIN_LOGIN })
      navigate(ADMIN_LOGIN, { replace: true })
    }
  }, [adminUserQuery.isError, adminUserQuery.error, clearSession, navigate])

  // Signed out from another device or browser: a console left in a background tab checks the
  // session as soon as it is looked at again, instead of showing the old screens until its
  // next request (refetch on focus is off app-wide).
  const { refetch } = adminUserQuery
  useEffect(() => {
    if (!accessToken) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refetch()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [accessToken, refetch])

  const signOut = useSignOut(ADMIN_LOGIN)

  const user = adminUserQuery.data ?? storedUser

  return {
    user,
    isLoading: adminUserQuery.isLoading,
    isError: adminUserQuery.isError,
    error: adminUserQuery.error,
    isFetching: adminUserQuery.isFetching,
    refetch: adminUserQuery.refetch,
    signOut,
    // Sign-out leaves this page at once, so there is never a pending state to show.
    isSigningOut: false,
  }
}
