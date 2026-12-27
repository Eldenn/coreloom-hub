import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

const REASONS = [
  'signed-out',
  'wrong-code',
  'other-site',
  'unknown-app',
  'no-accounts',
  'busy',
  'not-ready',
  'required',
  'unfinished',
  'missing-setting',
  'weak-password',
  'engine-failed',
  'engine-unreachable',
  /** No answer, or one that means nothing here. */
  'unreachable',
] as const
export type Reason = (typeof REASONS)[number]

const refusalOutput = z.object({ reason: z.enum(REASONS), message: z.string() })

export class ApiError extends Error {
  readonly reason: Reason

  constructor(reason: Reason, message: string) {
    super(message)
    this.reason = reason
  }
}

/** Asks the API, and turns every way to fail into an ApiError. */
async function call(method: string, path: string, body?: object): Promise<unknown> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: { accept: 'application/json', ...(body && { 'content-type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
  }).catch((error: unknown) => {
    throw new ApiError('unreachable', String(error))
  })
  if (response.status === 204) return undefined
  const answer: unknown = await response.json().catch(() => undefined)
  if (response.ok) return answer
  const refusal = refusalOutput.safeParse(answer)
  if (refusal.success) throw new ApiError(refusal.data.reason, refusal.data.message)
  throw new ApiError('unreachable', `${method} ${path} answered ${response.status}`)
}

const text = z.object({ en: z.string(), fr: z.string() })
const named = z.object({ id: z.string(), name: z.string() })
const resources = z.object({ memory: z.number(), disk: z.number() })

const sessionOutput = z.object({ account: z.boolean() })
const accountOutput = z.object({ available: z.boolean(), email: z.string().nullable() })
const closedOutput = z.object({ redirectTo: z.string().nullable() })
const healthOutput = z.object({ version: z.string() })
const appOutput = named.extend({
  description: text,
  version: z.string(),
  resources,
  requires: z.array(named),
  installed: z
    .object({
      version: z.string(),
      running: z.boolean(),
      update: z.string().nullable(),
      unfinished: z.boolean(),
      url: z.string(),
      requiredBy: z.array(named),
      unusedWithout: z.array(named),
    })
    .nullable(),
})
const planOutput = z.discriminatedUnion('status', [
  z.object({ status: z.literal('installed') }),
  z.object({
    status: z.literal('conflict'),
    app: named,
    requirements: z.array(named.extend({ range: z.string() })),
  }),
  z.object({
    status: z.literal('ready'),
    apps: z.array(
      named.extend({
        version: z.string(),
        from: z.string().nullable(),
        resources,
        settings: z.array(
          z.object({
            key: z.string(),
            type: z.enum(['text', 'secret']),
            label: text,
            required: z.boolean(),
          }),
        ),
        features: z.array(z.object({ id: z.string(), name: text, memory: z.number() })),
      }),
    ),
  }),
])
const installationOutput = z.object({
  installation: z
    .object({
      app: named.extend({ url: z.string() }),
      action: z.enum(['install', 'update']),
      status: z.enum(['running', 'done', 'failed']),
      error: z.string().nullable(),
      apps: z.array(
        named.extend({
          version: z.string(),
          from: z.string().nullable(),
          status: z.enum(['waiting', 'running', 'done', 'failed', 'removed', 'restored']),
          stage: z.enum(['download', 'backup', 'create', 'start', 'check', 'restore']).nullable(),
        }),
      ),
      log: z.array(z.object({ id: z.number(), app: z.string(), line: z.string() })),
    })
    .nullable(),
})

/** Coreloom Auth has nothing to show until its account center exists: it only signs people in. */
export const canOpen = ({ id }: { id: string }) => id !== 'coreloom-auth'

export type App = z.infer<typeof appOutput>
export type InstalledApp = App & { installed: NonNullable<App['installed']> }
export type ReadyPlan = Extract<z.infer<typeof planOutput>, { status: 'ready' }>
export type Installation = NonNullable<z.infer<typeof installationOutput>['installation']>
export type Choices = Record<string, { settings: Record<string, string>; features: string[] }>

export const healthQuery = queryOptions({
  queryKey: ['health'],
  queryFn: async () => healthOutput.parse(await call('GET', '/health')),
})

/** For someone who is not in yet: whether an account opens the Hub. */
export const sessionQuery = queryOptions({
  queryKey: ['session'],
  queryFn: async () => sessionOutput.parse(await call('GET', '/session')),
})

export const accountQuery = queryOptions({
  queryKey: ['account'],
  queryFn: async () => accountOutput.parse(await call('GET', '/account')),
})

export const appsQuery = queryOptions({
  queryKey: ['apps'],
  queryFn: async () => z.array(appOutput).parse(await call('GET', '/apps')),
})

export const planQuery = (id: string) =>
  queryOptions({
    queryKey: ['plan', id],
    queryFn: async () => planOutput.parse(await call('GET', `/apps/${id}/plan`)),
  })

export const installationQuery = queryOptions({
  queryKey: ['installation'],
  queryFn: async () => installationOutput.parse(await call('GET', '/installation')).installation,
  refetchInterval: ({ state }) => (state.data?.status === 'running' ? 1000 : false),
})

export const openSession = (code: string) => call('POST', '/session', { code })
export const closeSession = async () => closedOutput.parse(await call('DELETE', '/session'))
export const saveAccount = (person: { email: string; password: string; name: string }) =>
  call('PUT', '/account', person)
export const installApp = async (id: string, apps: Choices) =>
  installationOutput.parse(await call('POST', `/apps/${id}/installation`, { apps })).installation
/** Puts back the apps whose update was interrupted. */
export const recover = () => call('POST', '/recovery')
export const startApp = (id: string) => call('POST', `/apps/${id}/start`)
export const stopApp = (id: string) => call('POST', `/apps/${id}/stop`)
export const uninstallApp = (id: string, options: { data: boolean; unused: boolean }) =>
  call('DELETE', `/apps/${id}`, options)
