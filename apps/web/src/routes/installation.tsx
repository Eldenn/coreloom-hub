import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { PackageOpen, TriangleAlert } from 'lucide-react'
import { AccountPrompt } from '@/components/account-prompt'
import { MessagePage } from '@/components/message-page'
import { Page } from '@/components/page'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { LogViewer } from '@/components/ui/log-viewer'
import { StatusIndicator, type StatusTone } from '@/components/ui/status-indicator'
import { canOpen, type Installation, installationQuery } from '@/lib/api'
import { useAppI18n } from '@/lib/app-i18n'

export const Route = createFileRoute('/installation')({ component: InstallationPage })

type AppProgress = Installation['apps'][number]

const TONES: Record<AppProgress['status'], StatusTone> = {
  waiting: 'neutral',
  running: 'info',
  done: 'success',
  failed: 'danger',
  removed: 'neutral',
  restored: 'neutral',
}

function InstallationPage() {
  const { installation: t, apps } = useAppI18n().messages
  const { data } = useSuspenseQuery(installationQuery)
  if (!data) {
    return (
      <MessagePage icon={PackageOpen} title={t.noneTitle} description={t.noneDescription}>
        <Button asChild variant="outline">
          <Link to="/catalog">{apps.toCatalog}</Link>
        </Button>
      </MessagePage>
    )
  }

  const { app, action, status, error, log } = data
  // The rare case where the way back failed too: the Hub offers to try again.
  const stuck = data.apps.some((it) => it.from !== null && it.status === 'failed')
  const labelOf = (progress: AppProgress) =>
    progress.status === 'running' && progress.stage
      ? t.stages[progress.stage]
      : progress.from !== null && progress.status === 'done'
        ? t.updated
        : t.status[progress.status]
  return (
    <Page
      title={t[action][status](app.name)}
      description={status === 'running' ? t.leave : undefined}
      actions={
        status === 'done'
          ? canOpen(app) && (
              <Button asChild>
                <a href={app.url}>{t.open(app.name)}</a>
              </Button>
            )
          : status === 'failed' && (
              <Button asChild variant="outline">
                {stuck ? (
                  <Link to="/">{t.toApps}</Link>
                ) : (
                  <Link to="/install/$id" params={{ id: app.id }}>
                    {t.retry}
                  </Link>
                )}
              </Button>
            )
      }
    >
      {status === 'done' && <AccountPrompt />}
      {status === 'failed' && (
        <Alert variant="destructive">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{t.details}</AlertTitle>
          <AlertDescription>
            <p className="font-mono text-[12px] wrap-anywhere whitespace-pre-wrap">{error}</p>
            <p>{stuck ? t.stuck : t.undone}</p>
          </AlertDescription>
        </Alert>
      )}
      <ol aria-label={t.steps} aria-live="polite" className="flex flex-col gap-2">
        {data.apps.map((progress) => (
          <li key={progress.id}>
            <Card className="flex-row flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
              <span className="font-medium">{progress.name}</span>
              <StatusIndicator tone={TONES[progress.status]} pulse={progress.status === 'running'}>
                {labelOf(progress)}
              </StatusIndicator>
            </Card>
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-3">
        <h2 className="font-display text-[17px] font-semibold">{t.log}</h2>
        <LogViewer
          aria-label={t.log}
          defaultWrap
          lineNumbers={false}
          entries={log.map(({ id, app: source, line }) => ({ id, source, message: line }))}
        />
      </div>
    </Page>
  )
}
