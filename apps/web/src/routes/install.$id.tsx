import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { CircleCheck, SearchX } from 'lucide-react'
import { PlanForm } from '@/components/apps/plan-form'
import { ErrorAlert } from '@/components/error-alert'
import { Loading } from '@/components/loading'
import { MessagePage } from '@/components/message-page'
import { Page } from '@/components/page'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { type App, appsQuery, planQuery } from '@/lib/api'
import { useAppI18n } from '@/lib/app-i18n'

export const Route = createFileRoute('/install/$id')({ component: InstallPage })

function InstallPage() {
  const { id } = Route.useParams()
  const { messages } = useAppI18n()
  const { data: apps } = useSuspenseQuery(appsQuery)
  const app = apps.find((candidate) => candidate.id === id)
  if (app) return <Install key={id} app={app} />
  return (
    <MessagePage
      icon={SearchX}
      title={messages.notFound.title}
      description={messages.errors['unknown-app']}
    >
      <Button asChild variant="outline">
        <Link to="/catalog">{messages.apps.toCatalog}</Link>
      </Button>
    </MessagePage>
  )
}

function Install({ app }: { app: App }) {
  const { messages } = useAppI18n()
  const { plan: t } = messages
  // Always what is true now: another tab may have installed something.
  const { data: plan, error } = useQuery({ ...planQuery(app.id), gcTime: 0 })
  if (error) {
    return (
      <Page title={t.title(app.name)}>
        <ErrorAlert error={error} />
      </Page>
    )
  }
  if (!plan) return <Loading />
  if (plan.status === 'installed') {
    return (
      <MessagePage
        icon={CircleCheck}
        title={t.installedTitle(app.name)}
        description={app.installed?.url ?? ''}
      >
        <Button asChild variant="outline">
          <Link to="/apps/$id" params={{ id: app.id }}>
            {messages.apps.manage}
          </Link>
        </Button>
      </MessagePage>
    )
  }
  return (
    <Page title={t.title(app.name)}>
      {plan.status === 'ready' ? (
        <PlanForm app={app} plan={plan} />
      ) : (
        <Alert variant="warning">
          <AlertTitle>{t.blockedTitle(app.name)}</AlertTitle>
          <AlertDescription>
            {plan.status === 'needs-update' ? (
              <p>{t.needsUpdate(messages.list(plan.apps.map(({ name }) => name)))}</p>
            ) : plan.requirements.length === 0 ? (
              <p>{t.noVersion(plan.app.name)}</p>
            ) : (
              <>
                <p>{t.conflict(plan.app.name)}</p>
                <ul className="list-disc pl-5">
                  {plan.requirements.map(({ id, name, range }) => (
                    <li key={id}>{t.conflictItem(name, range)}</li>
                  ))}
                </ul>
              </>
            )}
          </AlertDescription>
        </Alert>
      )}
    </Page>
  )
}
