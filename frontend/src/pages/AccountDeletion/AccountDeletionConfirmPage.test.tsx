import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as authApi from '../../api/authApi'
import { useAuthStore } from '../../store/authStore'
import { createTestQueryClient, resetAuthStore, testUser } from '../../test/test-utils'
import { AccountDeletionConfirmPage } from './AccountDeletionConfirmPage'

function renderPage(path: string) {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <AccountDeletionConfirmPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  resetAuthStore()
  vi.restoreAllMocks()
})

describe('AccountDeletionConfirmPage', () => {
  it('does nothing until the button is clicked', () => {
    const confirm = vi.spyOn(authApi, 'confirmAccountDeletion')

    renderPage('/account/delete/confirm?token=abc')

    expect(
      screen.getByRole('button', { name: 'Delete my account permanently' }),
    ).toBeInTheDocument()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('deletes the account and signs the user out', async () => {
    const user = userEvent.setup()
    useAuthStore.setState({ isAuthenticated: true, user: testUser, accessToken: 'access' })
    const confirm = vi
      .spyOn(authApi, 'confirmAccountDeletion')
      .mockResolvedValue({ detail: 'Your account has been deleted.' })

    renderPage('/account/delete/confirm?token=abc')
    await user.click(screen.getByRole('button', { name: 'Delete my account permanently' }))

    expect(confirm).toHaveBeenCalledWith('abc')
    expect(
      await screen.findByRole('heading', { name: 'Your account has been deleted' }),
    ).toBeInTheDocument()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(useAuthStore.getState().user).toBeNull()
  })

  it('shows the error for an expired link', async () => {
    const user = userEvent.setup()
    vi.spyOn(authApi, 'confirmAccountDeletion').mockRejectedValue({
      isAxiosError: true,
      response: { status: 400, data: { detail: 'This link is invalid or has expired.' } },
    })

    renderPage('/account/delete/confirm?token=old')
    await user.click(screen.getByRole('button', { name: 'Delete my account permanently' }))

    expect(await screen.findByText('This link is invalid or has expired.')).toBeInTheDocument()
  })

  it('explains an incomplete link', () => {
    renderPage('/account/delete/confirm')

    expect(screen.getByText(/This link is incomplete/)).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
