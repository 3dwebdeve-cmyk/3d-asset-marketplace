/** What a page looks like in Google results and when shared, as the team types. */

interface GooglePreviewProps {
  url: string
  title: string
  description: string
  noindex: boolean
}

// Google cuts titles at about 600 pixels and descriptions at about 920; these are close enough.
const TITLE_CUT = 60
const DESCRIPTION_CUT = 158

function cut(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text
}

function breadcrumbUrl(url: string): string {
  try {
    const parsed = new URL(url)
    const parts = parsed.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part))
    return [parsed.host, ...parts].join(' › ')
  } catch {
    return url
  }
}

export function GooglePreview({ url, title, description, noindex }: GooglePreviewProps) {
  return (
    <figure className="seo-preview seo-preview--google" aria-label="Google preview">
      <figcaption className="seo-preview__label">Google preview</figcaption>
      {noindex ? (
        <p className="seo-preview__hidden">Noindex: Google will not list this page.</p>
      ) : (
        <div className="seo-google">
          <span className="seo-google__url">{breadcrumbUrl(url)}</span>
          <span className="seo-google__title">{cut(title, TITLE_CUT)}</span>
          <span className="seo-google__description">{cut(description, DESCRIPTION_CUT)}</span>
        </div>
      )}
    </figure>
  )
}

interface SharePreviewProps {
  host: string
  title: string
  description: string
  image: string
  imageAlt: string
}

export function SharePreview({ host, title, description, image, imageAlt }: SharePreviewProps) {
  return (
    <figure className="seo-preview seo-preview--share" aria-label="Share preview">
      <figcaption className="seo-preview__label">Share preview (Facebook, LinkedIn, X, WhatsApp)</figcaption>
      <div className="seo-share">
        {image ? <img className="seo-share__image" src={image} alt={imageAlt} loading="lazy" /> : <div className="seo-share__image seo-share__image--none" />}
        <div className="seo-share__text">
          <span className="seo-share__host">{host.toUpperCase()}</span>
          <span className="seo-share__title">{cut(title, 90)}</span>
          <span className="seo-share__description">{cut(description, 140)}</span>
        </div>
      </div>
    </figure>
  )
}
