// The app itself. src/main.tsx loads this once the server's page is on view (or at once when there
// is none); scripts/appPreload.ts lists its files in index.html, so they download from the start.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './App.tsx'
import { Toaster } from './components/ui/Toaster'
import { initFrontendSentry, reactRootErrorHandlers } from './lib/sentry'
import { installGlobalErrorHandlers } from './lib/errorReporting'
import { loadCloudflareAnalytics } from './lib/cloudflareAnalytics'
import { LegalVersionBootstrap } from './components/LegalVersionBootstrap'
import { SERVER_CONTENT_START_CLASS, SERVER_CONTENT_WAITING_CLASS, StartupPreloader } from './components/ui/Preloader'
import { useAuthStore } from './store/authStore'

export function startApp(rootElement: HTMLElement): void {
  initFrontendSentry()
  installGlobalErrorHandlers()
  loadCloudflareAnalytics()

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Catalog and dashboard reads change infrequently; avoid refetch storms on focus/remount.
        staleTime: 60_000,
        gcTime: 5 * 60_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  })

  // Whenever this tab loses its session (sign-out here or in another tab, or the server ending
  // it), drop every cached answer, so nothing from the old account stays in memory or on screen.
  useAuthStore.subscribe((state, previous) => {
    if (previous.accessToken && !state.accessToken) {
      queryClient.clear()
    }
  })

  // A page the Worker rendered in full (worker/seo.ts marks it data-ssr) has its real content in
  // the HTML. Move it out of #root, which React empties, so it stays on screen while the app
  // starts; StartupPreloader removes it once the app is ready to show the same page.
  const serverContent = rootElement.querySelector<HTMLElement>('#page-summary[data-ssr]')
  if (serverContent) {
    rootElement.before(serverContent)
    document.documentElement.classList.add(SERVER_CONTENT_WAITING_CLASS, SERVER_CONTENT_START_CLASS)
  }

  createRoot(rootElement, reactRootErrorHandlers()).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <StartupPreloader serverContent={serverContent}>
          <LegalVersionBootstrap><App /></LegalVersionBootstrap>
          <Toaster />
        </StartupPreloader>
      </QueryClientProvider>
    </StrictMode>,
  )
}
