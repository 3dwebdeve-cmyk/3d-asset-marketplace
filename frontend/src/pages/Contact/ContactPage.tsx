import { CONTACT_SEO } from '../../lib/seoPages'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { Alert } from '../../components/ui/Alert'
import { Button } from '../../components/ui/Button'
import { EmailSuggestion } from '../../components/ui/EmailSuggestion'
import { FormField } from '../../components/ui/FormField'
import { Input } from '../../components/ui/Input'
import {
  CONTACT_HERO_IMAGE_SRC,
  SiteHeroImage,
} from '../../components/SiteHeroImage'
import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import '../../styles/marketing.css'
import { REFERENCE_FILE_ACCEPT, REFERENCE_FILE_HINT } from '../CustomProjects/referenceFiles'
import { CONTACT_TOPICS } from './contactSchema'
import { ContactSent } from './ContactSent'
import { useContactForm } from './useContactForm'

const HELP_TOPICS = [
  {
    title: 'Orders & Payments',
    description: 'A charge, a receipt or an order that does not look right.',
    icon: 'shield',
  },
  {
    title: 'Downloads & Account',
    description: 'A file that will not download or open, or trouble signing in.',
    icon: 'support',
  },
  {
    title: 'Refunds',
    description: 'Ask for a refund. Include your order number.',
    icon: 'custom',
  },
  {
    title: 'Complaints',
    description: 'Tell us what went wrong so we can put it right.',
    icon: 'bulk',
  },
  {
    title: 'Models, Plugins & Licenses',
    description: 'Questions about an item, its license or buying in bulk.',
    icon: 'plugin',
  },
] as const

const FAQ_ITEMS = [
  {
    question: 'How soon will I get a response?',
    answer: 'We usually reply within 24 hours on business days.',
  },
  {
    question: 'How do I ask for a refund?',
    answer:
      'Choose “Refund request”, add your order number, and tell us the item and what is wrong. Refunds go back to your original payment method, usually within 5 to 10 business days.',
  },
  {
    question: 'My download is not working. What should I do?',
    answer:
      'A download link works only for a short time, so first start the download again from your dashboard. If it still fails, choose “Download problem” and include your order number.',
  },
  {
    question: 'Where do I find my order number?',
    answer: 'It is on the receipt email we sent after your payment, next to “Invoice”.',
  },
  {
    question: 'Can I attach a screenshot?',
    answer: 'Yes. You can attach up to 10 files, 10 MB in total, such as screenshots or a PDF.',
  },
] as const

function TopicIcon({ name }: { name: (typeof HELP_TOPICS)[number]['icon'] }) {
  switch (name) {
    case 'shield':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3 5 6.5v5.2c0 4.2 2.8 7.9 7 8.8 4.2-.9 7-4.6 7-8.8V6.5L12 3Z" />
          <path d="m9.2 12.1 1.9 1.9 3.7-3.8" />
        </svg>
      )
    case 'plugin':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6.1 6.1l1.6 1.6M16.3 16.3l1.6 1.6M17.9 6.1l-1.6 1.6M7.7 16.3l-1.6 1.6" />
        </svg>
      )
    case 'custom':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 19V5l14 14H5Z" />
          <path d="M9 19h10" />
          <path d="M8 10.5h3.5M8 14h5.5" />
        </svg>
      )
    case 'bulk':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="9" cy="8" r="3" />
          <circle cx="16.5" cy="9" r="2.5" />
          <path d="M3.5 19c.7-3 2.9-4.5 5.5-4.5S14 16 14.7 19" />
          <path d="M14 14.7c1.4-.7 3-.8 4.8.1 1.5.8 2.4 2.2 2.7 4.2" />
        </svg>
      )
    case 'support':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4.5 12a7.5 7.5 0 0 1 15 0" />
          <path d="M5.5 12v3.5a2 2 0 0 0 2 2H9v-7H7.5A2 2 0 0 0 5.5 12Z" />
          <path d="M18.5 12v3.5a2 2 0 0 1-2 2H15v-7h1.5a2 2 0 0 1 2 2Z" />
          <path d="M12 19.5v1M10 21.5h4" />
        </svg>
      )
    default:
      return null
  }
}

