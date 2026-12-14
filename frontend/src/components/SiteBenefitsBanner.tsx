import { SITE_BENEFITS, SITE_BENEFIT_ICON_COLOR } from '../lib/siteBenefits'

export function SiteBenefitsBanner() {
  return (
    <section className="site-features-banner" aria-label="Our features">
      <div className="site-features-banner__content">
        <div className="site-features-banner__grid">
          {SITE_BENEFITS.map((item) => (
            <div key={item.title} className="site-features-banner__item">
              <span className="site-features-banner__icon">
                <svg viewBox={item.viewBox} width="36" height="36" fill="none" aria-hidden="true">
                  {item.paths.map((d) => <path key={d} fill={SITE_BENEFIT_ICON_COLOR} d={d} />)}
                </svg>
              </span>
              <div className="site-features-banner__info">
                <p className="site-features-banner__title">{item.title}</p>
                <p className="site-features-banner__text">{item.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
