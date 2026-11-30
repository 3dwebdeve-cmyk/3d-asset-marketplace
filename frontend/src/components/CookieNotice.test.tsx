import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { COOKIE_NOTICE_STORAGE_KEY, CookieNotice } from './CookieNotice'

function renderNotice() {
  return render(
    <MemoryRouter>
      <CookieNotice />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('CookieNotice', () => {
  it('tells a first-time visitor the site uses only necessary cookies, with a link to the policy', () => {
    renderNotice()

    expect(screen.getByRole('region', { name: 'This website uses cookies.' })).toBeInTheDocument()
    expect(screen.getByText(/no tracking or advertising cookies/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Cookie Policy' })).toHaveAttribute('href', '/cookies')
    // Information only: there is nothing optional to accept or refuse.
    expect(screen.queryByRole('button', { name: /accept|reject/i })).not.toBeInTheDocument()
  })

  it('closes on OK and stays closed on the next visit', async () => {
    const user = userEvent.setup()
    const first = renderNotice()

    await user.click(screen.getByRole('button', { name: 'OK, got it' }))

    expect(screen.queryByRole('region', { name: 'This website uses cookies.' })).not.toBeInTheDocument()
    expect(window.localStorage.getItem(COOKIE_NOTICE_STORAGE_KEY)).toBe('1')

    first.unmount()
    renderNotice()
    expect(screen.queryByRole('region', { name: 'This website uses cookies.' })).not.toBeInTheDocument()
  })

  it('still shows and closes when the browser blocks storage', async () => {
    const user = userEvent.setup()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    renderNotice()

    await user.click(screen.getByRole('button', { name: 'OK, got it' }))

    expect(screen.queryByRole('region', { name: 'This website uses cookies.' })).not.toBeInTheDocument()
  })
})
