import { useMutation, useQueryClient } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { ErrorAlert } from '@/components/error-alert'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { appsQuery, type InstalledApp, recover } from '@/lib/api'
import { useAppI18n } from '@/lib/app-i18n'

/** An update that could be neither finished nor undone. The Hub tries by itself when it starts. */
export function Interrupted({ apps }: { apps: InstalledApp[] }) {
  const { interrupted: t, list } = useAppI18n().messages
  const queryClient = useQueryClient()
  const { mutate, isPending, error } = useMutation({
    mutationFn: recover,
    onSettled: () => queryClient.invalidateQueries({ queryKey: appsQuery.queryKey }),
  })
  const names = apps.flatMap(({ name, installed }) => (installed.unfinished ? [name] : []))
  if (names.length === 0) return null
  return (
    <>
      <Alert variant="warning">
        <TriangleAlert aria-hidden="true" />
        <AlertTitle>{t.title(list(names))}</AlertTitle>
        <AlertDescription>
          <p>{t.description}</p>
          <Button type="button" size="sm" disabled={isPending} onClick={() => mutate()}>
            {isPending && <Spinner />}
            {t.submit}
          </Button>
        </AlertDescription>
      </Alert>
      <ErrorAlert error={error} />
    </>
  )
}
