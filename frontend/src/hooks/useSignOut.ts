import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'

import { logoutUser } from '../api/authApi'
import { toast } from '../lib/toast'
import { useAuthStore } from '../store/authStore'

/**
 * Signs out in this order: first this browser (session, cached data, the "signed in here" hint,
 * and any renewal or session check still running), then the server. Before, the browser was
 * cleared only once the server answered, so closing or reloading the tab in between kept the
 * account signed in.
 */
export function useSignOut(redirectTo: string): () => void {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  return useCallback(() => {
    const { accessToken, clearSession } = useAuthStore.getState()
    clearSession({ redirectTo })
    queryClient.clear()
    navigate(redirectTo, { replace: true })
    toast.success('Signed out')

    logoutUser(accessToken).catch(() => {
      toast.error(
        'Signed out on this browser, but the server did not confirm it. Check your connection, then sign in and sign out again.',
      )
    })
  }, [navigate, queryClient, redirectTo])
}
