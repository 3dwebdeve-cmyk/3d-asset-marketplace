import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, type AxiosResponse } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { submitContactForm } from '../../api/contactApi'
import { getPublicPlugin } from '../../api/pluginsApi'
import { getPublicProduct } from '../../api/productsApi'
import { useAuthStore } from '../../store/authStore'
import { createTestQueryClient, resetAuthStore, testUser } from '../../test/test-utils'
import type { PublicPluginDetail } from '../../types/plugin'
import type { PublicProductDetail } from '../../types/product'
import { CustomiseEnquiryPage } from './CustomiseEnquiryPage'

vi.mock('../../api/contactApi', () => ({ submitContactForm: vi.fn() }))
vi.mock('../../api/productsApi', () => ({ getPublicProduct: vi.fn() }))
vi.mock('../../api/pluginsApi', () => ({ getPublicPlugin: vi.fn() }))

const chair = {
  id: 'p1', name: 'Oak Chair', slug: 'oak-chair', thumbnail: 'https://media.example.com/oak-chair.webp', images: [],
} as unknown as PublicProductDetail
const toolkit = {
  id: 'g1', name: 'UV Toolkit', slug: 'uv-toolkit', thumbnail: '',
  images: [{ id: 'i1', image_url: 'https://media.example.com/uv.webp', display_order: 0, is_primary: true, created_at: '' }],
} as unknown as PublicPluginDetail

function renderPage(path: string) {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/products/:slug/customise" element={<CustomiseEnquiryPage kind="model" />} />
          <Route path="/plugins/:slug/customise" element={<CustomiseEnquiryPage kind="plugin" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/describe the changes/i), 'Make it 20% taller.')
  await user.type(screen.getByLabelText(/full name/i), 'Alex Creator')
  await user.type(screen.getByLabelText(/^email/i), 'alex@example.com')
}

beforeEach(() => {
  vi.clearAllMocks()
  resetAuthStore()
  vi.mocked(getPublicProduct).mockResolvedValue(chair)
  vi.mocked(getPublicPlugin).mockResolvedValue(toolkit)
  vi.mocked(submitContactForm).mockResolvedValue({ detail: 'ok' })
})

