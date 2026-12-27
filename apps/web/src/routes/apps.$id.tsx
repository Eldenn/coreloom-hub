import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { PackageOpen } from 'lucide-react'
import { AppStatus } from '@/components/apps/app-status'
import { Interrupted } from '@/components/apps/interrupted'
import { StopButton } from '@/components/apps/stop-button'
import { UninstallButton } from '@/components/apps/uninstall-button'
import { ErrorAlert } from '@/components/error-alert'
import { MessagePage } from '@/components/message-page'
import { Page } from '@/components/page'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import {
  accountQuery,
  appsQuery,
  canOpen,
  type InstalledApp,
  startApp,
  stopApp,
  uninstallApp,
} from '@/lib/api'
import { useAppI18n } from '@/lib/app-i18n'

export const Route = createFileRoute('/apps/$id')({ component: AppPage })

function AppPage() {
  const { id } = Route.useParams()
  const { app: t, apps } = useAppI18n().messages
  const { data } = useSuspenseQuery(appsQuery)
  const app = data.find((candidate) => candidate.id === id)
  if (app?.installed) return <Details key={id} app={{ ...app, installed: app.installed }} />
  return (
    <MessagePage icon={PackageOpen} title={t.missingTitle} description={t.missingDescription}>
      <Button asChild variant="outline">
        <Link to="/catalog">{apps.toCatalog}</Link>
      </Button>
    </MessagePage>
  )
}

function Details({ app }: { app: InstalledApp }) {
  const { locale, messages } = useAppI18n()
  const { app: t, list } = messages
  const { version, running, update, unfinished, url, requiredBy } = app.installed
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { mutate, isPending, error } = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: accountQuery.queryKey })
      return queryClient.invalidateQueries({ queryKey: appsQuery.queryKey })
    },
  })
  const names = (apps: { name: string }[]) =>
    apps.length > 0 ? list(apps.map(({ name }) => name)) : t.nothing

  const facts = [
    [
      t.address,
      <a key="url" href={url} className="text-primary-text underline">
        {url}
      </a>,
    ],
    [t.version, version],
    [t.needs, names(app.requires)],
    [t.requiredBy, names(requiredBy)],
  ] as const

  return (
    <Page
      title={app.name}
      description={app.description[locale]}
      actions={
        <>
          {isPending && <Spinner className="self-center" />}
          {update && !unfinished && (
            <Button asChild variant="outline">
              <Link to="/install/$id" params={{ id: app.id }} disabled={isPending}>
                {messages.apps.update(update)}
              </Link>
            </Button>
          )}
          {running ? (
            <>
              <StopButton
                app={app}
                disabled={isPending}
                onStop={() => mutate(() => stopApp(app.id))}
              />
              {canOpen(app) && (
                <Button asChild>
                  <a href={url}>{messages.apps.open}</a>
                </Button>
              )}
            </>
          ) : (
            <Button
              type="button"
              disabled={isPending || unfinished}
              onClick={() => mutate(() => startApp(app.id))}
            >
              {t.start}
            </Button>
          )}
        </>
      }
    >
      <ErrorAlert error={error} />
      <Interrupted apps={[app]} />
      <Card>
        <div>
          <AppStatus running={running} />
        </div>
        <dl className="grid gap-x-6 gap-y-2 text-[14px] sm:grid-cols-[auto_1fr]">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="mb-2 wrap-anywhere sm:mb-0">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>
      {requiredBy.length > 0 ? (
        <p className="text-[14px] text-muted-foreground">
          {t.uninstallRequired(names(requiredBy))}
        </p>
      ) : (
        <div>
          <UninstallButton
            app={app}
            disabled={isPending}
            onUninstall={(options) =>
              mutate(async () => {
                await uninstallApp(app.id, options)
                await navigate({ to: '/' })
              })
            }
          />
        </div>
      )}
    </Page>
  )
}
