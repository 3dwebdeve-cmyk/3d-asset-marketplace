import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as contactApi from '../../api/contactApi'
import { createTestQueryClient, resetAuthStore } from '../../test/test-utils'
import { ContactPage } from './ContactPage'

vi.mock('../../api/contactApi', async () => {
  const actual = await vi.importActual<typeof import('../../api/contactApi')>(
    '../../api/contactApi',
  )
  return {
    ...actual,
    submitContactForm: vi.fn(),
  }
})

function renderContactPage(initialEntry = '/contact') {
  const queryClient = createTestQueryClient()
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <ContactPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  resetAuthStore()
})

describe('ContactPage', () => {
  it('offers to fix a mistyped email domain', async () => {
    const user = userEvent.setup()
    renderContactPage()
    const email = screen.getByLabelText(/email address/i)

    await user.type(email, 'alex@gmial.com')
    await user.click(screen.getByRole('button', { name: 'alex@gmail.com' }))

    expect(email).toHaveValue('alex@gmail.com')
    expect(screen.queryByText(/did you mean/i)).not.toBeInTheDocument()
  })

  it('reads as a contact form for problems, complaints and questions', () => {
    renderContactPage()

    expect(screen.getByRole('heading', { level: 1, name: 'Contact Us' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Send Us a Message' })).toBeInTheDocument()
    for (const label of [/your name/i, /email address/i, /what is it about/i, /order number/i, /^subject/i, /your message/i, /screenshots or files/i]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument()
    }
    expect(screen.queryByLabelText(/company/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/phone/i)).not.toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Complaint' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Refund request' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Start a custom project' })).toHaveAttribute('href', '/custom-projects')
    expect(screen.getByRole('heading', { name: 'How can we help?' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /send message/i })).toBeInTheDocument()
    expect(screen.queryByText(/enquir/i)).not.toBeInTheDocument()
  })

  it('sends the attached screenshots and lets one be removed', async () => {
    const user = userEvent.setup({ delay: null })
    vi.mocked(contactApi.submitContactForm).mockResolvedValue({ detail: 'Sent' })
    renderContactPage()
    const keep = new File(['a'], 'error.png', { type: 'image/png' })
    const drop = new File(['b'], 'other.pdf', { type: 'application/pdf' })

    await user.upload(screen.getByLabelText(/screenshots or files/i), [keep, drop])
    await user.click(screen.getByRole('button', { name: 'Remove other.pdf' }))
    await user.type(screen.getByLabelText(/your name/i), 'Alex Creator')
    await user.type(screen.getByLabelText(/email address/i), 'alex@example.com')
    await user.selectOptions(screen.getByLabelText(/what is it about/i), 'Download problem')
    await user.type(screen.getByLabelText(/^subject/i), 'File will not open')
    await user.type(screen.getByLabelText(/your message/i), 'The zip file gives an error.')
    await user.click(screen.getByRole('checkbox', { name: /privacy policy/i }))
    await user.click(screen.getByRole('button', { name: /send message/i }))

    await waitFor(() => expect(contactApi.submitContactForm).toHaveBeenCalled())
    const payload = vi.mocked(contactApi.submitContactForm).mock.calls[0]?.[0]
    expect(payload?.attachments).toEqual([keep])
    // No order number was given, so the email has no empty line for it.
    expect(payload?.message).toBe('Topic: Download problem\n\nThe zip file gives an error.')
  })

  it('refuses a file type that cannot be sent', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderContactPage()

    await user.upload(screen.getByLabelText(/screenshots or files/i), new File(['x'], 'clip.mp4', { type: 'video/mp4' }))

    expect(screen.getByRole('alert')).toHaveTextContent('clip.mp4')
    expect(screen.queryByRole('button', { name: 'Remove clip.mp4' })).not.toBeInTheDocument()
  })

  it('prefills email from the query string', () => {
    renderContactPage('/contact?email=alex%40example.com')

    expect(screen.getByLabelText(/email address/i)).toHaveValue('alex@example.com')
  })

  it('shows validation errors for empty submit', async () => {
    const user = userEvent.setup()
    renderContactPage()

    await user.click(screen.getByRole('button', { name: /send message/i }))

    expect(await screen.findByText(/name must be at least 2 characters/i)).toBeInTheDocument()
    expect(screen.getByText(/choose what your message is about/i)).toBeInTheDocument()
    expect(
      screen.getByText(/please agree to the privacy policy to continue/i),
    ).toBeInTheDocument()
    expect(contactApi.submitContactForm).not.toHaveBeenCalled()
  })

  it('shows confirmation and resets the form after a successful submission', async () => {
    const user = userEvent.setup({ delay: null })
    vi.mocked(contactApi.submitContactForm).mockResolvedValue({
      detail: "Message sent — we'll reply by email.",
    })

    renderContactPage()

    await user.type(screen.getByLabelText(/your name/i), 'Alex Creator')
    await user.type(screen.getByLabelText(/email address/i), 'alex@example.com')
    await user.selectOptions(screen.getByLabelText(/what is it about/i), 'Complaint')
    await user.type(screen.getByLabelText(/order number/i), 'INV-2026-7')
    await user.type(screen.getByLabelText(/^subject/i), 'Custom project question')
    await user.type(
      screen.getByLabelText(/your message/i),
      'I would like to know more about timelines.',
    )
    await user.click(screen.getByRole('checkbox', { name: /privacy policy/i }))
    await user.click(screen.getByRole('button', { name: /send message/i }))

    await waitFor(() => {
      expect(contactApi.submitContactForm).toHaveBeenCalled()
    })

    const payload = vi.mocked(contactApi.submitContactForm).mock.calls[0]?.[0]
    expect(payload).toEqual(
      expect.objectContaining({
        name: 'Alex Creator',
        email: 'alex@example.com',
        subject: 'Custom project question',
      }),
    )
    expect(payload?.message).toBe('Topic: Complaint\nOrder number: INV-2026-7\n\nI would like to know more about timelines.')
    // The form gives way to a confirmation that names who we will reply to.
    expect(await screen.findByRole('heading', { name: 'Message sent!' })).toBeInTheDocument()
    expect(screen.getByText('alex@example.com', { selector: '.enquiry-sent__intro strong' })).toBeInTheDocument()
    expect(screen.getByText('Custom project question', { selector: '.enquiry-sent__intro strong' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Message sent!' })).toHaveFocus()
    expect(screen.queryByRole('button', { name: /send message/i })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Explore 3D models' })).toHaveAttribute('href', '/3d-models')

    // "Send another message" brings back an empty form.
    await user.click(screen.getByRole('button', { name: /send another message/i }))
    expect(screen.queryByRole('heading', { name: 'Message sent!' })).not.toBeInTheDocument()
    expect(screen.getByLabelText(/your name/i)).toHaveValue('')
    expect(screen.getByLabelText(/order number/i)).toHaveValue('')
    expect(screen.getByLabelText(/email address/i)).toHaveValue('')
    expect(screen.getByLabelText(/what is it about/i)).toHaveValue('')
    expect(screen.getByLabelText(/^subject/i)).toHaveValue('')
    expect(screen.getByLabelText(/your message/i)).toHaveValue('')
    expect(screen.getByRole('checkbox', { name: /privacy policy/i })).not.toBeChecked()
    expect(screen.getByRole('button', { name: /send message/i })).toBeEnabled()
  })

  it('keeps the form and shows the error when sending fails', async () => {
    const user = userEvent.setup({ delay: null })
    vi.mocked(contactApi.submitContactForm).mockRejectedValue(new Error('Network Error'))
    renderContactPage()

    await user.type(screen.getByLabelText(/your name/i), 'Alex Creator')
    await user.type(screen.getByLabelText(/email address/i), 'alex@example.com')
    await user.selectOptions(screen.getByLabelText(/what is it about/i), 'Other')
    await user.type(screen.getByLabelText(/^subject/i), 'Custom project question')
    await user.type(screen.getByLabelText(/your message/i), 'I would like to know more about timelines.')
    await user.click(screen.getByRole('checkbox', { name: /privacy policy/i }))
    await user.click(screen.getByRole('button', { name: /send message/i }))

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Message sent!' })).not.toBeInTheDocument()
    expect(screen.getByLabelText(/your name/i)).toHaveValue('Alex Creator')
  })

  it('toggles FAQ answers', async () => {
    const user = userEvent.setup()
    renderContactPage()

    expect(screen.queryByText(/we usually reply within 24 hours/i)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /how do i ask for a refund/i }))

    expect(screen.getByText(/refunds go back to your original payment method/i)).toBeInTheDocument()
  })
})
