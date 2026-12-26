import { StatusIndicator } from '@/components/ui/status-indicator'
import { useAppI18n } from '@/lib/app-i18n'

export function AppStatus({ running }: { running: boolean }) {
  const { apps } = useAppI18n().messages
  return (
    <StatusIndicator variant="pill" tone={running ? 'success' : 'neutral'}>
      {running ? apps.running : apps.stopped}
    </StatusIndicator>
  )
}
