import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as authApi from '../../api/authApi'
import { createTestQueryClient } from '../../test/test-utils'
import { AccountDataSection } from './AccountDataSection'

function renderSection() {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <AccountDataSection />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('AccountDataSection', () => {
  it('downloads the data export', async () => {
    const user = userEvent.setup()
    const download = vi.spyOn(authApi, 'downloadAccountData').mockResolvedValue()

    renderSection()
    await user.click(screen.getByRole('button', { name: 'Download my data' }))

    expect(download).toHaveBeenCalledTimes(1)
  })

  it('asks before requesting the deletion email, and can be cancelled', async () => {
    const user = userEvent.setup()
    const request = vi.spyOn(authApi, 'requestAccountDeletion')

    renderSection()
    await user.click(screen.getByRole('button', { name: 'Delete my account' }))

    expect(screen.getByText(/It cannot be undone/)).toBeInTheDocument()
    expect(request).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Delete my account' })).toBeInTheDocument()
    expect(request).not.toHaveBeenCalled()
  })

  it('shows the check-your-email message after requesting', async () => {
    const user = userEvent.setup()
    vi.spyOn(authApi, 'requestAccountDeletion').mockResolvedValue({
      detail: 'We emailed you a link to confirm.',
    })

    renderSection()
    await user.click(screen.getByRole('button', { name: 'Delete my account' }))
    await user.click(screen.getByRole('button', { name: 'Email me the link' }))

    expect(await screen.findByText('We emailed you a link to confirm.')).toBeInTheDocument()
  })

  it('shows why a request was refused', async () => {
    const user = userEvent.setup()
    vi.spyOn(authApi, 'requestAccountDeletion').mockRejectedValue({
      isAxiosError: true,
      response: { status: 400, data: { detail: 'You have a checkout in progress.' } },
    })

    renderSection()
    await user.click(screen.getByRole('button', { name: 'Delete my account' }))
    await user.click(screen.getByRole('button', { name: 'Email me the link' }))

    expect(await screen.findByText('You have a checkout in progress.')).toBeInTheDocument()
  })
})
