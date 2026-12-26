import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LockKeyhole } from 'lucide-react'
import type { FormEvent } from 'react'
import { ErrorAlert } from '@/components/error-alert'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardIcon, CardTitle } from '@/components/ui/card'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { openSession } from '@/lib/api'
import { useAppI18n } from '@/lib/app-i18n'

/** Shown instead of every screen until the person has typed the code of the terminal. */
export function Unlock() {
  const { unlock } = useAppI18n().messages
  const queryClient = useQueryClient()
  const { mutate, isPending, error } = useMutation({
    mutationFn: openSession,
    onSuccess: () => queryClient.resetQueries(),
  })
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    mutate(String(new FormData(event.currentTarget).get('code')))
  }

  return (
    <div className="flex flex-1 items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardIcon>
          <LockKeyhole aria-hidden="true" />
        </CardIcon>
        <CardHeader>
          <CardTitle asChild>
            <h1>{unlock.title}</h1>
          </CardTitle>
          <CardDescription>{unlock.description}</CardDescription>
        </CardHeader>
        <p className="text-[14px] text-fg-secondary">
          {unlock.how}{' '}
          <code className="rounded-sm bg-inset px-1.5 py-0.5 font-mono text-[13px] whitespace-nowrap text-foreground">
            coreloom hub unlock
          </code>
        </p>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="code">{unlock.code}</FieldLabel>
            <Input
              id="code"
              name="code"
              required
              autoComplete="one-time-code"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="XXXX-XXXX"
              className="font-mono"
            />
          </Field>
          <ErrorAlert error={error} />
          <Button type="submit" disabled={isPending}>
            {unlock.submit}
          </Button>
        </form>
      </Card>
    </div>
  )
}
