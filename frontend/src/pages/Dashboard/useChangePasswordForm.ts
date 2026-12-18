import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'

import { changePassword } from '../../api/authApi'
import { ADMIN_LOGIN, SEO_LOGIN } from '../../config/adminPaths'
import { isAdministrator, isSeoEditor } from '../../lib/roles'
import { toast } from '../../lib/toast'
import { useAuthStore } from '../../store/authStore'
import { useAuthUiStore } from '../../store/authUiStore'
import type { ApiErrorResponse } from '../../types/auth'
import {
  changePasswordSchema,
  defaultChangePasswordValues,
  type ChangePasswordFormValues,
} from './changePasswordSchema'

interface UseChangePasswordFormOptions {
  onSuccess?: () => void
}

interface UseChangePasswordFormResult {
  register: ReturnType<typeof useForm<ChangePasswordFormValues>>['register']
  handleSubmit: ReturnType<typeof useForm<ChangePasswordFormValues>>['handleSubmit']
  errors: ReturnType<typeof useForm<ChangePasswordFormValues>>['formState']['errors']
  isSubmitting: boolean
  serverError: string | null
  onSubmit: (values: ChangePasswordFormValues) => void
}

function mapApiError(error: unknown): string {
  if (!isAxiosError<ApiErrorResponse>(error)) {
    return 'Could not change your password. Please try again.'
  }

  const data = error.response?.data
  if (!data) {
    return 'Could not change your password. Please try again.'
  }

  if (typeof data.detail === 'string') {
    return data.detail
  }

  const messages = Object.values(data).flatMap((value) => {
    if (Array.isArray(value)) {
      return value.filter((item): item is string => typeof item === 'string')
    }
    if (typeof value === 'string') {
      return [value]
    }
    return []
  })

  return messages[0] ?? 'Could not change your password. Please check your details.'
}

export function useChangePasswordForm(
  options: UseChangePasswordFormOptions = {},
): UseChangePasswordFormResult {
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<ChangePasswordFormValues>({
    defaultValues: defaultChangePasswordValues,
    mode: 'onBlur',
  })

  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const mutation = useMutation({
    mutationFn: changePassword,
    onSuccess: () => {
      reset(defaultChangePasswordValues)
      // The server has ended every session of the account, this one included: sign out here
      // and ask for the new password, instead of "session expired" on the next click.
      const { user, clearSession } = useAuthStore.getState()
      // Console accounts sign in again on their console's page; customers on the home page.
      const seoEditor = isSeoEditor(user?.role)
      const admin = isAdministrator(user?.role) || seoEditor
      const signInAt = seoEditor ? SEO_LOGIN : admin ? ADMIN_LOGIN : '/'
      clearSession({ redirectTo: signInAt })
      queryClient.clear()
      toast.success('Password updated. Please sign in again.')
      navigate(signInAt, { replace: true })
      if (!admin) {
        useAuthUiStore.getState().open({ mode: 'login', returnTo: null })
      }
      options.onSuccess?.()
    },
    onError: (error) => {
      if (!isAxiosError<ApiErrorResponse>(error) || !error.response?.data) {
        return
      }

      const data = error.response.data
      Object.entries(data).forEach(([field, value]) => {
        if (field === 'detail' || !Array.isArray(value)) {
          return
        }

        if (field in defaultChangePasswordValues) {
          setError(field as keyof ChangePasswordFormValues, {
            type: 'server',
            message: value[0],
          })
        }
      })
    },
  })

  const onSubmit = (values: ChangePasswordFormValues) => {
    const parsed = changePasswordSchema.safeParse(values)
    if (!parsed.success) {
      parsed.error.issues.forEach((issue) => {
        const field = issue.path[0]
        if (typeof field === 'string' && field in defaultChangePasswordValues) {
          setError(field as keyof ChangePasswordFormValues, {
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
    serverError: mutation.isError ? mapApiError(mutation.error) : null,
    onSubmit,
  }
}
