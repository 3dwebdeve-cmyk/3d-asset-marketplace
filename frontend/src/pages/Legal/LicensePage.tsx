import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { useDocumentSeo } from '../../hooks/useDocumentSeo'
import { LICENSE_PATH, REFUND_POLICY_PATH, TERMS_PATH } from '../../lib/legalDocuments'
import { LICENSE_SEO } from '../../lib/seoPages'
import '../../styles/marketing.css'

const LICENSE_UPDATED = '2026-12-01'

/** What each 3D model license allows: [use, Standard, Extended, Editorial]. */
const MODEL_LICENSE_TABLE = [
  ['Renders, animation, film, websites and presentations', 'Yes', 'Yes', 'Editorial use only'],
  ['Advertising and marketing', 'Yes', 'Yes', 'No'],
  ['Games, apps, AR and VR (files cannot be extracted)', 'Yes', 'Yes', 'Editorial use only'],
  ['Products for sale where the model is the main part', 'No', 'Yes', 'No'],
  ['Selling or sharing the model files', 'No', 'No', 'No'],
  ['Training AI or machine-learning models', 'No', 'No', 'No'],
] as const

export function LicensePage() {
  useDocumentSeo({ title: LICENSE_SEO.title, canonicalPath: LICENSE_PATH, description: LICENSE_SEO.description })
  // Product pages link to a section (#standard, #plugins...); ScrollToTop has already run.
  const { hash } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: 'start' })
  }, [hash])

  return (
    <main className="marketing-page legal-document-page">
      <div className="marketing-page__inner">
        <header className="marketing-page__intro">
          <p className="marketing-page__eyebrow">Legal</p>
          <h1>License</h1>
          <p className="home-page__subtitle">
            Last updated <strong>{LICENSE_UPDATED}</strong>. What you may do with the 3D models and
            plugins you buy or download from AssetHive3D. Each item&apos;s page shows its license type.
          </p>
          <p className="home-page__subtitle">
            This license is part of our{' '}
            <Link className="auth-link" to={TERMS_PATH}>
              Terms of Service
            </Link>
            .
          </p>
        </header>

        <article className="legal-document-page__body">
          <section>
            <h2>1. The basics</h2>
            <p>
              When you buy or download an item, you get a license to use it. You do not buy the
              copyright: AssetHive3D and the item&apos;s creators keep ownership of the files.
            </p>
            <ul>
              <li>The license never expires, applies worldwide, and is not exclusive: others may license the same item.</li>
              <li>
                Downloads are limited: each purchase can be downloaded a set number of times within a set
                number of days of its first download. When they end, your license to the files you
                already downloaded does not: you only need to buy again to download again.
              </li>
              <li>It covers the license type shown on the item&apos;s page when you got it, and the packages you bought.</li>
              <li>The licensee is the person or company named on the order. Staff of a company that buys an item may use it in that company&apos;s work.</li>
              <li>
                Freelancers and studios may use items in work they deliver to a client. The client may use
                the finished work, but not the item&apos;s files on their own: for the files, the client
                needs their own license.
              </li>
              <li>Free models come with the Standard License unless their page says otherwise.</li>
            </ul>
          </section>

          <section id="standard">
            <h2>2. Standard License (3D models)</h2>
            <p>You may:</p>
            <ul>
              <li>
                use the model in any number of personal and commercial projects: renders, still images,
                animations, films, advertising, websites, presentations, and product, architectural or
                interior visualization;
              </li>
              <li>change it: edit the geometry, materials and textures, and combine it with other models;</li>
              <li>
                use it in games, apps, AR and VR, if the model is built into the finished product and its
                files cannot be extracted from it in a usable form;
              </li>
              <li>3D-print it for yourself or as a prototype, but not for sale.</li>
            </ul>
            <p>You may not:</p>
            <ul>
              <li>
                sell, share, give away or upload the model files, original or changed, for example on other
                marketplaces, in asset packs, templates or scene files, or in public repositories;
              </li>
              <li>
                sell products in which the model is the main thing the buyer gets, such as printed figures
                or merchandise (this needs the Extended License);
              </li>
              <li>use the model to train, fine-tune or test AI or machine-learning models, or put it in a dataset;</li>
              <li>claim you created it, or use it in a logo or trademark.</li>
            </ul>
          </section>

          <section id="extended">
            <h2>3. Extended License (3D models)</h2>
            <p>Everything the Standard License allows, and also:</p>
            <ul>
              <li>
                selling physical products made from the model, such as 3D-printed or manufactured copies
                and merchandise, in any quantity;
              </li>
              <li>
                selling digital products in which the model is the main part, such as game add-ons or items
                for virtual worlds, as long as the model&apos;s files cannot be extracted from them in a
                usable form.
              </li>
            </ul>
            <p>
              The Extended License still does not let you sell or share the model files themselves, or use
              them to train AI.
            </p>
          </section>

          <section id="editorial">
            <h2>4. Editorial License (3D models)</h2>
            <p>
              Some models show real brands, logos, products, vehicles, buildings or people, and carry the
              Editorial License. You may use them only to report, explain or comment, for example in news,
              articles, blogs, education, reviews and documentaries, following the Standard License&apos;s
              other rules.
            </p>
            <p>
              You may not use them in advertising or marketing, on packaging or products, or anywhere that
              suggests the owner of the brand, product or likeness supports you. The license gives you no
              rights to the trademarks, designs or likenesses shown; clearing those is up to you.
            </p>
          </section>

          <section>
            <h2>5. The model licenses side by side</h2>
            <div className="legal-document-page__table-wrap">
              <table className="legal-document-page__table">
                <thead>
                  <tr>
                    <th scope="col">Use</th>
                    <th scope="col">Standard</th>
                    <th scope="col">Extended</th>
                    <th scope="col">Editorial</th>
                  </tr>
                </thead>
                <tbody>
                  {MODEL_LICENSE_TABLE.map(([use, ...answers]) => (
                    <tr key={use}>
                      <th scope="row">{use}</th>
                      {answers.map((answer, index) => <td key={index}>{answer}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section id="plugins">
            <h2>6. Plugin licenses</h2>
            <p>
              Plugins are software. Every plugin license lets you use what you make with the plugin, such
              as models, scenes, renders and animations, in personal and commercial work without limits.
              The license type sets who may use the plugin:
            </p>
            <ul>
              <li><strong>Standard</strong>: one person, on the computers they use.</li>
              <li><strong>Extended</strong>: up to 5 people in the same company or team.</li>
              <li><strong>Commercial</strong>: everyone in one company, at all its locations.</li>
            </ul>
            <p>
              Under every plugin license, you may not share, resell or publish the plugin or a changed copy
              of it, let people your license does not cover use it, or remove or get around any license
              check.
            </p>
          </section>

          <section id="certificate">
            <h2>7. Your license certificate</h2>
            <p>
              Every paid item comes with a license certificate. Open the order in Dashboard → Orders and
              choose <strong>License</strong> next to the item to download it as a PDF. It shows the license
              ID, the licensee, the item and the license type, with a link anyone can open to check that
              the license is active. Free models have no certificate: this page is their license.
            </p>
          </section>

          <section>
            <h2>8. When the license ends</h2>
            <p>
              The license ends if the purchase is refunded in full (see our{' '}
              <Link className="auth-link" to={REFUND_POLICY_PATH}>
                Refund Policy
              </Link>
              ), if the payment is reversed, or if you break these terms. You must then stop using the item
              in new and existing projects and delete your copies of its files.
            </p>
          </section>

          <section>
            <h2>9. Other uses and changes</h2>
            <p>
              Need something this page does not cover, such as exclusive rights or a license for a whole
              team? Contact us and we will quote a custom license. We may update this page; the version in
              force when you got an item applies to that item.
            </p>
          </section>

          <p className="legal-document-page__draft-note">
            Draft for sandbox / pre-launch review. Have counsel finalize wording before public launch.
          </p>
        </article>

        <p className="home-page__subtitle">
          Questions?{' '}
          <Link className="auth-link" to="/contact">
            Contact us
          </Link>
          .
        </p>
      </div>
    </main>
  )
}
