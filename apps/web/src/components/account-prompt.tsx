import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { UserRoundPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardIcon,
  CardTitle,
} from '@/components/ui/card'
import { accountQuery } from '@/lib/api'
import { useAppI18n } from '@/lib/app-i18n'

/** Until the administrator has an account, once they can have one. */
export function AccountPrompt() {
  const { account: t } = useAppI18n().messages
  const { data } = useQuery(accountQuery)
  if (!data?.available || data.email !== null) return null
  return (
    <Card accent>
      <CardIcon>
        <UserRoundPlus aria-hidden="true" />
      </CardIcon>
      <CardHeader>
        <CardTitle asChild>
          <h2>{t.promptTitle}</h2>
        </CardTitle>
        <CardDescription>{t.promptDescription}</CardDescription>
        <CardAction>
          <Button asChild size="sm">
            <Link to="/account">{t.create}</Link>
          </Button>
        </CardAction>
      </CardHeader>
    </Card>
  )
}
