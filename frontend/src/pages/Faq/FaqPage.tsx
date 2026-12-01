import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { FAQ_PATH, LICENSE_PATH, REFUND_POLICY_PATH } from '../../lib/legalDocuments'
import { LINE_LABELS, PRICED_KINDS } from '../../lib/packages'
import { FAQ_SEO } from '../../lib/seoPages'
import '../../styles/faq.css'

/** Keep in step with the backend's DOWNLOADS_PER_PURCHASE. */
const DOWNLOADS_PER_PURCHASE = 5

const link = (to: string, text: string) => <Link className="auth-link" to={to}>{text}</Link>

const FAQ_GROUPS: { title: string; description: string; icon: string; items: { question: string; answer: ReactNode }[] }[] = [
  {
    title: 'Buying and payment',
    description: 'Questions about accounts, payments, packages, and invoices.',
    icon: 'M3 9h18M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
    items: [
      {
        question: 'Do I need an account to buy?',
        answer: <>Yes. Sign up with your email or Google, and confirm your email address before checkout. Free models download without an account.</>,
      },
      {
        question: 'How do I pay?',
        answer: <>Checkout runs on Stripe, so your card details never reach our servers. You can pay with any method Stripe shows at checkout. Prices are in US dollars.</>,
      },
      {
        question: 'What are packages?',
        answer: <>Many models are sold in packages, so you pay only for the files you need: {PRICED_KINDS.map((kind) => LINE_LABELS[kind]).join(', ')}. A model shows only the packages it has. {LINE_LABELS.bundle} gives you every package of a model, including the whole file, at 25% off the total.</>,
      },
      {
        question: 'Do I get an invoice?',
        answer: <>Yes. We email a receipt after payment, and you can download a PDF invoice from Dashboard → Orders → your order.</>,
      },
    ],
  },
  {
    title: 'Downloads and files',
    description: 'Questions about accessing, downloading, and file formats.',
    icon: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
    items: [
      {
        question: 'Where do I find my files?',
        answer: <>Your download starts on the payment confirmation page, and every purchase stays in Dashboard → Downloads.</>,
      },
      {
        question: 'How many times can I download a purchase?',
        answer: <>Each package you buy can be downloaded {DOWNLOADS_PER_PURCHASE} times. A download link works only for a short time, so if one stops working, start the download again from your dashboard. If you run out of downloads, {link('/contact', 'contact us')}.</>,
      },
      {
        question: 'Which file formats and software are included?',
        answer: <>It depends on the package. {LINE_LABELS.glb_only} is a GLB file with its textures for web viewers, AR and game engines; {LINE_LABELS['3ds_max']} has the 3ds Max scene with FBX, renders and textures. Each model page lists its formats and details, and each plugin page lists the software it supports.</>,
      },
      {
        question: 'Can I see a model before buying it?',
        answer: <>Yes. Model pages show images, and many also have a 3D or 360° preview you can turn.</>,
      },
    ],
  },
  {
    title: 'Licenses',
    description: 'Usage rights and license certificates.',
    icon: 'M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5',
    items: [
      {
        question: 'What may I do with a model I buy?',
        answer: <>Use it in personal and commercial projects, such as renders, animations, websites and games, and change it as you like. You may not sell or share the model files. Each item&apos;s page shows its license type; our {link(LICENSE_PATH, 'License page')} explains each one.</>,
      },
      {
        question: 'Can I use a model in client work or a game?',
        answer: <>Yes, as long as the client or players cannot get the model&apos;s files out of the finished work. A client who wants the files themselves needs their own license.</>,
      },
      {
        question: 'Where is my license certificate?',
        answer: <>Open the order in Dashboard → Orders and choose License next to the item. The PDF shows your license ID and a link anyone can use to check it.</>,
      },
    ],
  },
  {
    title: 'Refunds',
    description: 'Refund eligibility and how to submit a request.',
    icon: 'M4 4v6h6M4 10a8 8 0 1 1 2 8',
    items: [
      {
        question: 'Can I get a refund?',
        answer: <>Digital files cannot be returned, so we do not refund a change of mind. We do refund within 14 days if the files are faulty, clearly differ from the listing, were bought twice by mistake, or could not be downloaded because of a fault on our side. See our {link(REFUND_POLICY_PATH, 'Refund Policy')}.</>,
      },
      {
        question: 'How do I ask for a refund?',
        answer: <>Use the {link('/contact', 'contact page')} and include your order number, the item and package, and what is wrong. Refunds go back to your original payment method, usually within 5 to 10 business days.</>,
      },
    ],
  },
  {
    title: 'Your account',
    description: 'Passwords, account data, and reviews.',
    icon: 'M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    items: [
      {
        question: 'I forgot my password.',
        answer: <>Choose {link('/forgot-password', 'Forgot password')} on the sign-in page. The reset link works for 15 minutes.</>,
      },
      {
        question: 'How do I download my data or delete my account?',
        answer: <>Go to your profile, under Your data. Download my data gives you a copy. To delete your account, we email you a link, and the account is deleted only when you open it. Orders and invoices are kept because tax law requires it, and your reviews stay as &ldquo;Former customer&rdquo;.</>,
      },
      {
        question: 'Who can leave reviews?',
        answer: <>Any signed-in customer can comment, but only people who bought an item can give it a star rating.</>,
      },
    ],
  },
  {
    title: 'Custom projects',
    description: 'Custom models, renders, and project enquiries.',
    icon: 'm12 3 9 5v8l-9 5-9-5V8l9-5Zm-9 5 9 5 9-5m-9 5v8',
    items: [
      {
        question: 'Can you make a custom model or render for me?',
        answer: <>Yes. Go to {link('/custom-projects', 'Custom Projects')}, choose a service and fill in the brief. You can attach up to 10 reference files (10 MB in total): images, PDF, 3D, CAD or ZIP. We reply by email with a quotation, and its terms cover payment, delivery and refunds.</>,
      },
      {
        question: 'How do I contact you?',
        answer: <>Use the {link('/contact', 'contact page')}. We reply by email.</>,
      },
    ],
  },
]

