import { useState } from 'react'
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
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import type { InstalledApp } from '@/lib/api'
import { useAppI18n } from '@/lib/app-i18n'

/** Keeps the data unless told otherwise, and never erases it on a single click. */
export function UninstallButton({
  app,
  disabled,
  onUninstall,
}: {
  app: InstalledApp
  disabled: boolean
  onUninstall: (options: { data: boolean; unused: boolean }) => void
}) {
  const { app: t, list } = useAppI18n().messages
  const [data, setData] = useState(false)
  const [unused, setUnused] = useState(false)
  const [typed, setTyped] = useState('')
  const alone = app.installed.unusedWithout.map(({ name }) => name)
  const reset = () => {
    setData(false)
    setUnused(false)
    setTyped('')
  }

  return (
    <AlertDialog onOpenChange={reset}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="destructive" disabled={disabled}>
          {t.uninstall}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t.uninstallTitle(app.name)}</AlertDialogTitle>
          <AlertDialogDescription>{t.uninstallDescription}</AlertDialogDescription>
        </AlertDialogHeader>
        {alone.length > 0 && (
          <Field orientation="horizontal">
            <Checkbox
              id="unused"
              checked={unused}
              onCheckedChange={(checked) => setUnused(checked === true)}
            />
            <FieldLabel htmlFor="unused">{t.unused(list(alone))}</FieldLabel>
          </Field>
        )}
        <Field orientation="horizontal">
          <Checkbox
            id="data"
            checked={data}
            onCheckedChange={(checked) => setData(checked === true)}
          />
          <FieldLabel htmlFor="data">
            {t.data(list(unused ? [app.name, ...alone] : [app.name]))}
          </FieldLabel>
        </Field>
        {data && (
          <Field>
            <FieldLabel htmlFor="confirm">{t.confirmName(app.name)}</FieldLabel>
            <Input
              id="confirm"
              autoComplete="off"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          </Field>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={data && typed.trim() !== app.name}
            onClick={() => onUninstall({ data, unused })}
          >
            {t.uninstall}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
