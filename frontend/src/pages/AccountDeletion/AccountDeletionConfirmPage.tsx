import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'

import { confirmAccountDeletion } from '../../api/authApi'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { getApiErrorMessage } from '../../lib/apiError'
import { useAuthStore } from '../../store/authStore'

/**
 * Opened from the emailed link. Deleting waits for a click, not the page load, because some
 * email security scanners open links in messages by themselves.
 */
export function AccountDeletionConfirmPage() {
  useDocumentSeo({
    title: 'Delete your account | AssetHive 3D',
    description: 'Confirm deleting your AssetHive 3D account.',
    robots: 'noindex, nofollow',
  })

  const [searchParams] = useSearchParams()
  const token = searchParams.get('token') ?? ''
  const queryClient = useQueryClient()
  const clearSession = useAuthStore((state) => state.clearSession)

  const mutation = useMutation({
    mutationFn: () => confirmAccountDeletion(token),
    onSuccess: () => {
      clearSession()
      queryClient.clear()
    },
  })

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="delete-account-title">
        <header className="auth-card__header">
          <p className="auth-card__eyebrow">AssetHive3D</p>
          <h1 id="delete-account-title">
            {mutation.isSuccess ? 'Your account has been deleted' : 'Delete your account'}
          </h1>
        </header>

        {!token ? (
          <Alert
            variant="error"
            message="This link is incomplete. Ask for a new one from your profile page."
          />
        ) : mutation.isSuccess ? (
          <Alert
            variant="success"
            message="Your personal data has been removed. Your orders and invoices are kept for tax records. You can create a new account at any time."
          />
        ) : (
          <>
            <p className="auth-card__subtitle">
              This removes your name, email, profile, cart, wishlist and sign-ins, and you will no
              longer be able to download your purchases. It cannot be undone.
            </p>
            {mutation.isError ? (
              <Alert
                variant="error"
                message={getApiErrorMessage(
                  mutation.error,
                  'Could not delete your account. Please try again.',
                )}
              />
            ) : null}
            <Button isLoading={mutation.isPending} onClick={() => mutation.mutate()}>
              Delete my account permanently
            </Button>
          </>
        )}

        <p className="auth-card__footer">
          <Link className="auth-link" to="/">
            {mutation.isSuccess ? 'Go to the home page' : 'Keep my account'}
          </Link>
        </p>
      </section>
    </main>
  )
}
