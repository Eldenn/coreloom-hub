import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowUp, PackageOpen } from 'lucide-react'
import { AccountPrompt } from '@/components/account-prompt'
import { AppStatus } from '@/components/apps/app-status'
import { Interrupted } from '@/components/apps/interrupted'
import { MessagePage } from '@/components/message-page'
import { Page } from '@/components/page'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { appsQuery, canOpen, type InstalledApp } from '@/lib/api'
import { useAppI18n } from '@/lib/app-i18n'

export const Route = createFileRoute('/')({ component: MyApps })

function MyApps() {
  const { locale, messages } = useAppI18n()
  const { apps: t } = messages
  const { data } = useSuspenseQuery(appsQuery)
  const installed = data.flatMap((app): InstalledApp[] =>
    app.installed ? [{ ...app, installed: app.installed }] : [],
  )
  if (installed.length === 0) {
    return (
      <MessagePage icon={PackageOpen} title={t.emptyTitle} description={t.emptyDescription}>
        <Button asChild>
          <Link to="/catalog">{t.toCatalog}</Link>
        </Button>
      </MessagePage>
    )
  }
  return (
    <Page title={t.title}>
      <AccountPrompt />
      <Interrupted apps={installed} />
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {installed.map((app) => (
          <li key={app.id}>
            <Card className="h-full">
              <CardHeader>
                <CardTitle asChild>
                  <h2>{app.name}</h2>
                </CardTitle>
                <CardDescription>{app.description[locale]}</CardDescription>
                <CardAction>
                  <AppStatus running={app.installed.running} />
                </CardAction>
              </CardHeader>
              <CardFooter className="mt-auto flex-wrap justify-between gap-y-2">
                {app.installed.update && !app.installed.unfinished ? (
                  <Link
                    to="/install/$id"
                    params={{ id: app.id }}
                    aria-label={t.updateName(app.name, app.installed.update)}
                    className="inline-flex items-center gap-1 text-primary-text underline"
                  >
                    <ArrowUp aria-hidden="true" className="size-4" />
                    {t.update(app.installed.update)}
                  </Link>
                ) : (
                  <span>{messages.version(app.installed.version)}</span>
                )}
                <span className="flex gap-2">
                  <Button asChild variant="ghost" size="sm">
                    <Link
                      to="/apps/$id"
                      params={{ id: app.id }}
                      aria-label={`${t.manage} ${app.name}`}
                    >
                      {t.manage}
                    </Link>
                  </Button>
                  {app.installed.running && canOpen(app) && (
                    <Button asChild size="sm">
                      <a href={app.installed.url} aria-label={`${t.open} ${app.name}`}>
                        {t.open}
                      </a>
                    </Button>
                  )}
                </span>
              </CardFooter>
            </Card>
          </li>
        ))}
      </ul>
    </Page>
  )
}
