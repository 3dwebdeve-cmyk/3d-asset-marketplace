import { useEffect } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'

import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { FormField } from '../../components/ui/FormField'
import { Input } from '../../components/ui/Input'
import { SEO_BASE } from '../../config/adminPaths'
import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { consoleHomeFor } from '../../lib/roles'
import { useAuthStore } from '../../store/authStore'
import { AdminMfaStep } from '../Admin/AdminMfaStep'
import { useAdminLoginForm } from '../Admin/useAdminLoginForm'

/** SEO console sign-in: email and password, then an authenticator code. */
export function SeoLoginPage() {
  const navigate = useNavigate()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const user = useAuthStore((state) => state.user)
  const {
    register,
    handleSubmit,
    errors,
    isSubmitting,
    serverError,
    isSuccess,
    onSubmit,
    mfaPending,
    completeSignIn,
    restartSignIn,
  } = useAdminLoginForm('seo')

  useDocumentSeo({
    title: 'SEO console sign in | AssetHive3D',
    description: 'Sign in to the SEO console.',
    robots: 'noindex, nofollow',
  })

  useEffect(() => {
    if (isSuccess) {
      navigate(SEO_BASE, { replace: true })
    }
  }, [isSuccess, navigate])

  if (isAuthenticated) {
    // Administrators open the SEO console from their own session.
    const home = consoleHomeFor(user?.role)
    return <Navigate to={home ? SEO_BASE : '/dashboard'} replace />
  }

  if (mfaPending) {
    return (
      <main className="auth-page">
        <AdminMfaStep
          pending={mfaPending}
          onComplete={completeSignIn}
          onRestart={restartSignIn}
        />
      </main>
    )
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="seo-login-title">
        <header className="auth-card__header">
          <p className="auth-card__eyebrow">SEO console</p>
          <h1 id="seo-login-title">Sign in</h1>
          <p className="auth-card__subtitle">
            Sign in with your email, your password and a code from your authenticator app.
          </p>
        </header>

        {serverError ? <Alert variant="error" message={serverError} /> : null}

        <form className="auth-form" onSubmit={handleSubmit(onSubmit)} noValidate>
          <FormField id="seo-email" label="Email address" error={errors.email?.message}>
            <Input
              id="seo-email"
              type="email"
              autoComplete="username"
              hasError={Boolean(errors.email)}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? 'seo-email-error' : undefined}
              {...register('email')}
            />
          </FormField>

          <FormField id="seo-password" label="Password" error={errors.password?.message}>
            <Input
              id="seo-password"
              type="password"
              autoComplete="current-password"
              hasError={Boolean(errors.password)}
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? 'seo-password-error' : undefined}
              {...register('password')}
            />
          </FormField>

          <Button type="submit" isLoading={isSubmitting}>
            Sign in
          </Button>
        </form>
      </section>
    </main>
  )
}
