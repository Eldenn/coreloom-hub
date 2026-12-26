import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { type FormEvent, useState } from 'react'
import { ErrorAlert } from '@/components/error-alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/input-group'
import { type App, type Choices, installApp, installationQuery, type ReadyPlan } from '@/lib/api'
import { useAppI18n } from '@/lib/app-i18n'
import { formatSize } from '@/lib/size'

/** What an installation will do, and the little it needs to know. */
export function PlanForm({ app, plan }: { app: App; plan: ReadyPlan }) {
  const { locale, messages } = useAppI18n()
  const { plan: t, catalog } = messages
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [features, setFeatures] = useState<Record<string, boolean>>({})
  const { mutate, isPending, error } = useMutation({
    mutationFn: (choices: Choices) => installApp(app.id, choices),
    onSuccess: async (installation) => {
      queryClient.setQueryData(installationQuery.queryKey, installation)
      await navigate({ to: '/installation' })
    },
  })

  const fieldOf = (id: string, key: string) => `${id}.${key}`
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    mutate(
      Object.fromEntries(
        plan.apps.map(({ id, settings, features: all }) => [
          id,
          {
            settings: Object.fromEntries(
              settings.map(({ key }) => [key, String(form.get(fieldOf(id, key)) ?? '')]),
            ),
            features: all.flatMap((it) => (features[fieldOf(id, it.id)] ? [it.id] : [])),
          },
        ]),
      ),
    )
  }

  const size = (bytes: number) => formatSize(bytes, locale)
  const chosen = plan.apps.flatMap(({ id, features: all }) =>
    all.filter((feature) => features[fieldOf(id, feature.id)]),
  )
  const memory = [...plan.apps.map(({ resources }) => resources), ...chosen].reduce(
    (total, it) => total + it.memory,
    0,
  )
  const disk = plan.apps.reduce((total, { resources }) => total + resources.disk, 0)

  return (
    <form onSubmit={submit} className="flex max-w-2xl flex-col gap-6">
      <section aria-labelledby="plan" className="flex flex-col gap-3">
        <h2 id="plan" className="font-display text-[17px] font-semibold">
          {t.what}
        </h2>
        <ol className="flex flex-col gap-2">
          {plan.apps.map(({ id, name, version, resources }) => (
            <li key={id}>
              <Card className="gap-1 py-3">
                <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium">{name}</span>
                  <span className="font-mono text-[12px] text-muted-foreground">{version}</span>
                </p>
                <p className="text-[13px] text-muted-foreground">
                  {id !== app.id && `${t.needed(app.name)} · `}
                  {catalog.size(size(resources.memory), size(resources.disk))}
                </p>
              </Card>
            </li>
          ))}
        </ol>
        <p className="text-[14px] text-fg-secondary">{t.total(size(memory), size(disk))}</p>
      </section>

      {plan.apps.map(({ id, name, settings, features: all }) => (
        <div key={id} className="contents">
          {settings.length > 0 && (
            <FieldSet>
              <FieldLegend>
                {t.settings} · {name}
              </FieldLegend>
              <FieldGroup className="gap-4">
                {settings.map(({ key, type, label, required }) => {
                  const field = fieldOf(id, key)
                  const Control = type === 'secret' ? PasswordInput : Input
                  return (
                    <Field key={key}>
                      <FieldLabel htmlFor={field}>
                        {label[locale]}
                        {!required && (
                          <span className="font-normal text-muted-foreground">({t.optional})</span>
                        )}
                      </FieldLabel>
                      <Control
                        id={field}
                        name={field}
                        required={required}
                        autoComplete={type === 'secret' ? 'new-password' : 'off'}
                      />
                    </Field>
                  )
                })}
              </FieldGroup>
            </FieldSet>
          )}
          {all.length > 0 && (
            <FieldSet>
              <FieldLegend>
                {t.features} · {name}
              </FieldLegend>
              {all.map((feature) => {
                const field = fieldOf(id, feature.id)
                return (
                  <Field key={feature.id} orientation="horizontal">
                    <Checkbox
                      id={field}
                      checked={features[field] ?? false}
                      onCheckedChange={(checked) =>
                        setFeatures((current) => ({ ...current, [field]: checked === true }))
                      }
                    />
                    <FieldLabel htmlFor={field}>
                      {t.feature(feature.name[locale], size(feature.memory))}
                    </FieldLabel>
                  </Field>
                )
              })}
            </FieldSet>
          )}
        </div>
      ))}

      <ErrorAlert error={error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={isPending}>
          {t.submit}
        </Button>
        <Button asChild variant="ghost">
          <Link to="/catalog">{t.cancel}</Link>
        </Button>
      </div>
    </form>
  )
}
