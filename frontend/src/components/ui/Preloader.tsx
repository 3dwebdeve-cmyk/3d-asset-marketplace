import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { PageSkeleton } from './Skeleton'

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
/** On <html> from a start with server content until the home hero first leaves the page: that
 * hero takes over from the server's identical copy, so it must not play its arrive animation. */
export const SERVER_CONTENT_START_CLASS = 'server-content-start'

/**
 * Cover the app's startup work (legal versions, session, the page's code). Normally each step
 * shows the page's loading skeleton (Preloader below), the same shapes index.html shows before
 * the code loads. A page whose real content came in the HTML (``serverContent``, see main.tsx)
 * shows that content instead: the app replaces it as soon as nothing is loading.
 */
export function StartupPreloader({ children, serverContent = null }: {
  children: ReactNode
  serverContent?: HTMLElement | null
}) {
  if (serverContent) {
    return <ServerContentStartup serverContent={serverContent}>{children}</ServerContentStartup>
  }
  return children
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

/**
 * A whole page loading: the skeleton of the page at this address. ``withHeader`` draws the site
 * header too, for the steps before the app has drawn its own (session, legal versions). While
 * server content is on screen it only counts as startup work and shows nothing.
 */
export function Preloader({ label = 'Loading marketplace...', withHeader = false }: {
  label?: string
  withHeader?: boolean
}) {
  const startup = useContext(StartupContext)
  const register = startup?.register
  useEffect(() => register?.(), [register])

  if (startup?.active) return null
  // Read here, not from the router: the first steps run before the router exists.
  return <PageSkeleton label={label} pathname={window.location.pathname} withHeader={withHeader} />
}
