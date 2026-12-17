import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'

import { FaqPage } from './FaqPage'

const TOPICS = [
  ['buying', 'Buying and Payment', 4],
  ['downloads', 'Downloads and File Formats', 6],
  ['licensing', '3D Model Licensing', 5],
  ['refunds', 'Refunds and Cancellations', 2],
  ['account', 'Account Management', 3],
  ['custom-modeling', 'Custom 3D Modeling Services', 3],
] as const

it('lists all 23 questions as headings under their topics, every answer closed', () => {
  render(<MemoryRouter><FaqPage /></MemoryRouter>)

  expect(screen.getByRole('heading', { level: 1, name: 'AssetHive3D FAQ: Buying, Downloading and Licensing 3D Models' })).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(23)
  expect(screen.getByText('23 questions in 6 topics')).toBeInTheDocument()
  for (const [id, topic, count] of TOPICS) {
    const section = document.getElementById(id)!
    expect(within(section).getByRole('heading', { level: 2 })).toHaveTextContent(topic)
    expect(within(section).getAllByRole('heading', { level: 3 })).toHaveLength(count)
  }
  for (const details of document.querySelectorAll('details')) expect(details).not.toHaveAttribute('open')
  expect(document.title).toBe('3D Model FAQs & Help Center | AssetHive3D')
})

it('shows the breadcrumb trail and jumps to each topic from the category list', () => {
  render(<MemoryRouter><FaqPage /></MemoryRouter>)

  const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' })
  expect(within(crumbs).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/')
  expect(within(crumbs).getByText('Help & FAQ')).toHaveAttribute('aria-current', 'page')

  const categories = screen.getByRole('navigation', { name: 'FAQ categories' })
  for (const [id, topic] of TOPICS) {
    expect(within(categories).getByRole('link', { name: new RegExp(topic) })).toHaveAttribute('href', `#${id}`)
  }
  // Every question stays on the page: there is no search box and no filter.
  expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
})

it('opens an answer in place, with the packages and links it names', async () => {
  render(<MemoryRouter><FaqPage /></MemoryRouter>)

  const question = screen.getByRole('heading', { name: 'What 3D model packages are available?' })
  await userEvent.click(question)
  expect(question.closest('details')).toHaveAttribute('open')
  expect(screen.getByText(/With Light Rig, Without Light Rig, GLB Only, 3ds Max and With Environment\./)).toBeInTheDocument()
  expect(screen.getByText(/All variations gives you every package of a model, including the Whole File/)).toBeInTheDocument()

  expect(screen.getByText(/we do not refund a change of mind/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: '3D Model License' })).toHaveAttribute('href', '/license')
  expect(screen.getByRole('link', { name: 'Refund Policy' })).toHaveAttribute('href', '/refunds')
  expect(screen.getByRole('link', { name: 'Forgot password' })).toHaveAttribute('href', '/forgot-password')
  expect(screen.getByRole('link', { name: 'Custom Projects' })).toHaveAttribute('href', '/custom-projects')
  expect(screen.getByRole('link', { name: 'Contact support' })).toHaveAttribute('href', '/contact')
})
