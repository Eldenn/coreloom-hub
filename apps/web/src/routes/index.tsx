import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { PackageOpen, Unplug } from 'lucide-react'
import { MessagePage } from '@/components/message-page'
import { Button } from '@/components/ui/button'
import { healthQuery } from '@/lib/api'
import { useAppI18n } from '@/lib/app-i18n'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  const { home, unreachable } = useAppI18n().messages
  const { isError, isFetching, refetch } = useQuery(healthQuery)
  if (!isError) {
    return <MessagePage icon={PackageOpen} title={home.title} description={home.description} />
  }
  return (
    <MessagePage icon={Unplug} title={unreachable.title} description={unreachable.description}>
      <Button type="button" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
        {unreachable.retry}
      </Button>
    </MessagePage>
  )
}
