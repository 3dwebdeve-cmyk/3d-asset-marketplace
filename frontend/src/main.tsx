import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './styles/fonts.css'
import './index.css'
import './styles/toast.css'
import App from './App.tsx'
import { Toaster } from './components/ui/Toaster'
import { initFrontendSentry, reactRootErrorHandlers } from './lib/sentry'
import { installGlobalErrorHandlers } from './lib/errorReporting'
import { loadCloudflareAnalytics } from './lib/cloudflareAnalytics'
import { LegalVersionBootstrap } from './components/LegalVersionBootstrap'
import { StartupPreloader } from './components/ui/Preloader'
import { useAuthStore } from './store/authStore'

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

createRoot(document.getElementById('root')!, reactRootErrorHandlers()).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <StartupPreloader>
        <LegalVersionBootstrap><App /></LegalVersionBootstrap>
        <Toaster />
      </StartupPreloader>
    </QueryClientProvider>
  </StrictMode>,
)
