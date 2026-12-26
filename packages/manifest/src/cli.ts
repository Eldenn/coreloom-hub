#!/usr/bin/env node
// For the CI of an app: checks the two files it publishes with each version.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { parseCompose } from './compose.ts'
import { parseManifest } from './manifest.ts'

async function check(folder: string): Promise<string[]> {
  const read = (file: string) => readFile(path.join(folder, file), 'utf8')
  const manifest = parseManifest(await read('coreloom.yaml'))
  if (!manifest.ok) return manifest.problems.map((problem) => `coreloom.yaml: ${problem}`)
  const compose = parseCompose(await read('compose.yaml'), manifest.value)
  if (!compose.ok) return compose.problems.map((problem) => `compose.yaml: ${problem}`)
  console.log(`${manifest.value.name} ${manifest.value.version} is ready for the Hub.`)
  return []
}

const [folder, ...rest] = process.argv.slice(2)
if (folder === undefined || rest.length > 0) {
  console.error('Usage: coreloom-manifest <folder with coreloom.yaml and compose.yaml>')
  process.exitCode = 2
} else {
  try {
    const problems = await check(folder)
    for (const problem of problems) console.error(problem)
    if (problems.length > 0) process.exitCode = 1
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
