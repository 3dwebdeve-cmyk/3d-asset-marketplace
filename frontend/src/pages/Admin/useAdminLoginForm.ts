import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useCallback, useState } from 'react'
import { useForm } from 'react-hook-form'

import { adminLoginUser } from '../../api/authApi'
import { getApiErrorMessage } from '../../lib/apiError'
import { useAuthStore } from '../../store/authStore'
import {
  isAdminMfaChallenge,
  type AdminLoginResponse,
  type ConsoleKind,
  type LoginResponse,
} from '../../types/auth'
import {
  defaultLoginValues,
  loginSchema,
  type LoginFormValues,
} from '../Login/loginSchema'

/** Password accepted; waiting for the authenticator code (or its first-time setup). */
export interface AdminMfaPending {
  mfaToken: string
  setupRequired: boolean
  remember: boolean
  /** Which console's sign-in endpoints finish this sign-in. */
  kind: ConsoleKind
}

/** The SEO console answers 403 to any network outside the office (SEO_CONSOLE_ALLOWED_IPS). */
export const SEO_OFFICE_NETWORK_MESSAGE =
  'The SEO console works from the office network. Connect from the office and try again.'

function signInErrorMessage(error: unknown, kind: ConsoleKind): string {
  if (kind === 'seo' && isAxiosError(error) && error.response?.status === 403) {
    return SEO_OFFICE_NETWORK_MESSAGE
  }
  return getApiErrorMessage(error, 'Invalid email or password.')
}

interface UseAdminLoginFormResult {
  register: ReturnType<typeof useForm<LoginFormValues>>['register']
  handleSubmit: ReturnType<typeof useForm<LoginFormValues>>['handleSubmit']
  errors: ReturnType<typeof useForm<LoginFormValues>>['formState']['errors']
  isSubmitting: boolean
  serverError: string | null
  isSuccess: boolean
  onSubmit: (values: LoginFormValues) => void
  mfaPending: AdminMfaPending | null
  completeSignIn: (data: LoginResponse, remember: boolean) => void
  restartSignIn: (message?: string) => void
}

export function useAdminLoginForm(kind: ConsoleKind = 'admin'): UseAdminLoginFormResult {
  const queryClient = useQueryClient()
  const setSession = useAuthStore((state) => state.setSession)
  const [mfaPending, setMfaPending] = useState<AdminMfaPending | null>(null)
  const [isComplete, setIsComplete] = useState(false)
  const [restartMessage, setRestartMessage] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<LoginFormValues>({
    defaultValues: defaultLoginValues,
    mode: 'onBlur',
  })

  const completeSignIn = useCallback(
    (data: LoginResponse, remember: boolean) => {
      // Respect the administrator's choice; a shared computer should not keep the session.
      setSession({ access: data.access, user: data.user }, { remember })
      queryClient.setQueryData(['auth', 'me', data.access], data.user)
      queryClient.setQueryData(['auth', kind, 'me', data.access], data.user)
      setMfaPending(null)
      setIsComplete(true)
    },
    [kind, queryClient, setSession],
  )

  const mutation = useMutation({
    mutationFn: (values: LoginFormValues) =>
      adminLoginUser(
        {
          email: values.email,
          password: values.password,
          remember_me: false,
        },
        kind,
      ),
    onSuccess: (data: AdminLoginResponse) => {
      // Never remembered: the console session ends with the browser session or an idle hour.
      if (isAdminMfaChallenge(data)) {
        setMfaPending({
          mfaToken: data.mfa_token,
          setupRequired: data.setup_required,
          remember: false,
          kind,
        })
        return
      }
      completeSignIn(data, false)
    },
  })

  const restartSignIn = useCallback(
    (message?: string) => {
      setMfaPending(null)
      setRestartMessage(message ?? null)
      mutation.reset()
    },
    [mutation],
  )

  const onSubmit = (values: LoginFormValues) => {
    setRestartMessage(null)
    const parsed = loginSchema.safeParse(values)
    if (!parsed.success) {
      parsed.error.issues.forEach((issue) => {
        const field = issue.path[0]
        if (typeof field === 'string' && field in defaultLoginValues) {
          setError(field as keyof LoginFormValues, {
            type: 'manual',
            message: issue.message,
          })
        }
      })
      return
    }

    mutation.mutate(parsed.data)
  }

  return {
    register,
    handleSubmit,
    errors,
    isSubmitting: mutation.isPending,
    serverError: mutation.isError ? signInErrorMessage(mutation.error, kind) : restartMessage,
    isSuccess: isComplete,
    onSubmit,
    mfaPending,
    completeSignIn,
    restartSignIn,
  }
}
