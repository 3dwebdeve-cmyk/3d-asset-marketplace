import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { FAQ_PATH, LICENSE_PATH, REFUND_POLICY_PATH } from '../../lib/legalDocuments'
import { LINE_LABELS, PRICED_KINDS } from '../../lib/packages'
import { FAQ_SEO } from '../../lib/seoPages'
import '../../styles/marketing.css'

/** Keep in step with the backend's DOWNLOADS_PER_PURCHASE. */
const DOWNLOADS_PER_PURCHASE = 5

const link = (to: string, text: string) => <Link className="auth-link" to={to}>{text}</Link>

const FAQ_GROUPS: { title: string; items: { question: string; answer: ReactNode }[] }[] = [
  {
    title: 'Buying and payment',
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

export function FaqPage() {
  useDocumentSeo({ title: FAQ_SEO.title, canonicalPath: FAQ_PATH, description: FAQ_SEO.description })

  return (
    <main className="marketing-page legal-document-page faq-page">
      <div className="marketing-page__inner">
        <header className="marketing-page__intro">
          <p className="marketing-page__eyebrow">Help</p>
          <h1>Frequently asked questions</h1>
          <p className="home-page__subtitle">
            Answers about buying, downloads, licenses, refunds, your account and custom projects.
          </p>
        </header>

        <div className="legal-document-page__body">
          {FAQ_GROUPS.map((group) => (
            <section key={group.title}>
              <h2>{group.title}</h2>
              {group.items.map((item) => (
                <details key={item.question} className="faq-page__item">
                  <summary>{item.question}</summary>
                  <p>{item.answer}</p>
                </details>
              ))}
            </section>
          ))}
        </div>

        <p className="home-page__subtitle">
          Didn&apos;t find your answer?{' '}
          <Link className="auth-link" to="/contact">
            Contact us
          </Link>
          .
        </p>
      </div>
    </main>
  )
}
