import { useEffect } from 'react'

/**
 * Pressing Back on the Stripe page can restore this page from the browser's memory, exactly as it
 * was left: still "redirecting", with its buttons spinning. Reset that state so they work again.
 */
export function useResetOnPageRestore(reset: () => void): void {
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) reset()
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [reset])
}
