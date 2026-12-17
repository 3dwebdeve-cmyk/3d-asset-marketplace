import { useEffect, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { DOWNLOAD_ACCESS_HOURS } from '../../lib/downloadTerms'
import { FAQ_PATH, LICENSE_PATH, REFUND_POLICY_PATH } from '../../lib/legalDocuments'
import { LINE_LABELS, PRICED_KINDS } from '../../lib/packages'
import { FAQ_BREADCRUMB, FAQ_SEO } from '../../lib/seoPages'
import '../../styles/faq.css'

const link = (to: string, text: string) => <Link className="auth-link" to={to}>{text}</Link>

/** "a, b and c" */
function listOf(items: readonly string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

// The page's questions. Each one is an <h3> in the page, and scripts/textPages.tsx reads them,
// as plain text, into the page's FAQPage data: what visitors read is what search engines get.
const FAQ_GROUPS: { id: string; title: string; icon: string; items: { question: string; answer: ReactNode }[] }[] = [
  {
    id: 'buying',
    title: 'Buying and Payment',
    icon: 'M3 9h18M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
    items: [
      {
        question: 'Do I need an account to purchase 3D models?',
        answer: <p>Yes. Create an AssetHive3D account with your email address or Google account, and confirm your email address before you buy premium 3D models. Free 3D models download without an account.</p>,
      },
      {
        question: 'What payment methods does AssetHive3D accept?',
        answer: <p>Payments are processed securely by Stripe, so your card details never reach our servers. You can pay with any method Stripe shows at checkout. All prices are in US dollars (USD).</p>,
      },
      {
        question: 'What 3D model packages are available?',
        answer: <p>Many models are sold in packages, so you pay only for the files you need: {listOf(PRICED_KINDS.map((kind) => LINE_LABELS[kind]))}. Each model page shows only the packages that model has, with what each one contains and its price. {LINE_LABELS.bundle} gives you every package of a model, including the {LINE_LABELS.whole}, at a discount on the total.</p>,
      },
      {
        question: 'Can I download an invoice for my purchase?',
        answer: <p>Yes. We email you a payment receipt, and you can download a PDF invoice at any time from Dashboard → Orders → your order.</p>,
      },
    ],
  },
  {
    id: 'downloads',
    title: 'Downloads and File Formats',
    icon: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
    items: [
      {
        question: 'How do I download my purchased 3D models?',
        answer: <p>Your download starts on the payment confirmation page, and every purchase stays in Dashboard → Downloads.</p>,
      },
      {
        question: 'How long are my purchased 3D models available for download?',
        answer: <p>You can download them as often as you need for {DOWNLOAD_ACCESS_HOURS} hours after your payment, so download your files straight away. After the {DOWNLOAD_ACCESS_HOURS} hours, buy the item again to download it again; your license to use the files you already have never expires. Each download link works only for a short time, so if one stops working, start the download again from your dashboard. If something went wrong with a download, {link('/contact', 'contact us')}.</p>,
      },
      {
        question: 'Which 3D model file formats are included?',
        answer: <p>It depends on the package. {LINE_LABELS.glb_only} is a GLB file with its textures, for web viewers, AR and game engines. The {LINE_LABELS['3ds_max']} package has the 3ds Max scene with FBX, renders and textures. Each model page lists the files in every package.</p>,
      },
      {
        question: 'Can I preview a 3D model before purchasing?',
        answer: <p>Yes. Model pages show rendered images, and many also have an interactive 3D or 360° preview you can turn.</p>,
      },
      {
        question: 'Are textures and materials included with 3D models?',
        answer: <p>It depends on the model and the package. Each package on a model page lists what its zip contains: the model files and their formats, the number of textures and their image formats, and any renders.</p>,
      },
      {
        question: 'How do I check whether a 3D model works with my software?',
        answer: <p>Each model page lists the software the model was made in and the file formats in every package. GLB and FBX files open in most 3D software and game engines, while 3ds Max scenes need 3ds Max. For plugins, each plugin page lists the software it supports.</p>,
      },
    ],
  },
  {
    id: 'licensing',
    title: '3D Model Licensing',
    icon: 'M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5',
    items: [
      {
        question: 'Can I use AssetHive3D models for commercial projects?',
        answer: <p>Yes, with the Standard or Extended License: renders, animations, films, advertising, websites, presentations, and product, architectural or interior visualization. Models with the Editorial License may be used only to report, explain or comment, such as in news, education and reviews, and never in advertising. Each model page shows its license type.</p>,
      },
      {
        question: 'Can I use purchased 3D models in games and client projects?',
        answer: <p>Yes. You can use a model in games, apps, AR and VR if it is built into the finished product and its files cannot be extracted in a usable form. Freelancers and studios may use models in work they deliver to a client; the client may use the finished work, but needs their own license to get the model files.</p>,
      },
      {
        question: 'What is the difference between the Standard, Extended and Editorial licenses?',
        answer: (
          <>
            <ul>
              <li><strong>Standard License:</strong> personal and commercial projects, including advertising, games and visualization.</li>
              <li><strong>Extended License:</strong> everything the Standard License allows, plus selling products where the model is the main part, such as 3D-printed copies, merchandise or game add-ons.</li>
              <li><strong>Editorial License:</strong> for models that show real brands, products, vehicles, buildings or people. They may be used for news, articles, education, reviews and documentaries, and not in advertising or on products.</li>
            </ul>
            <p>Read our {link(LICENSE_PATH, '3D Model License')} for full details.</p>
          </>
        ),
      },
      {
        question: 'Can I resell or redistribute downloaded 3D models?',
        answer: <p>No. Buying a model gives you a license to use it, not the copyright. You may not sell, share, give away or upload the model files, original or changed, for example on other marketplaces or in asset packs. You also may not use them to train AI or machine-learning models.</p>,
      },
      {
        question: 'How do I download my 3D model license certificate?',
        answer: <p>Open the order in Dashboard → Orders and choose License next to the item. The PDF shows your license ID and a link anyone can open to check that the license is active. Free models have no certificate; our {link(LICENSE_PATH, 'License page')} is their license.</p>,
      },
    ],
  },
  {
    id: 'refunds',
    title: 'Refunds and Cancellations',
    icon: 'M4 4v6h6M4 10a8 8 0 1 1 2 8',
    items: [
      {
        question: 'Can I get a refund for a purchased 3D model?',
        answer: <p>Digital files cannot be returned, so we do not refund a change of mind. We do refund within 14 days if the files are faulty, clearly differ from the listing, were bought twice by mistake, or could not be downloaded because of a fault on our side. See our {link(REFUND_POLICY_PATH, 'Refund Policy')}.</p>,
      },
      {
        question: 'How do I request a refund?',
        answer: <p>Use the {link('/contact', 'contact page')} and include your order number, the item and package, and what is wrong. Approved refunds go back to your original payment method, usually within 5 to 10 business days.</p>,
      },
    ],
  },
  {
    id: 'account',
    title: 'Account Management',
    icon: 'M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    items: [
      {
        question: 'How do I reset my AssetHive3D password?',
        answer: <p>Choose {link('/forgot-password', 'Forgot password')} on the sign-in page and follow the email we send you. The reset link works for 15 minutes.</p>,
      },
      {
        question: 'How do I download my personal data or delete my account?',
        answer: <p>Go to your profile, under Your data. Download my data gives you a copy of your personal information. To delete your account, we email you a link, and the account is deleted only when you open it. Orders and invoices are kept because tax law requires it, and your reviews stay as &ldquo;Former customer&rdquo;.</p>,
      },
      {
        question: 'Can I leave a review for a 3D model?',
        answer: <p>Any signed-in customer can comment, but only customers who bought a model can give it a star rating.</p>,
      },
    ],
  },
  {
    id: 'custom-modeling',
    title: 'Custom 3D Modeling Services',
    icon: 'm12 3 9 5v8l-9 5-9-5V8l9-5Zm-9 5 9 5 9-5m-9 5v8',
    items: [
      {
        question: 'Does AssetHive3D offer custom 3D modeling services?',
        answer: <p>Yes. We make custom 3D models, architectural visualization, product renders and other 3D work to your project&apos;s needs.</p>,
      },
      {
        question: 'How do I request a custom 3D model?',
        answer: <p>Go to {link('/custom-projects', 'Custom Projects')}, choose a service and fill in the brief. You can attach up to 10 reference files (10 MB in total): images, PDF, 3D, CAD or ZIP. We reply by email with a quotation, and its terms cover payment, delivery and refunds.</p>,
      },
      {
        question: 'How do I contact AssetHive3D support?',
        answer: <p>Use the {link('/contact', 'contact page')} for help with purchases, downloads, licenses, technical questions or custom projects. We reply by email.</p>,
      },
    ],
  },
]

const QUESTION_COUNT = FAQ_GROUPS.reduce((total, group) => total + group.items.length, 0)

const questions = (count: number) => `${count} question${count === 1 ? '' : 's'}`

function FaqIcon({ path }: { path: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  )
}

export function FaqPage() {
  useDocumentSeo({ title: FAQ_SEO.title, canonicalPath: FAQ_PATH, description: FAQ_SEO.description })

  // A link to one topic (/faq#licensing) lands on it; ScrollToTop has already run.
  const { hash } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: 'start' })
  }, [hash])

  return (
    <main className="faq-page">
      <header className="faq-page__hero">
        <div className="faq-page__hero-inner">
          <nav className="faq-page__breadcrumbs" aria-label="Breadcrumb">
            <ol>
              <li><Link to="/">Home</Link></li>
              <li aria-current="page">{FAQ_BREADCRUMB}</li>
            </ol>
          </nav>
          <h1>AssetHive3D FAQ: Buying, Downloading and Licensing 3D Models</h1>
          <p>
            Answers to common questions about buying and downloading 3D models, file formats and software,
            model packages, commercial licensing, refunds and custom 3D modeling on AssetHive3D.
          </p>
        </div>
      </header>

      <div className="faq-page__layout">
        <aside className="faq-page__sidebar">
          <nav className="faq-page__categories" aria-label="FAQ categories">
            <p className="faq-page__categories-title">Categories</p>
            <ul>
              {FAQ_GROUPS.map((group) => (
                <li key={group.id}>
                  <a href={`#${group.id}`}>
                    <FaqIcon path={group.icon} />
                    <span>{group.title}</span>
                    <small aria-hidden="true">{group.items.length}</small>
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="faq-page__help">
            <strong>Need more help?</strong>
            <p>Our support team can help with purchases, downloads and technical questions.</p>
            <Link className="faq-page__action" to="/contact">Contact us</Link>
          </div>
        </aside>

        <div className="faq-page__content">
          <p className="faq-page__total">{questions(QUESTION_COUNT)} in {FAQ_GROUPS.length} topics</p>
          {FAQ_GROUPS.map((group) => (
            <section className="faq-page__topic" id={group.id} key={group.id} aria-labelledby={`${group.id}-title`}>
              <header className="faq-page__topic-header">
                <span className="faq-page__icon"><FaqIcon path={group.icon} /></span>
                <h2 id={`${group.id}-title`}>{group.title}</h2>
                <span className="faq-page__count">{questions(group.items.length)}</span>
              </header>
              <div className="faq-page__list">
                {group.items.map((item) => (
                  <details key={item.question} className="faq-page__item">
                    <summary><h3>{item.question}</h3><span className="faq-page__toggle" aria-hidden="true" /></summary>
                    <div className="faq-page__answer">{item.answer}</div>
                  </details>
                ))}
              </div>
            </section>
          ))}

          <section className="faq-page__support">
            <span className="faq-page__icon"><FaqIcon path="M4 13v-2a8 8 0 0 1 16 0v2m-16 0h3v6H4a2 2 0 0 1-2-2v-2a2 2 0 0 1 2-2Zm16 0h-3v6h3a2 2 0 0 0 2-2v-2a2 2 0 0 0-2-2Zm0 6c0 2-3 3-8 3" /></span>
            <div>
              <h2>Still have questions?</h2>
              <p>Can’t find the answer you’re looking for? Contact our support team.</p>
            </div>
            <Link className="faq-page__action" to="/contact">Contact support <FaqIcon path="M4 12h15m-6-6 6 6-6 6" /></Link>
          </section>
        </div>
      </div>
    </main>
  )
}
