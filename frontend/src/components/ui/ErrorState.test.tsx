import { fireEvent, render, screen } from '@testing-library/react'
import { AxiosError, type AxiosResponse } from 'axios'
import { describe, expect, it, vi } from 'vitest'

import { ERROR_MESSAGES } from '../../lib/explainError'
import { useAuthUiStore } from '../../store/authUiStore'
import { ErrorState } from './ErrorState'

function answered(status: number, data: unknown = {}): AxiosError {
  return new AxiosError('Request failed', String(status), undefined, undefined, {
    status, statusText: 'Error', data, headers: {}, config: {} as never,
  } as AxiosResponse)
}

describe('ErrorState', () => {
  it('says what failed, why, and gives the code to send to support', () => {
    render(<ErrorState title="Could not load your orders" error={answered(500, { reference: 'E-7K3QA9' })} />)
    expect(screen.getByRole('heading', { name: 'Could not load your orders' })).toBeInTheDocument()
    expect(screen.getByText(ERROR_MESSAGES.server)).toBeInTheDocument()
    expect(screen.getByText('E-7K3QA9')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'contact us' })).toHaveAttribute('href', '/contact')
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument()
  })

  it('offers Try again and runs it on its own when the connection comes back', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const onRetry = vi.fn()
    render(<ErrorState title="Could not load" error={new AxiosError('Network Error', 'ERR_NETWORK')} onRetry={onRetry} />)
    expect(screen.getByText(ERROR_MESSAGES.offline)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    window.dispatchEvent(new Event('online'))
    expect(onRetry).toHaveBeenCalledTimes(2)
    vi.restoreAllMocks()
  })

  it('shows no reference code while offline, even when the app-wide error page has one', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    render(<ErrorState error={new TypeError('Failed to fetch dynamically imported module: /a.js')} reference="E-AAAAAA" onRetry={() => {}} />)
    expect(screen.getByRole('heading', { name: "You're offline" })).toBeInTheDocument()
    expect(screen.queryByText('E-AAAAAA')).not.toBeInTheDocument()
    vi.restoreAllMocks()
  })

  it('opens sign-in when the visitor is signed out', () => {
    render(<ErrorState title="Could not load your wishlist" error={answered(401)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(useAuthUiStore.getState().isOpen).toBe(true)
    useAuthUiStore.getState().close()
  })

  it('asks for a reload after a deploy', () => {
    const onRetry = vi.fn()
    render(<ErrorState error={new TypeError('Failed to fetch dynamically imported module: /x.js')} onRetry={onRetry} />)
    expect(screen.getByRole('heading', { name: 'The site was updated' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(onRetry).toHaveBeenCalled()
  })

  it('shows extra context after the cause and keeps a custom action', () => {
    render(
      <ErrorState
        title="Could not load your order"
        error={answered(404)}
        description="Your payment may still have succeeded."
        action={<a href="/dashboard/orders">My orders</a>}
      />,
    )
    expect(screen.getByText(ERROR_MESSAGES.not_found)).toBeInTheDocument()
    expect(screen.getByText('Your payment may still have succeeded.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'My orders' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })
})
