import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { PasswordResetConfirmPage } from './PasswordResetConfirmPage'

function renderAt(path: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/reset-password/:uid/:token" element={<PasswordResetConfirmPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('PasswordResetConfirmPage', () => {
  it('words the page as account setup for a setup link', () => {
    renderAt('/reset-password/abc/def?setup=1')

    expect(
      screen.getByRole('heading', { name: 'Finish setting up your account' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Verify and set password' })).toBeInTheDocument()
  })

  it('keeps the reset wording for an ordinary link', () => {
    renderAt('/reset-password/abc/def')

    expect(screen.getByRole('heading', { name: 'Choose a new password' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reset password' })).toBeInTheDocument()
  })
})
