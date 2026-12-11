import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Spinner } from './Spinner'

const StartupContext = createContext<{
  active: boolean
  register: () => () => void
} | null>(null)

// With server content on screen: how long startup must stay idle before the app takes over, so
// one loading step handing over to the next does not count as done.
const SERVER_CONTENT_SETTLE_MS = 50
// The real page is already on screen, so the app may take its time; past this, show it anyway,
// with its own loading and error messages, rather than leave a page whose menus do not work yet.
const SERVER_CONTENT_LIMIT_MS = 8000
/** On <html> while the server content is on screen: the app waits unseen (preloader.css). */
export const SERVER_CONTENT_WAITING_CLASS = 'server-content-waiting'

/**
 * Cover the app's startup work (legal versions, session, the page's code). Normally that is the
 * branded animation. A page whose real content came in the HTML (``serverContent``, see
 * main.tsx) shows that content instead, with no animation and no minimum time: the app replaces
 * it as soon as nothing is loading.
 */
export function StartupPreloader({ children, serverContent = null }: {
  children: ReactNode
  serverContent?: HTMLElement | null
}) {
  if (serverContent) {
    return <ServerContentStartup serverContent={serverContent}>{children}</ServerContentStartup>
  }
  return <AnimatedStartup>{children}</AnimatedStartup>
}

function ServerContentStartup({ children, serverContent }: { children: ReactNode; serverContent: HTMLElement }) {
  const [dismissed, setDismissed] = useState(false)
  const [pending, setPending] = useState(0)
  // The same count, current the moment a loading step starts. The state above reaches this
  // component a render later, and a busy phone can run the timer below before that render:
  // the app would then take over while it still shows only loading spinners.
  const pendingNow = useRef(0)
  const active = !dismissed

  const register = useCallback(() => {
    pendingNow.current += 1
    setPending(count => count + 1)
    return () => {
      pendingNow.current -= 1
      setPending(count => count - 1)
    }
  }, [])

  useEffect(() => {
    if (!active) return
    const timeout = window.setTimeout(() => setDismissed(true), SERVER_CONTENT_LIMIT_MS)
    return () => window.clearTimeout(timeout)
  }, [active])

  useEffect(() => {
    if (!active || pending > 0) return
    const timeout = window.setTimeout(() => {
      if (pendingNow.current === 0) setDismissed(true)
    }, SERVER_CONTENT_SETTLE_MS)
    return () => window.clearTimeout(timeout)
  }, [active, pending])

  // In the same frame as the app is revealed: never both on screen, never a moment of neither.
  useLayoutEffect(() => {
    if (!dismissed) return
    serverContent.remove()
    document.documentElement.classList.remove(SERVER_CONTENT_WAITING_CLASS)
  }, [dismissed, serverContent])

  return (
    <StartupContext.Provider value={{ active, register }}>
      {/* Waiting, the app is laid out and painted, but transparent (SERVER_CONTENT_WAITING_CLASS)
          and out of reach, under the server content. Revealing it is then a compositor change:
          a hidden app would leave the whole page's layout and paint to that moment, seconds on a
          slow phone, during which the visitor waits for content they could already see. */}
      <div
        className="site-startup-content"
        inert={active}
        aria-hidden={active || undefined}
      >
        {children}
      </div>
    </StartupContext.Provider>
  )
}

function AnimatedStartup({ children }: { children: ReactNode }) {
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  )
  const [dismissed, setDismissed] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  )
  const [pending, setPending] = useState(0)
  const [animationLoaded, setAnimationLoaded] = useState(false)
  const [displayed, setDisplayed] = useState(false)
  const [removed, setRemoved] = useState(false)
  const active = !dismissed

  const register = useCallback(() => {
    setPending(count => count + 1)
    return () => setPending(count => count - 1)
  }, [])

  useEffect(() => {
    if (!active) return
    // Always expose the app's loading/error UI if startup takes unusually long.
    const timeout = window.setTimeout(() => setDismissed(true), 6000)
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const onPreferenceChange = () => {
      if (preference?.matches) {
        setReducedMotion(true)
        setDismissed(true)
      }
    }
    preference?.addEventListener('change', onPreferenceChange)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.clearTimeout(timeout)
      preference?.removeEventListener('change', onPreferenceChange)
      document.body.style.overflow = previousOverflow
    }
  }, [active])

  useEffect(() => {
    if (!active || !animationLoaded) return
    // The supplied animation is a two-second loop; allow one cycle after it loads.
    const timeout = window.setTimeout(() => setDisplayed(true), 2000)
    return () => window.clearTimeout(timeout)
  }, [active, animationLoaded])

  useEffect(() => {
    if (active && displayed && pending === 0) setDismissed(true)
  }, [active, displayed, pending])

  useEffect(() => {
    if (!dismissed || reducedMotion) return
    const timeout = window.setTimeout(() => setRemoved(true), 250)
    return () => window.clearTimeout(timeout)
  }, [dismissed, reducedMotion])

  return (
    <StartupContext.Provider value={{ active, register }}>
      <div className="site-startup-content" inert={active} aria-hidden={active || undefined}>
        {children}
      </div>
      {!removed && !reducedMotion ? (
        <Animation
          fading={dismissed}
          onLoad={() => setAnimationLoaded(true)}
          onError={() => setDisplayed(true)}
        />
      ) : null}
    </StartupContext.Provider>
  )
}

function Animation({ fading, onLoad, onError }: {
  fading: boolean
  onLoad: () => void
  onError: () => void
}) {
  return (
    <section
      className={`site-preloader${fading ? ' site-preloader--done' : ''}`}
      role="status"
      aria-label="Loading AssetHive3D"
      aria-live="polite"
      aria-busy={!fading}
      aria-hidden={fading || undefined}
    >
      <div className="site-preloader__stage" aria-hidden="true">
        <img
          src="/images/assethive-preloader.webp"
          title="AssetHive3D animation"
          alt=""
          width={500}
          height={500}
          loading="eager"
          fetchPriority="high"
          onLoad={onLoad}
          onError={onError}
        />
      </div>
      <h2 className="site-preloader__title">AssetHive<span>3D</span></h2>
      <p className="site-preloader__label">Preparing your creative space</p>
      <div className="site-preloader__track" aria-hidden="true" />
    </section>
  )
}

/** Track startup work; keep ordinary loading feedback after the initial animation. */
export function Preloader({ label = 'Loading marketplace...' }: { label?: string }) {
  const startup = useContext(StartupContext)
  const register = startup?.register
  useEffect(() => register?.(), [register])

  if (startup?.active) return null
  return <Spinner fullPage label={label} />
}
