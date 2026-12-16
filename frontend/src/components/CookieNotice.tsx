import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { Button } from './ui/Button'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { COOKIE_POLICY_PATH } from '../lib/legalDocuments'
import '../styles/cookie-notice.css'

/** Set once the visitor closes the notice. Listed under browser storage in the Cookie Policy. */
export const COOKIE_NOTICE_STORAGE_KEY = 'cookie_notice_seen'

function noticeSeen(): boolean {
  try {
    return window.localStorage.getItem(COOKIE_NOTICE_STORAGE_KEY) === '1'
  } catch {
    // Storage blocked: show the notice; closing it then lasts for this page load only.
    return false
  }
}

/**
 * A one-time notice that the site uses only strictly necessary cookies and storage. It is
 * information, not a consent request: there is nothing optional to accept or refuse. If
 * analytics or advertising cookies are ever added, this must become a real Accept / Reject
 * choice that loads those tools only after Accept.
 *
 * On phones it is a slim bar, and it gets out of the way of forms: once the visitor taps or
 * focuses into one, it stays hidden until they leave the page. That does not count as closing
 * it, so it shows again on the next page.
 */
export function CookieNotice() {
  const [visible, setVisible] = useState(() => !noticeSeen())
  const isPhone = useMediaQuery('(max-width: 640px)')
  const { pathname } = useLocation()
  // The page on which the visitor started using a form.
  const [formPage, setFormPage] = useState<string | null>(null)
  if (formPage !== null && formPage !== pathname) setFormPage(null)

  useEffect(() => {
    if (!visible || !isPhone) return
    // "click", not "pointerdown": a scroll swipe that starts on a form must not count. It is
    // needed beside "focusin" because iOS Safari does not focus a tapped button.
    const onFormUse = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('form')) setFormPage(pathname)
    }
    document.addEventListener('focusin', onFormUse, true)
    document.addEventListener('click', onFormUse, true)
    return () => {
      document.removeEventListener('focusin', onFormUse, true)
      document.removeEventListener('click', onFormUse, true)
    }
  }, [visible, isPhone, pathname])

  if (!visible || (isPhone && formPage === pathname)) return null

  const close = () => {
    try {
      window.localStorage.setItem(COOKIE_NOTICE_STORAGE_KEY, '1')
    } catch {
      // Storage blocked: hide it for now; it shows again on the next visit.
    }
    setVisible(false)
  }

  return (
    <section className="cookie-notice" aria-labelledby="cookie-notice-title">
      <h2 id="cookie-notice-title" className="cookie-notice__title">
        This website uses cookies.
      </h2>
      <p className="cookie-notice__text">
        {isPhone
          ? 'We only use essential cookies, no tracking.'
          : 'We only use the cookies needed to sign you in, keep the site secure and save your form drafts. No tracking or advertising cookies.'}
      </p>
      <div className="cookie-notice__actions">
        <Link className="ui-button ui-button--secondary cookie-notice__policy" to={COOKIE_POLICY_PATH}>
          Cookie Policy
        </Link>
        <Button type="button" className="cookie-notice__ok" onClick={close}>
          {isPhone ? 'OK' : 'OK, got it'}
        </Button>
      </div>
    </section>
  )
}
