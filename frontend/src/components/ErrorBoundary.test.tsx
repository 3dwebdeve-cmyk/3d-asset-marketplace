import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const captureReactException = vi.hoisted(() => vi.fn())

vi.mock('../lib/sentry', () => ({
  captureReactException,
  reportClientError: vi.fn(),
}))

import { ErrorBoundary } from './ErrorBoundary'

function Boom(): never {
  throw new Error('Boom')
}

describe('ErrorBoundary', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    captureReactException.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders children when no error is thrown', () => {
    render(
      <ErrorBoundary>
        <div>Safe content</div>
      </ErrorBoundary>,
    )

    expect(screen.getByText('Safe content')).toBeInTheDocument()
  })

  it('renders the fallback error state when a child throws', () => {
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    )

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'This page hit a problem' })).toBeInTheDocument()
    expect(screen.getByText("This page hit a problem on our side. We've been told about it.")).toBeInTheDocument()
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument()
    expect(captureReactException).toHaveBeenCalled()
  })

  it('renders a custom fallback when provided', () => {
    render(
      <ErrorBoundary fallback={<div>Custom fallback</div>}>
        <Boom />
      </ErrorBoundary>,
    )

    expect(screen.getByText('Custom fallback')).toBeInTheDocument()
  })

  it('lets a fallback function render the children again', () => {
    let shouldThrow = true
    function SometimesBoom() {
      if (shouldThrow) throw new Error('Boom')
      return <div>Recovered</div>
    }

    render(
      <ErrorBoundary fallback={(retry) => <button onClick={retry}>Retry</button>}>
        <SometimesBoom />
      </ErrorBoundary>,
    )

    shouldThrow = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(screen.getByText('Recovered')).toBeInTheDocument()
  })

  it('clears the error when the visitor goes to another page', () => {
    let shouldThrow = true
    function SometimesBoom() {
      if (shouldThrow) throw new Error('Boom')
      return <div>Other page</div>
    }

    const { rerender } = render(
      <ErrorBoundary resetKey="/products/lamp">
        <SometimesBoom />
      </ErrorBoundary>,
    )
    expect(screen.getByRole('heading', { name: 'This page hit a problem' })).toBeInTheDocument()

    shouldThrow = false
    rerender(
      <ErrorBoundary resetKey="/">
        <SometimesBoom />
      </ErrorBoundary>,
    )
    expect(screen.getByText('Other page')).toBeInTheDocument()
  })

  it('asks for a reload when a page file failed to load after a deploy', () => {
    const reloadPage = vi.fn()
    function MissingFile(): never {
      throw new TypeError('Failed to fetch dynamically imported module: https://example.com/assets/Page-abc.js')
    }

    render(
      <ErrorBoundary reloadPage={reloadPage}>
        <MissingFile />
      </ErrorBoundary>,
    )
    expect(screen.getByText('The site was updated. Reload to continue.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))

    // Re-rendering would only throw the same remembered failure; a reload fetches the file again.
    expect(reloadPage).toHaveBeenCalledTimes(1)
  })
})