export function ContactPage() {
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null)
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    errors,
    isSubmitting,
    serverError,
    files,
    filesError,
    addFiles,
    removeFile,
    sent,
    sendAnother,
    onSubmit,
  } = useContactForm()
  const fileInput = useRef<HTMLInputElement>(null)

  useDocumentSeo({
    title: CONTACT_SEO.title,
    canonicalPath: '/contact',
    description: CONTACT_SEO.description,
  })

  return (
    <main className="marketing-page enquiry-page">
      <header className="enquiry-hero site-hero-banner" aria-labelledby="enquiry-title">
        <SiteHeroImage alt="Contact AssetHive3D banner" src={CONTACT_HERO_IMAGE_SRC} width={4216} height={992} />
        <div className="enquiry-hero__content">
          <h1 id="enquiry-title">
            Contact <span>Us</span>
          </h1>
          <p className="enquiry-hero__lead">
            Tell us about a problem, a complaint or a question, and our team will reply by email.
          </p>
        </div>
      </header>

      <div className="enquiry-page__inner">
        <div className="enquiry-layout">
          <section className="enquiry-form-card" aria-labelledby={sent ? 'enquiry-sent-title' : 'enquiry-form-title'}>
            {sent ? <ContactSent sent={sent} onSendAnother={sendAnother} /> : (<>
            <header className="enquiry-form-card__header">
              <h2 id="enquiry-form-title">Send Us a Message</h2>
              <p>
                Problems with an order or download, refunds, complaints and questions.
                Need custom 3D work? <Link to="/custom-projects">Start a custom project</Link>.
              </p>
            </header>

            {serverError ? <Alert variant="error" message={serverError} /> : null}

            <form
              className="enquiry-form"
              onSubmit={handleSubmit(onSubmit)}
              noValidate
            >
              <div className="contact-honeypot" aria-hidden="true">
                <label htmlFor="website">Website</label>
                <input
                  id="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  {...register('website')}
                />
              </div>

              <div className="enquiry-form__row">
                <FormField id="name" label="Your Name *" error={errors.name?.message}>
                  <Input
                    id="name"
                    type="text"
                    autoComplete="name"
                    hasError={Boolean(errors.name)}
                    aria-invalid={Boolean(errors.name)}
                    aria-describedby={errors.name ? 'name-error' : undefined}
                    {...register('name')}
                  />
                </FormField>

                <FormField
                  id="email"
                  label="Email Address *"
                  error={errors.email?.message}
                >
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    hasError={Boolean(errors.email)}
                    aria-invalid={Boolean(errors.email)}
                    aria-describedby={errors.email ? 'email-error' : undefined}
                    {...register('email')}
                  />
                  <EmailSuggestion
                    email={watch('email') ?? ''}
                    onAccept={(email) => setValue('email', email, { shouldValidate: true })}
                  />
                </FormField>
              </div>

              <div className="enquiry-form__row">
                <FormField id="topic" label="What is it about? *" error={errors.topic?.message}>
                  <select
                    id="topic"
                    className={`ui-input enquiry-select${errors.topic ? ' ui-input--error' : ''}`}
                    aria-invalid={Boolean(errors.topic)}
                    aria-describedby={errors.topic ? 'topic-error' : undefined}
                    {...register('topic')}
                  >
                    <option value="" disabled>
                      Choose a topic
                    </option>
                    {CONTACT_TOPICS.map((topic) => (
                      <option key={topic} value={topic}>
                        {topic}
                      </option>
                    ))}
                  </select>
                </FormField>

                <FormField
                  id="orderNumber"
                  label="Order Number (Optional)"
                  error={errors.orderNumber?.message}
                >
                  <Input
                    id="orderNumber"
                    type="text"
                    autoComplete="off"
                    placeholder="From your receipt email"
                    hasError={Boolean(errors.orderNumber)}
                    aria-invalid={Boolean(errors.orderNumber)}
                    aria-describedby={errors.orderNumber ? 'orderNumber-error' : undefined}
                    {...register('orderNumber')}
                  />
                </FormField>
              </div>

              <FormField id="subject" label="Subject *" error={errors.subject?.message}>
                <Input
                  id="subject"
                  type="text"
                  autoComplete="off"
                  hasError={Boolean(errors.subject)}
                  aria-invalid={Boolean(errors.subject)}
                  aria-describedby={errors.subject ? 'subject-error' : undefined}
                  {...register('subject')}
                />
              </FormField>

              <FormField
                id="message"
                label="Your Message *"
                error={errors.message?.message}
              >
                <textarea
                  id="message"
                  className={`ui-input enquiry-textarea${errors.message ? ' ui-input--error' : ''}`}
                  rows={7}
                  autoComplete="off"
                  aria-invalid={Boolean(errors.message)}
                  aria-describedby={errors.message ? 'message-error' : undefined}
                  {...register('message')}
                />
              </FormField>

              <div className="enquiry-files">
                <label htmlFor="attachments" className="form-field__label">
                  Screenshots or Files (Optional)
                </label>
                <input
                  ref={fileInput}
                  id="attachments"
                  type="file"
                  multiple
                  accept={REFERENCE_FILE_ACCEPT}
                  aria-describedby="attachments-hint"
                  onChange={(event) => {
                    addFiles(event.target.files)
                    // The chosen files are listed below, so the same one can be picked again.
                    if (fileInput.current) fileInput.current.value = ''
                  }}
                />
                <p id="attachments-hint" className="enquiry-files__hint">{REFERENCE_FILE_HINT}</p>
                {files.length ? (
                  <ul className="enquiry-files__list">
                    {files.map((file, index) => (
                      <li key={`${file.name}-${index}`}>
                        <span>{file.name}</span>
                        <button type="button" onClick={() => removeFile(index)} aria-label={`Remove ${file.name}`}>
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {filesError ? (
                  <p className="form-field__error" role="alert">{filesError}</p>
                ) : null}
              </div>

              <div className="enquiry-consent">
                <label className="enquiry-consent__label">
                  <input type="checkbox" {...register('privacyAccepted')} />
                  <span>
                    I agree to the{' '}
                    <Link to="/privacy">Privacy Policy</Link> and allow the team to contact
                    me about this message.
                  </span>
                </label>
                {errors.privacyAccepted ? (
                  <p className="form-field__error" role="alert">
                    {errors.privacyAccepted.message}
                  </p>
                ) : null}
              </div>

              <div className="enquiry-form__actions">
                <Button type="submit" isLoading={isSubmitting} className="enquiry-submit">
                  <span className="enquiry-submit__icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24">
                      <path d="M4 11.5 20 4l-5.5 16-3-6.5L4 11.5Z" />
                    </svg>
                  </span>
                  Send Message
                </Button>
                <p className="enquiry-form__response-note">
                  We usually respond within 24 hours.
                </p>
              </div>
            </form>

            </>)}
          </section>

          <aside className="enquiry-sidebar" aria-label="Contact help">
            <section className="enquiry-topics" aria-labelledby="enquiry-topics-title">
              <header className="enquiry-topics__header">
                <div className="enquiry-topics__heading">
                  <span className="enquiry-topics__badge" aria-hidden="true">
                    <svg viewBox="0 0 24 24">
                      <path d="M5 5h14v9.5H9.2L5 18V5Z" />
                      <path d="M9 9.5h6M9 12.5h4" />
                    </svg>
                  </span>
                  <div>
                    <h2 id="enquiry-topics-title">How can we help?</h2>
                  </div>
                </div>
              </header>
              <ul className="enquiry-topics__list">
                {HELP_TOPICS.map((topic) => (
                  <li key={topic.title}>
                    <span
                      className={`enquiry-topics__icon enquiry-topics__icon--${topic.icon}`}
                      aria-hidden="true"
                    >
                      <TopicIcon name={topic.icon} />
                    </span>
                    <div className="enquiry-topics__copy">
                      <strong>{topic.title}</strong>
                      <p>{topic.description}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <section className="enquiry-faq" aria-labelledby="enquiry-faq-title">
              <div className="enquiry-faq__header">
                <h2 id="enquiry-faq-title">Frequently Asked Questions</h2>
                <Link className="enquiry-faq__view-all" to="/faq">
                  View All
                </Link>
              </div>
              <div className="enquiry-faq__list">
                {FAQ_ITEMS.map((item, index) => {
                  const isOpen = openFaqIndex === index
                  const panelId = `enquiry-faq-panel-${index}`
                  const buttonId = `enquiry-faq-button-${index}`
                  return (
                    <div
                      key={item.question}
                      className={`enquiry-faq__item${isOpen ? ' enquiry-faq__item--open' : ''}`}
                    >
                      <h3>
                        <button
                          id={buttonId}
                          type="button"
                          className="enquiry-faq__question"
                          aria-expanded={isOpen}
                          aria-controls={panelId}
                          onClick={() => setOpenFaqIndex(isOpen ? null : index)}
                        >
                          <span>{item.question}</span>
                          <span className="enquiry-faq__chevron" aria-hidden="true">
                            {isOpen ? '▾' : '▸'}
                          </span>
                        </button>
                      </h3>
                      {isOpen ? (
                        <div
                          id={panelId}
                          role="region"
                          aria-labelledby={buttonId}
                          className="enquiry-faq__answer"
                        >
                          <p>{item.answer}</p>
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </section>

            <div className="enquiry-contact-cards">
              <div className="enquiry-contact-card">
                <span className="enquiry-contact-card__icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <path d="M4 6h16v12H4z" />
                    <path d="m4 7 8 6 8-6" />
                  </svg>
                </span>
                <div>
                  <p className="enquiry-contact-card__label">Email</p>
                  <a href="mailto:support@3dhub.com">support@3dhub.com</a>
                </div>
              </div>
              <div className="enquiry-contact-card">
                <span className="enquiry-contact-card__icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <circle cx="12" cy="12" r="8" />
                    <path d="M12 8v5l3 2" />
                  </svg>
                </span>
                <div>
                  <p className="enquiry-contact-card__label">Working Hours</p>
                  <p>Mon - Fri: 9:30 AM - 6:30 PM (IST)</p>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </main>
  )
}
