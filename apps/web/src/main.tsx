import './styles/globals.css'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRouter, RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { routeTree } from './routeTree.gen'

const router = createRouter({ routeTree })
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

// Dark is Coreloom's default; the attribute is what its styles read.
const prefersLight = window.matchMedia('(prefers-color-scheme: light)')
const applyTheme = () => {
  document.documentElement.dataset.theme = prefersLight.matches ? 'light' : 'dark'
}
applyTheme()
prefersLight.addEventListener('change', applyTheme)

const root = document.getElementById('root')
if (!root) throw new Error('index.html has no #root')
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