function FaqIcon({ path }: { path: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  )
}

export function FaqPage() {
  useDocumentSeo({ title: FAQ_SEO.title, canonicalPath: FAQ_PATH, description: FAQ_SEO.description })
  const [category, setCategory] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [query, setQuery] = useState('')
  const visibleGroups = FAQ_GROUPS.filter((group) => !category || category === group.title)
    .map((group) => ({
      ...group,
      items: group.items.filter(({ question }) =>
        `${group.title} ${group.description} ${question}`.toLowerCase().includes(query),
      ),
    }))
    .filter((group) => group.items.length > 0)

  return (
    <main className="faq-page">
      <div className="faq-page__inner">
        <header className="faq-page__intro">
          <p className="faq-page__eyebrow">Help Center</p>
          <h1>Frequently asked questions</h1>
          <p>Find quick answers to common questions about buying, downloads, licenses, and more on AssetHive3D.</p>
        </header>

        <form className="faq-page__search" role="search" aria-label="FAQ search" onSubmit={(event) => {
          event.preventDefault()
          setQuery(searchInput.trim().toLowerCase())
        }}>
          <FaqIcon path="M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z" />
          <input type="search" aria-label="Search questions or topics" placeholder="Search for a question or topic..." value={searchInput} onChange={(event) => {
            setSearchInput(event.target.value)
            if (!event.target.value.trim()) setQuery('')
          }} />
          <button className="faq-page__action" type="submit">Search</button>
        </form>

        <div className="faq-page__categories" role="group" aria-label="FAQ categories">
          <button type="button" aria-pressed={!category} onClick={() => setCategory('')}>All questions</button>
          {FAQ_GROUPS.map(({ title }) => (
            <button key={title} type="button" aria-pressed={category === title} onClick={() => setCategory(title)}>
              {title === 'Your account' ? 'My account' : title}
            </button>
          ))}
        </div>

        <div className="faq-page__topics">
          {visibleGroups.map((group) => (
            <section className="faq-page__topic" key={group.title}>
              <header className="faq-page__topic-header">
                <span className="faq-page__icon"><FaqIcon path={group.icon} /></span>
                <h2>{group.title}</h2>
              </header>
              {group.items.map((item) => (
                <details key={item.question} className="faq-page__item">
                  <summary>{item.question}</summary>
                  <p>{item.answer}</p>
                </details>
              ))}
            </section>
          ))}
        </div>
        {visibleGroups.length === 0 && <p className="faq-page__empty" role="status">No matching questions. Try another search or category.</p>}

        <section className="faq-page__support">
          <span className="faq-page__icon"><FaqIcon path="M4 13v-2a8 8 0 0 1 16 0v2m-16 0h3v6H4a2 2 0 0 1-2-2v-2a2 2 0 0 1 2-2Zm16 0h-3v6h3a2 2 0 0 0 2-2v-2a2 2 0 0 0-2-2Zm0 6c0 2-3 3-8 3" /></span>
          <div>
            <h2>Still have questions?</h2>
            <p>Can’t find the answer you’re looking for? Contact our support team.</p>
          </div>
          <Link className="faq-page__action" to="/contact">Contact support <FaqIcon path="M4 12h15m-6-6 6 6-6 6" /></Link>
        </section>
      </div>
    </main>
  )
}
