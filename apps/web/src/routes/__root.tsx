import { useQuery } from '@tanstack/react-query'
import { createRootRoute, Link, Outlet } from '@tanstack/react-router'
import { SearchX } from 'lucide-react'
import { Brand } from '@/components/brand'
import { MessagePage } from '@/components/message-page'
import { Button } from '@/components/ui/button'
import { healthQuery } from '@/lib/api'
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

function Version() {
  const { messages } = useAppI18n()
  const { data } = useQuery(healthQuery)
  return data && <p>{messages.version(data.version)}</p>
}

function Root() {
  return (
    <AppI18nProvider>
      <div className="flex min-h-svh flex-col bg-background text-foreground">
        <header className="flex items-center justify-between border-b border-border px-4 py-3 md:px-6">
          <Link to="/" className="flex items-center gap-2">
            <Brand />
            <span className="font-display text-[15px] text-muted-foreground">Hub</span>
          </Link>
          <LanguageButton />
        </header>
        <main className="flex flex-1 flex-col">
          <Outlet />
        </main>
        <footer className="min-h-10 px-4 py-3 text-center text-[13px] text-muted-foreground md:px-6">
          <Version />
        </footer>
      </div>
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
