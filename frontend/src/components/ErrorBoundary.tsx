import { Component, type ErrorInfo, type ReactNode } from 'react'
import { captureReactException } from '../lib/sentry'
import { sendErrorReport } from '../lib/errorReporting'
import { isStaleChunkError } from '../lib/staleChunkReload'

import { Button } from './ui/Button'
import { ErrorState } from './ui/ErrorState'
import { logger } from '../lib/logger'

interface ErrorBoundaryProps {
  children: ReactNode
  /** What to show instead; a function also gets a callback that tries rendering the children again. */
  fallback?: ReactNode | ((retry: () => void) => ReactNode)
  /**
   * When this value changes (the page address, for the app-wide boundary) the error is cleared,
   * so going to another page works again instead of showing the error everywhere.
   */
  resetKey?: unknown
  /** Tests only: what "Try again" does for a page file that failed to load. */
  reloadPage?: () => void
}

interface ErrorBoundaryState {
  hasError: boolean
  error?: unknown
  /** The resetKey the current state belongs to. */
  resetKey?: unknown
}

// React error boundaries must be class components; this is the single
// intentional exception to the functional-component convention.
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, resetKey: this.props.resetKey }

  static getDerivedStateFromProps(props: ErrorBoundaryProps, state: ErrorBoundaryState): Partial<ErrorBoundaryState> | null {
    // A new page address clears the error, so the visitor can leave a broken page.
    return props.resetKey !== state.resetKey
      ? { hasError: false, error: undefined, resetKey: props.resetKey }
      : null
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // captureReactException preserves the React component stack in Sentry.
    captureReactException(error, info)
    sendErrorReport(error)
    if (import.meta.env.DEV) {
      logger.error('Unhandled UI error', {
        message: error.message,
        componentStack: info.componentStack,
      })
    }
  }

  handleReset = (): void => {
    // A page file that failed to load stays failed in this page view (React keeps the
    // rejected import), so only a full reload can fetch it again.
    if (isStaleChunkError(this.state.error)) {
      ;(this.props.reloadPage ?? (() => window.location.reload()))()
      return
    }
    this.setState({ hasError: false, error: undefined })
  }

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children
    }

    if (typeof this.props.fallback === 'function') {
      return this.props.fallback(this.handleReset)
    }

    if (this.props.fallback) {
      return this.props.fallback
    }

    return (
      <div className="ui-state-page">
        <ErrorState
          description="An unexpected error occurred while loading this page."
          action={<Button onClick={this.handleReset}>Try again</Button>}
        />
      </div>
    )
  }
}
