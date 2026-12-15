import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'

export interface ContactSentDetails {
  name: string
  email: string
  subject: string
}

/**
 * Shown in place of the contact form once a message has been sent. The form is long, so the
 * panel takes focus and scrolls into view: otherwise the visitor, still down at the Send button,
 * would only see the form empty itself.
 */
export function ContactSent({ sent, onSendAnother }: { sent: ContactSentDetails; onSendAnother: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
    heading.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  }, [])

  const firstName = sent.name.trim().split(/\s+/)[0]
  return (
    <div className="enquiry-sent" role="status">
      <div className="enquiry-sent__check" aria-hidden="true">
        <svg width="40" height="40" viewBox="0 0 52 52" fill="none">
          <path d="m14 27 8 8 16-18" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <h2 id="enquiry-sent-title" ref={heading} tabIndex={-1}>Message sent!</h2>
      <p className="enquiry-sent__intro">
        Thanks{firstName ? ` ${firstName}` : ''}, we&rsquo;ve received your message
        {sent.subject ? <> about &ldquo;<strong>{sent.subject}</strong>&rdquo;</> : null}.
        We&rsquo;ll reply to <strong>{sent.email}</strong>, usually within 24 hours.
      </p>
      <p className="enquiry-sent__note">Nothing arrived after a day? Check your spam folder for a message from us.</p>
      <div className="enquiry-sent__actions">
        <button type="button" onClick={onSendAnother}>Send another message</button>
        <Link to="/3d-models">Explore 3D models</Link>
      </div>
      <p className="enquiry-sent__more">
        Or <Link to="/custom-projects">learn about custom work</Link>.
      </p>
    </div>
  )
}
