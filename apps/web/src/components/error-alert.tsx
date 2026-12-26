import { TriangleAlert } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { ApiError } from '@/lib/api'
import { useAppI18n } from '@/lib/app-i18n'

/** Why an action failed, in words. What Docker said is kept as it is. */
export function ErrorAlert({ error }: { error: Error | null }) {
  const { messages } = useAppI18n()
  if (!error) return null
  const reason = error instanceof ApiError ? error.reason : 'unreachable'
  return (
    <Alert variant="destructive">
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>{messages.errorTitle}</AlertTitle>
      <AlertDescription>
        <p>{messages.errors[reason]}</p>
        {reason === 'engine-failed' && (
          <p className="font-mono text-[12px] wrap-anywhere whitespace-pre-wrap">{error.message}</p>
        )}
      </AlertDescription>
    </Alert>
  )
}
