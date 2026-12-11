import { useEffect, useState, type ReactNode } from 'react'

import { sendErrorReport } from '../../lib/errorReporting'
import { explainError, type ErrorKind } from '../../lib/explainError'
import { useAuthUiStore } from '../../store/authUiStore'
import { Button } from './Button'

interface ErrorStateProps {
  /** What failed, e.g. "Could not load your orders". */
  title?: string
  /**
   * The error itself. The box then says what caused it and what to do (lib/explainError.ts),
   * shows its reference code, and offers the matching action.
   */
  error?: unknown
  /** A code the caller already has for the error (the app-wide error page). */
  reference?: string
  /** Extra context shown under the cause, e.g. "Your payment may still have succeeded." */
  description?: string
  /** Shows a "Try again" button; also run on its own when a lost connection comes back. */
  onRetry?: () => void
  /** Replaces the "Try again" button. */
  action?: ReactNode
}

const DEFAULT_TITLES: Record<ErrorKind, string> = {
  offline: "You're offline",
  unreachable: "Couldn't reach our server",
  timeout: 'Our server took too long',
  server: "Our server isn't answering",
  rate_limited: 'Please wait a moment',
  not_found: 'Not found',
  signed_out: 'Please sign in',
  forbidden: 'No access',
  refused: 'This could not be done',
  updated: 'The site was updated',
  bug: 'This page hit a problem',
}

/** The sign-in window, coming back to this page after. */
function openSignIn() {
  useAuthUiStore.getState().open({ mode: 'login', returnTo: window.location.pathname + window.location.search })
}

export function ErrorState({ title, error, reference, description, onRetry, action }: ErrorStateProps) {
  const hasError = error !== undefined && error !== null
  const explanation = hasError ? explainError(error, reference) : null
  const kind = explanation?.kind
  // A mistake in our own code that nothing reported yet: report it now, so the code shown can
  // be found. The same error in this page view keeps the same code (errorReporting.ts).
  const [reportedReference] = useState(() =>
    kind === 'bug' && !explanation?.reference ? sendErrorReport(error) : undefined)
  // Offline, the report cannot be sent and the connection is the whole story: no code to quote.
  const shownReference = kind === 'offline'
    ? undefined
    : explanation?.reference ?? reportedReference ?? (hasError ? undefined : reference)

  useEffect(() => {
    if (kind !== 'offline' || !onRetry) return
    window.addEventListener('online', onRetry)
    return () => window.removeEventListener('online', onRetry)
  }, [kind, onRetry])

  const heading = title ?? (kind ? DEFAULT_TITLES[kind] : 'This could not be loaded')
  const actions = action ?? (
    kind === 'updated'
      ? <Button onClick={onRetry ?? (() => window.location.reload())}>Reload</Button>
      : onRetry ? <Button variant="secondary" onClick={onRetry}>Try again</Button> : null
  )

  return (
    <div className="ui-state ui-state--error" role="alert">
      <h2 className="ui-state__title">{heading}</h2>
      {explanation ? <p className="ui-state__description">{explanation.message}</p> : null}
      {description ? <p className="ui-state__description">{description}</p> : null}
      {shownReference ? (
        <p className="ui-state__reference">
          Reference: <code>{shownReference}</code>. If this keeps happening,{' '}
          {/* A plain link: this box also shows when the app itself failed, outside the router. */}
          <a href="/contact">contact us</a> with this code.
        </p>
      ) : null}
      {kind === 'signed_out' || actions ? (
        <div className="ui-state__action">
          {kind === 'signed_out' ? <Button onClick={openSignIn}>Sign in</Button> : null}
          {actions}
        </div>
      ) : null}
    </div>
  )
}
