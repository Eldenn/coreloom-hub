import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { UserRoundX } from 'lucide-react'
import type { FormEvent } from 'react'
import { ErrorAlert } from '@/components/error-alert'
import { MessagePage } from '@/components/message-page'
import { Page } from '@/components/page'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/input-group'
import { accountQuery, saveAccount } from '@/lib/api'
import { useAppI18n } from '@/lib/app-i18n'

export const Route = createFileRoute('/account')({ component: AccountPage })

function AccountPage() {
  const { account: t, apps } = useAppI18n().messages
  const { data } = useSuspenseQuery(accountQuery)
  if (data.available) return <AccountForm email={data.email} />
  return (
    <MessagePage
      icon={UserRoundX}
      title={t.unavailableTitle}
      description={t.unavailableDescription}
    >
      <Button asChild variant="outline">
        <Link to="/catalog">{apps.toCatalog}</Link>
      </Button>
    </MessagePage>
  )
}

/** Creates the account of the administrator, then changes it. */
function AccountForm({ email }: { email: string | null }) {
  const { account: t } = useAppI18n().messages
  const queryClient = useQueryClient()
  const { mutate, isPending, isSuccess, error } = useMutation({
    mutationFn: saveAccount,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accountQuery.queryKey }),
  })
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const read = (name: string) => String(data.get(name) ?? '')
    mutate(
      { email: read('email'), password: read('password'), name: read('name') },
      { onSuccess: () => form.reset() },
    )
  }

  return (
    <Page
      title={email === null ? t.createTitle : t.title}
      description={email === null ? t.createDescription : t.changeDescription(email)}
    >
      {isSuccess && (
        <Alert variant="success">
          <AlertDescription>{t.saved}</AlertDescription>
        </Alert>
      )}
      <form onSubmit={submit} className="flex max-w-md flex-col gap-6">
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor="email">{t.email}</FieldLabel>
            <Input
              // The address that was just saved becomes the one to start from.
              key={email}
              id="email"
              name="email"
              type="email"
              required
              autoComplete="username"
              defaultValue={email ?? ''}
            />
          </Field>
          {email === null && (
            <Field>
              <FieldLabel htmlFor="name">
                {t.name}
                <span className="font-normal text-muted-foreground">({t.optional})</span>
              </FieldLabel>
              <Input id="name" name="name" autoComplete="name" />
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="password">{t.password}</FieldLabel>
            <PasswordInput
              id="password"
              name="password"
              required
              autoComplete="new-password"
              aria-describedby="password-hint"
            />
            <FieldDescription id="password-hint">{t.hint}</FieldDescription>
          </Field>
        </FieldGroup>
        <ErrorAlert error={error} />
        <div>
          <Button type="submit" disabled={isPending}>
            {email === null ? t.create : t.save}
          </Button>
        </div>
      </form>
    </Page>
  )
}
