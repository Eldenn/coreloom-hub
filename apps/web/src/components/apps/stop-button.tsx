import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import type { InstalledApp } from '@/lib/api'
import { useAppI18n } from '@/lib/app-i18n'

/** Asks first only when other apps would suffer. */
export function StopButton({
  app,
  disabled,
  onStop,
}: {
  app: InstalledApp
  disabled: boolean
  onStop: () => void
}) {
  const { app: t, list } = useAppI18n().messages
  const dependents = app.installed.requiredBy.map(({ name }) => name)
  if (dependents.length === 0) {
    return (
      <Button type="button" variant="outline" disabled={disabled} onClick={onStop}>
        {t.stop}
      </Button>
    )
  }
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="outline" disabled={disabled}>
          {t.stop}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t.stopTitle(app.name)}</AlertDialogTitle>
          <AlertDialogDescription>{t.stopDescription(list(dependents))}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
          <AlertDialogAction onClick={onStop}>{t.stop}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
