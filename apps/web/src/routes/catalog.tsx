import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Library } from 'lucide-react'
import { MessagePage } from '@/components/message-page'
import { Page } from '@/components/page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { appsQuery } from '@/lib/api'
import { useAppI18n } from '@/lib/app-i18n'
import { formatSize } from '@/lib/size'

export const Route = createFileRoute('/catalog')({ component: Catalog })

function Catalog() {
  const { locale, messages } = useAppI18n()
  const { catalog: t } = messages
  const { data: apps } = useSuspenseQuery(appsQuery)
  if (apps.length === 0) {
    return <MessagePage icon={Library} title={t.emptyTitle} description={t.emptyDescription} />
  }
  return (
    <Page title={t.title} description={t.description}>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {apps.map(({ id, name, description, version, resources, requires, installed }) => (
          <li key={id}>
            <Card className="h-full">
              <CardHeader>
                <CardTitle asChild>
                  <h2>{name}</h2>
                </CardTitle>
                <CardDescription>{description[locale]}</CardDescription>
              </CardHeader>
              <CardContent className="text-[13px]">
                <p>
                  {t.size(formatSize(resources.memory, locale), formatSize(resources.disk, locale))}
                </p>
                {requires.length > 0 && (
                  <p>{t.needs(messages.list(requires.map((it) => it.name)))}</p>
                )}
              </CardContent>
              <CardFooter className="mt-auto min-h-9 justify-between">
                <span>{messages.version(version)}</span>
                {installed ? (
                  <Badge variant="success">{t.installed}</Badge>
                ) : (
                  <Button asChild size="sm">
                    <Link to="/install/$id" params={{ id }} aria-label={t.installName(name)}>
                      {t.install}
                    </Link>
                  </Button>
                )}
              </CardFooter>
            </Card>
          </li>
        ))}
      </ul>
    </Page>
  )
}
