import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import { LicensePage } from './LicensePage'

describe('LicensePage', () => {
  it('explains every model and plugin license, with anchors the product pages link to', () => {
    const { container } = render(<MemoryRouter><LicensePage /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 1, name: 'License' })).toBeInTheDocument()
    for (const id of ['standard', 'extended', 'editorial', 'plugins', 'certificate']) {
      expect(container.querySelector(`#${id}`)).not.toBeNull()
    }
    const resale = screen.getByRole('rowheader', { name: 'Selling or sharing the model files' }).closest('tr')!
    expect(within(resale).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['No', 'No', 'No'])
    expect(screen.getByRole('link', { name: 'Refund Policy' })).toHaveAttribute('href', '/refunds')
    expect(document.title).toMatch(/^License \|/)
  })

  it('scrolls to the section a product page links to', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    render(<MemoryRouter initialEntries={['/license#editorial']}><LicensePage /></MemoryRouter>)
    expect(scroll).toHaveBeenCalledOnce()
    expect(scroll.mock.contexts[0]).toBe(document.getElementById('editorial'))
  })
})
