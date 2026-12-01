import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'

import { FaqPage } from './FaqPage'

it('lists the questions by topic and opens an answer in place', async () => {
  render(<MemoryRouter><FaqPage /></MemoryRouter>)
  expect(screen.getByRole('heading', { level: 1, name: /frequently asked questions/i })).toBeInTheDocument()
  for (const topic of ['Buying and payment', 'Downloads and files', 'Licenses', 'Refunds', 'Your account', 'Custom projects']) {
    expect(screen.getByRole('heading', { level: 2, name: topic })).toBeInTheDocument()
  }

  const question = screen.getByText('What are packages?')
  expect(question.closest('details')).not.toHaveAttribute('open')
  await userEvent.click(question)
  expect(question.closest('details')).toHaveAttribute('open')
  expect(screen.getByText(/With Light Rig, Without Light Rig, GLB Only, 3ds Max, With Environment/)).toBeInTheDocument()

  expect(screen.getByRole('link', { name: 'License page' })).toHaveAttribute('href', '/license')
  expect(screen.getByRole('link', { name: 'Refund Policy' })).toHaveAttribute('href', '/refunds')
  expect(document.title).toMatch(/FAQ/)
})

it('combines category filters with search and can return to all questions', async () => {
  const user = userEvent.setup()
  render(<MemoryRouter><FaqPage /></MemoryRouter>)

  await user.click(screen.getByRole('button', { name: 'Downloads and files' }))
  expect(screen.getByRole('heading', { name: 'Downloads and files' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Buying and payment' })).not.toBeInTheDocument()

  const search = screen.getByRole('searchbox', { name: 'Search questions or topics' })
  await user.type(search, 'invoice{Enter}')
  expect(screen.getByRole('status')).toHaveTextContent('No matching questions')

  await user.click(screen.getByRole('button', { name: 'All questions' }))
  expect(screen.getByText('Do I get an invoice?')).toBeInTheDocument()
  expect(screen.queryByText('Where do I find my files?')).not.toBeInTheDocument()

  await user.clear(search)
  expect(screen.getByText('Where do I find my files?')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Contact support' })).toHaveAttribute('href', '/contact')
})
