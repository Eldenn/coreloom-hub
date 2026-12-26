import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createRootRoute, Link, Outlet } from '@tanstack/react-router'
import { LogOut, SearchX, Unplug } from 'lucide-react'
import { Suspense, useEffect } from 'react'
import { Brand } from '@/components/brand'
import { Loading } from '@/components/loading'
import { MessagePage } from '@/components/message-page'
import { Button } from '@/components/ui/button'
import { StatusDot } from '@/components/ui/status-indicator'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Unlock } from '@/components/unlock'
import {
  ApiError,
  accountQuery,
  appsQuery,
  closeSession,
  healthQuery,
  installationQuery,
} from '@/lib/api'
import { AppI18nProvider, useAppI18n } from '@/lib/app-i18n'

function LanguageButton() {
  const { locale, messages, switchLocale } = useAppI18n()
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      lang={locale === 'en' ? 'fr' : 'en'}
      onClick={switchLocale}
    >
      {messages.language}
    </Button>
  )
}

function LockButton() {
  const { nav } = useAppI18n().messages
  const queryClient = useQueryClient()
  const { mutate } = useMutation({
    mutationFn: closeSession,
    onSuccess: ({ redirectTo }) => {
      // Only a real visit there closes the session of Coreloom Auth, and so of every app.
      if (redirectTo === null) return queryClient.resetQueries()
      window.location.assign(redirectTo)
    },
  })
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={nav.lock}
      title={nav.lock}
      onClick={() => mutate()}
    >
      <LogOut aria-hidden="true" />
    </Button>
  )
}

const NAV_LINK =
  'flex items-center gap-2 border-b-2 border-transparent py-2.5 text-[14px] text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground'

function Navigation() {
  const { nav } = useAppI18n().messages
  const queryClient = useQueryClient()
  const { data: installation } = useQuery(installationQuery)
  const status = installation?.status

  useEffect(() => {
    if (status === 'done' || status === 'failed') {
      void queryClient.invalidateQueries({ queryKey: appsQuery.queryKey })
      void queryClient.invalidateQueries({ queryKey: accountQuery.queryKey })
    }
  }, [status, queryClient])

  return (
    <nav aria-label={nav.label} className="flex gap-5 border-b border-border px-4 md:px-6">
      <Link to="/" activeOptions={{ exact: true }} className={NAV_LINK}>
        {nav.apps}
      </Link>
      <Link to="/catalog" className={NAV_LINK}>
        {nav.catalog}
      </Link>
      <Link to="/account" className={NAV_LINK}>
        {nav.account}
      </Link>
      {status === 'running' && (
        <Link to="/installation" className={NAV_LINK}>
          <StatusDot tone="info" pulse />
          {nav.installing}
        </Link>
      )}
    </nav>
  )
}

function Version() {
  const { messages } = useAppI18n()
  const { data } = useQuery(healthQuery)
  return data && <p>{messages.version(data.version)}</p>
}

/** The screens, once the Hub knows who is asking. The list of apps is what tells. */
function Screens() {
  const { messages } = useAppI18n()
  const { unreachable, errors } = messages
  const { data, error, isFetching, refetch } = useQuery(appsQuery)
  const reason = error instanceof ApiError ? error.reason : 'unreachable'
  if (error && reason === 'signed-out') return <Unlock />
  if (error && !data) {
    return (
      <MessagePage
        icon={Unplug}
        title={unreachable.title}
        description={reason === 'unreachable' ? unreachable.description : errors[reason]}
      >
        <Button
          type="button"
          variant="outline"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          {unreachable.retry}
        </Button>
      </MessagePage>
    )
  }
  if (!data) return <Loading />
  return (
    <>
      <Navigation />
      <Suspense fallback={<Loading />}>
        <Outlet />
      </Suspense>
    </>
  )
}

function Header() {
  const { data } = useQuery({ ...appsQuery, enabled: false })
  return (
    <header className="flex items-center justify-between border-b border-border px-4 py-3 md:px-6">
      <Link to="/" className="flex items-center gap-2">
        <Brand />
        <span className="font-display text-[15px] text-muted-foreground">Hub</span>
      </Link>
      <div className="flex items-center gap-1">
        <LanguageButton />
        {data && <LockButton />}
      </div>
    </header>
  )
}

function Root() {
  return (
    <AppI18nProvider>
      <TooltipProvider>
        <div className="flex min-h-svh flex-col bg-background text-foreground">
          <Header />
          <main className="flex flex-1 flex-col">
            <Screens />
          </main>
          <footer className="min-h-10 px-4 py-3 text-center text-[13px] text-muted-foreground md:px-6">
            <Version />
          </footer>
        </div>
      </TooltipProvider>
    </AppI18nProvider>
  )
}

function NotFound() {
  const { notFound } = useAppI18n().messages
  return (
    <MessagePage icon={SearchX} title={notFound.title} description={notFound.description}>
      <Button asChild variant="outline">
        <Link to="/">{notFound.back}</Link>
      </Button>
    </MessagePage>
  )
}

export const Route = createRootRoute({ component: Root, notFoundComponent: NotFound })
