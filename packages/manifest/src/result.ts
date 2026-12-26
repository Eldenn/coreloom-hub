import { parseDocument } from 'yaml'
import type { z } from 'zod'

/** Every problem at once: fixing them one run at a time is slow. */
export type Result<Value> = { ok: true; value: Value } | { ok: false; problems: string[] }

function readYaml(text: string): Result<unknown> {
  // Merge keys stay off: `<<` is then an unknown key like any other, and is refused.
  const document = parseDocument(text, { stringKeys: true })
  if (document.errors.length > 0) {
    return { ok: false, problems: document.errors.map((error) => error.message) }
  }
  try {
    return { ok: true, value: document.toJS({ maxAliasCount: 0 }) }
  } catch {
    return { ok: false, problems: ['aliases (*name) are not allowed'] }
  }
}

function describe(issue: z.core.$ZodIssue): string[] {
  const { path } = issue
  if (issue.code === 'unrecognized_keys') {
    return issue.keys.map((key) => `${[...path, key].join('.')}: not allowed`)
  }
  return [`${path.join('.') || 'file'}: ${issue.message}`]
}

export function parseYaml<Output>(text: string, schema: z.ZodType<Output>): Result<Output> {
  const yaml = readYaml(text)
  if (!yaml.ok) return yaml
  const parsed = schema.safeParse(yaml.value)
  if (parsed.success) return { ok: true, value: parsed.data }
  return { ok: false, problems: parsed.error.issues.flatMap(describe) }
}
