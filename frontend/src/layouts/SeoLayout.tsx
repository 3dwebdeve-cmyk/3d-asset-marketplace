import { useEffect, useId, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'

import { AdminIcon } from '../components/admin/AdminIcon'
import { Button } from '../components/ui/Button'
import { ErrorState } from '../components/ui/ErrorState'
import { PageSkeleton } from '../components/ui/Skeleton'
import { ADMIN_BASE } from '../config/adminPaths'
import { seoNavItems } from '../config/seoNav'
import { useDocumentSeo } from '../hooks/useDocumentSeo'
import { useNotFoundChrome } from '../hooks/useNotFoundChrome'
import { useSeoSession } from '../hooks/useSeoSession'
import { isAdministrator } from '../lib/roles'
import '../styles/admin-layout.css'

/** The SEO console's own frame: its sidebar, header and sign-out. Shares the console styles. */
export function SeoLayout() {
  const navId = useId()
  const { user, isLoading, isError, isOutsideOffice, error, isFetching, refetch, signOut } =
    useSeoSession()
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false)
  const location = useLocation()
  const { isNotFound } = useNotFoundChrome()

  useDocumentSeo({
    title: 'SEO console | AssetHive3D',
    description: 'Private SEO console.',
    robots: 'noindex, nofollow',
  })

  useEffect(() => {
    setIsMobileNavOpen(false)
  }, [location.pathname])

  const currentLabel =
    seoNavItems.find((item) =>
      item.end
        ? location.pathname === item.to
        : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`),
    )?.label ?? 'Home'

  if (isLoading) {
    return <PageSkeleton label="Opening the SEO console..." pathname={location.pathname} />
  }

  if (isOutsideOffice) {
    return (
      <div className="admin-layout admin-layout--centered">
        <ErrorState
          title="The SEO console works from the office network"
          description="Connect from the office, then try again."
          action={
            <Button variant="secondary" isLoading={isFetching} onClick={() => refetch()}>
              Try again
            </Button>
          }
        />
      </div>
    )
  }

  if (isError) {
    return (
      <div className="admin-layout admin-layout--centered">
        <ErrorState
          title="Could not open the SEO console"
          error={error}
          action={
            <Button variant="secondary" isLoading={isFetching} onClick={() => refetch()}>
              Retry
            </Button>
          }
        />
      </div>
    )
  }

  if (isNotFound) {
    return <Outlet />
  }

  return (
    <div className="admin-layout seo-layout">
      {isMobileNavOpen ? (
        <button
          type="button"
          className="admin-layout__overlay"
          aria-label="Close navigation menu"
          onClick={() => setIsMobileNavOpen(false)}
        />
      ) : null}

      <aside
        className={`admin-sidebar${isMobileNavOpen ? ' admin-sidebar--open' : ''}`}
        aria-label="SEO console navigation"
      >
        <div className="admin-sidebar__brand">
          <span className="admin-sidebar__logo-plate">
            <img
              src="/images/AssetHive%203D.svg"
              alt="AssetHive3D"
              className="admin-sidebar__logo"
              width={176}
              height={30}
            />
          </span>
          <p className="admin-sidebar__title">SEO Console</p>
        </div>

        <p className="admin-sidebar__group-label">Main</p>

        <nav id={navId} className="admin-sidebar__nav" aria-label="SEO console sections">
          <ul className="admin-sidebar__list">
            {seoNavItems.map((item) => {
              const isActive = item.end
                ? location.pathname === item.to
                : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)

              return (
                <li key={item.to}>
                  {item.enabled ? (
                    <Link
                      to={item.to}
                      aria-current={isActive ? 'page' : undefined}
                      className={`admin-sidebar__link${isActive ? ' admin-sidebar__link--active' : ''}`}
                      onClick={() => setIsMobileNavOpen(false)}
                    >
                      <AdminIcon name={item.icon} />
                      <span className="admin-sidebar__label">{item.label}</span>
                    </Link>
                  ) : (
                    <span
                      className="admin-sidebar__link admin-sidebar__link--disabled"
                      aria-disabled="true"
                    >
                      <AdminIcon name={item.icon} />
                      <span className="admin-sidebar__label">{item.label}</span>
                      {item.comingSoon ? <span className="admin-sidebar__badge">Soon</span> : null}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        </nav>

        {isAdministrator(user?.role) ? (
          <>
            <p className="admin-sidebar__group-label">Other</p>
            <ul className="admin-sidebar__list">
              <li>
                <Link to={ADMIN_BASE} className="admin-sidebar__link">
                  <AdminIcon name="arrow-left" />
                  <span className="admin-sidebar__label">Admin console</span>
                </Link>
              </li>
            </ul>
          </>
        ) : null}
      </aside>

      <div className="admin-layout__main">
        <header className="admin-header">
          <div className="admin-header__start">
            <button
              type="button"
              className="admin-header__menu-button"
              aria-expanded={isMobileNavOpen}
              aria-controls={navId}
              onClick={() => setIsMobileNavOpen((open) => !open)}
            >
              Menu
            </button>
            <p className="admin-header__breadcrumb" aria-label="Breadcrumb">
              <AdminIcon name="home" size={16} />
              <span className="admin-header__crumb">SEO</span>
              <span className="admin-header__crumb-sep" aria-hidden="true">
                /
              </span>
              <span className="admin-header__title">{currentLabel}</span>
            </p>
          </div>

          <div className="admin-header__actions">
            {user?.full_name ? (
              <div className="admin-header__profile">
                <span className="admin-header__avatar" aria-hidden="true">
                  {user.full_name.trim().charAt(0).toUpperCase()}
                </span>
                <span className="admin-header__profile-text">
                  <span className="admin-header__user" aria-label="Signed in as">
                    {user.full_name}
                  </span>
                  <span className="admin-header__role">{user.role}</span>
                </span>
              </div>
            ) : null}
            <Button variant="secondary" onClick={() => signOut()}>
              Sign out
            </Button>
          </div>
        </header>

        <div className="admin-layout__content">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