describe('CustomiseEnquiryPage', () => {
  it('shows the one model being customised, with its picture and a link back', async () => {
    renderPage('/products/oak-chair/customise')

    expect(await screen.findByRole('heading', { name: 'Oak Chair' })).toBeInTheDocument()
    expect(getPublicProduct).toHaveBeenCalledWith('oak-chair')
    expect(screen.getByAltText('Oak Chair')).toHaveAttribute('src', 'https://media.example.com/oak-chair.webp')
    expect(screen.getByRole('link', { name: 'View model' })).toHaveAttribute('href', '/products/oak-chair')
    expect(screen.getByRole('checkbox', { name: 'Poly count' })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'New feature' })).not.toBeInTheDocument()
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('noindex')
  })

  it('shows the custom-projects banner with this page\'s heading, and no back link', async () => {
    renderPage('/products/oak-chair/customise')

    expect(screen.getByRole('heading', { level: 1, name: 'Customise this model' })).toBeInTheDocument()
    expect(document.querySelector('.customise-enquiry__banner img')?.getAttribute('src')).toContain('CUSTOM%20PROJECTS')
    await screen.findByRole('heading', { name: 'Oak Chair' })
    expect(screen.queryByRole('link', { name: /back to/i })).not.toBeInTheDocument()
    for (const heading of ['What would you like to change?', 'Reference files', 'Budget and timing', 'Contact details']) {
      expect(screen.getByRole('heading', { level: 2, name: heading })).toBeInTheDocument()
    }
    expect(screen.getByText('Images, PDF, 3D, CAD or ZIP · up to 10 files, 10 MB in total')).toBeInTheDocument()
  })

  it('sends the model enquiry with its type and slug and shows the reference code', async () => {
    const user = userEvent.setup()
    renderPage('/products/oak-chair/customise')
    await screen.findByRole('heading', { name: 'Oak Chair' })

    await user.click(screen.getByRole('checkbox', { name: 'Size / dimensions' }))
    await user.click(screen.getByRole('checkbox', { name: 'Colour / material' }))
    await fillRequired(user)
    await user.selectOptions(screen.getByLabelText('Budget'), 'Under $500')
    await user.click(screen.getByRole('button', { name: /send enquiry/i }))

    await waitFor(() => expect(submitContactForm).toHaveBeenCalledTimes(1))
    const payload = vi.mocked(submitContactForm).mock.calls[0][0]
    expect(payload).toMatchObject({
      name: 'Alex Creator',
      email: 'alex@example.com',
      customise_type: 'model',
      customise_slug: 'oak-chair',
      attachments: [],
    })
    expect(payload.message).toMatch(/^Reference: REF-ENQ-[A-Z0-9]{10}\nService: Model customisation\n/)
    expect(payload.message).toContain('Changes wanted: Size / dimensions, Colour / material')
    expect(payload.message).toContain('Change details: Make it 20% taller.')
    expect(payload.message).toContain('Budget: Under $500')
    expect(payload.message).toContain('Needed by: Not specified')
    expect(await screen.findByRole('heading', { name: 'Customisation request sent!' })).toBeInTheDocument()
    expect(screen.queryByText('Project Enquiry Confirmed!')).not.toBeInTheDocument()
    // The message names the model and the address we will reply to.
    expect(screen.getByText('Oak Chair', { selector: '.enquiry-success__intro strong' })).toBeInTheDocument()
    expect(screen.getByText('alex@example.com', { selector: '.enquiry-success__intro strong' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to this model' })).toHaveAttribute('href', '/products/oak-chair')
    // The banner above the confirmation says the request has gone.
    expect(screen.getByRole('heading', { level: 1, name: 'Request sent' })).toBeInTheDocument()
    const reference = payload.message.split('\n')[0].replace('Reference: ', '')
    expect(screen.getByText(reference, { selector: '.enquiry-success__reference strong' })).toBeInTheDocument()
  })

  it('asks plugin questions and sends the plugin type', async () => {
    const user = userEvent.setup()
    renderPage('/plugins/uv-toolkit/customise')

    expect(await screen.findByRole('heading', { name: 'UV Toolkit' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Customise this plugin' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View plugin' })).toHaveAttribute('href', '/plugins/uv-toolkit')
    expect(screen.getByAltText('UV Toolkit')).toHaveAttribute('src', 'https://media.example.com/uv.webp')
    expect(screen.getByRole('checkbox', { name: 'Software / version support' })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Poly count' })).not.toBeInTheDocument()

    await fillRequired(user)
    await user.click(screen.getByRole('button', { name: /send enquiry/i }))

    await waitFor(() => expect(submitContactForm).toHaveBeenCalledTimes(1))
    expect(vi.mocked(submitContactForm).mock.calls[0][0]).toMatchObject({
      customise_type: 'plugin',
      customise_slug: 'uv-toolkit',
    })
    expect(vi.mocked(submitContactForm).mock.calls[0][0].message).toContain('Service: Plugin customisation')
    expect(await screen.findByRole('link', { name: 'Back to this plugin' })).toHaveAttribute('href', '/plugins/uv-toolkit')
  })

  it('fills in the name and email of a signed-in user', async () => {
    useAuthStore.setState({ user: testUser, isAuthenticated: true, accessToken: 'token' })
    renderPage('/products/oak-chair/customise')
    await screen.findByRole('heading', { name: 'Oak Chair' })

    expect(screen.getByLabelText(/full name/i)).toHaveValue('Test User')
    expect(screen.getByLabelText(/^email/i)).toHaveValue('test@example.com')
  })

  it('needs a description before sending', async () => {
    const user = userEvent.setup()
    renderPage('/products/oak-chair/customise')
    await screen.findByRole('heading', { name: 'Oak Chair' })
    await user.type(screen.getByLabelText(/full name/i), 'Alex Creator')
    await user.type(screen.getByLabelText(/^email/i), 'alex@example.com')
    // Skip the browser's own required check to reach the page's message.
    screen.getByLabelText(/describe the changes/i).removeAttribute('required')

    await user.click(screen.getByRole('button', { name: /send enquiry/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Please describe what you would like changed.')
    expect(submitContactForm).not.toHaveBeenCalled()
  })

  it('shows the server message when the model is no longer available', async () => {
    const user = userEvent.setup()
    vi.mocked(submitContactForm).mockRejectedValue(new AxiosError('Bad Request', '400', undefined, undefined, {
      status: 400,
      data: { non_field_errors: ['This model is no longer available to customise.'] },
    } as AxiosResponse))
    renderPage('/products/oak-chair/customise')
    await screen.findByRole('heading', { name: 'Oak Chair' })
    await fillRequired(user)

    await user.click(screen.getByRole('button', { name: /send enquiry/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent('This model is no longer available to customise.')
    expect(screen.queryByText('Customisation request sent!')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Customise this model' })).toBeInTheDocument()
  })

  it('shows the not-found page for an unknown model', async () => {
    vi.mocked(getPublicProduct).mockRejectedValue(new AxiosError('Not Found', '404', undefined, undefined, {
      status: 404, data: { detail: 'Not found.' },
    } as AxiosResponse))
    renderPage('/products/missing/customise')

    expect(await screen.findByRole('heading', { name: 'Page Not Found' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /send enquiry/i })).not.toBeInTheDocument()
    expect(submitContactForm).not.toHaveBeenCalled()
  })
})
