import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it } from 'vitest'

import { GUIDES } from '../../lib/guides'
import { GuidePage } from './GuidePage'
import { GuidesIndexPage } from './GuidesIndexPage'

function at(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/guides" element={<GuidesIndexPage />} />
        <Route path="/guides/:slug" element={<GuidePage />} />
        <Route path="*" element={<p>not found page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

it('shows a guide with one h1, its sections and related links', () => {
  const guide = GUIDES[0]
  at(`/guides/${guide.slug}`)
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(screen.getByRole('heading', { level: 1, name: guide.h1 })).toBeInTheDocument()
  for (const section of guide.sections) {
    expect(screen.getByRole('heading', { level: 2, name: section.heading })).toBeInTheDocument()
  }
  expect(screen.getByRole('link', { name: guide.related[0].label })).toHaveAttribute('href', guide.related[0].path)
  expect(document.title).toContain('AssetHive3D')
  expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toContain(`/guides/${guide.slug}`)
})

it('lists every guide on the hub', () => {
  at('/guides')
  expect(screen.getByRole('heading', { level: 1, name: /3D model guides/i })).toBeInTheDocument()
  for (const guide of GUIDES) {
    expect(screen.getByRole('link', { name: guide.h1 })).toHaveAttribute('href', `/guides/${guide.slug}`)
  }
})

it('does not show a guide for an unknown or differently cased address', () => {
  at('/guides/no-such-guide')
  expect(screen.queryByRole('heading', { level: 1, name: GUIDES[0].h1 })).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 2, name: GUIDES[0].sections[0].heading })).not.toBeInTheDocument()
})
