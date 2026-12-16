import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { AuthEntryButton } from '../../components/auth/AuthEntryButton'
import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { FormField } from '../../components/ui/FormField'
import { Input } from '../../components/ui/Input'
import { useEmailVerificationResendForm } from './useEmailVerificationResendForm'

export function EmailVerificationResendPage() {
  useDocumentSeo({
    title: 'Resend verification email | AssetHive 3D',
    description: 'Request a new email verification link for your AssetHive 3D account.',
    robots: 'noindex, nofollow',
  })

  const { register, handleSubmit, errors, isSubmitting, serverError, successMessage, onSubmit } =
    useEmailVerificationResendForm()

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="verify-resend-title">
        <header className="auth-card__header">
          <p className="auth-card__eyebrow">AssetHive3D</p>
          <h1 id="verify-resend-title">Resend verification email</h1>
          <p className="auth-card__subtitle">
            Enter your email and we will send a new link to verify your account.
          </p>
        </header>

        {serverError ? <Alert variant="error" message={serverError} /> : null}
        {successMessage ? <Alert variant="success" message={successMessage} /> : null}

        {!successMessage ? (
          <form className="auth-form" onSubmit={handleSubmit(onSubmit)} noValidate>
            <FormField id="email" label="Email address" error={errors.email?.message}>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                hasError={Boolean(errors.email)}
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? 'email-error' : undefined}
                {...register('email')}
              />
            </FormField>

            <Button type="submit" isLoading={isSubmitting}>
              Send verification link
            </Button>
          </form>
        ) : null}

        <p className="auth-card__footer">
          <AuthEntryButton mode="login" returnTo={null} className="auth-link auth-link--button">
            Back to sign in
          </AuthEntryButton>
        </p>
      </section>
    </main>
  )
}
