import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

const healthOutput = z.object({ version: z.string() })

export const healthQuery = queryOptions({
  queryKey: ['health'],
  queryFn: async () => {
    const response = await fetch('/api/health')
    if (!response.ok) throw new Error(`GET /api/health answered ${response.status}`)
    return healthOutput.parse(await response.json())
  },
})
