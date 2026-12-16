import { useEffect, useRef } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'

import { confirmEmailVerification } from '../../api/authApi'
import { getApiErrorMessage } from '../../lib/apiError'
import { takeSignupReturn } from '../../lib/signupReturn'
import { toast } from '../../lib/toast'
import { useAuthStore } from '../../store/authStore'
import { useAuthUiStore } from '../../store/authUiStore'

interface UseEmailVerificationResult {
  isVerifying: boolean
  serverError: string | null
}

/** Confirms the link, then leaves for the home page: signed in, or with the sign-in popup. */
export function useEmailVerification(uid: string, token: string): UseEmailVerificationResult {
  const hasAttempted = useRef(false)
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const mutation = useMutation({
    mutationFn: confirmEmailVerification,
  })
  const { mutate, data } = mutation

  useEffect(() => {
    if (!uid || !token || hasAttempted.current) {
      return
    }

    hasAttempted.current = true
    mutate({ uid, token })
  }, [mutate, token, uid])

  useEffect(() => {
    if (!data) {
      return
    }

    const returnTo = takeSignupReturn()
    const { setSession, isAuthenticated } = useAuthStore.getState()
    if (data.access && data.user) {
      setSession({ access: data.access, user: data.user }, { remember: true })
      queryClient.setQueryData(['auth', 'me', data.access], data.user)
      toast.success('Your email is verified. You are signed in.')
      navigate(returnTo ?? '/', { replace: true })
      return
    }

    navigate('/', { replace: true })
    if (isAuthenticated) {
      toast.success('Your email is verified.')
      return
    }
    toast.success('Your email is verified. Sign in to continue.')
    useAuthUiStore.getState().open({ mode: 'login', returnTo })
  }, [data, navigate, queryClient])

  return {
    isVerifying: mutation.isPending || mutation.isSuccess,
    serverError: mutation.isError
      ? getApiErrorMessage(mutation.error, 'Could not verify your email. Please try again.')
      : null,
  }
}
