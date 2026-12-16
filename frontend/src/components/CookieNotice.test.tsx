import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter } from 'react-router-dom'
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

  describe('on a phone', () => {
    const notice = () => screen.queryByRole('region', { name: 'This website uses cookies.' })

    beforeEach(() => {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query === '(max-width: 640px)',
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    })

    afterEach(() => {
      vi.unstubAllGlobals()
    })

    function renderWithForm() {
      return render(
        <MemoryRouter initialEntries={['/contact']}>
          <CookieNotice />
          <form aria-label="Enquiry">
            <input aria-label="Your name" />
            <button type="button">Choose a type</button>
          </form>
          <Link to="/about">About</Link>
        </MemoryRouter>,
      )
    }

    it('shows a short notice', () => {
      renderNotice()

      expect(screen.getByText('We only use essential cookies, no tracking.')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Cookie Policy' })).toHaveAttribute('href', '/cookies')
      expect(screen.getByRole('button', { name: 'OK' })).toBeInTheDocument()
    })

    it.each([
      ['a field', () => screen.getByRole('textbox')],
      ['a button', () => screen.getByRole('button', { name: 'Choose a type' })],
    ])('hides while the visitor uses %s of a form, until they leave the page', async (_name, target) => {
      const user = userEvent.setup()
      renderWithForm()

      await user.click(target())

      expect(notice()).not.toBeInTheDocument()
      // Not the same as closing it: it comes back on the next page.
      expect(window.localStorage.getItem(COOKIE_NOTICE_STORAGE_KEY)).toBeNull()
      await user.click(screen.getByRole('link', { name: 'About' }))
      expect(notice()).toBeInTheDocument()
    })
  })

  it('stays put when a form is used on a wider screen', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <CookieNotice />
        <form>
          <input aria-label="Your name" />
        </form>
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('textbox'))

    expect(screen.getByRole('region', { name: 'This website uses cookies.' })).toBeInTheDocument()
  })
})
