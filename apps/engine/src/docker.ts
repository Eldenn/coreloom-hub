import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

type Options = {
  input?: string
  /** Called with each line Docker writes about its progress. */
  onLine?: (line: string) => void
}

/** Runs one Docker command and returns what it answers. Throws with its last lines if it fails. */
export type Docker = (args: readonly string[], options?: Options) => Promise<string>

const LINES_IN_ERROR = 15

// No shell: each argument reaches Docker as it is, whatever it holds.
export const runDocker: Docker = (args, { input = '', onLine } = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn('docker', args, { stdio: ['pipe', 'pipe', 'pipe'] })
    const answer: Buffer[] = []
    const progress: string[] = []
    child.stdout.on('data', (chunk: Buffer) => answer.push(chunk))
    createInterface({ input: child.stderr }).on('line', (line) => {
      progress.push(line)
      onLine?.(line)
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) return resolve(Buffer.concat(answer).toString().trim())
      const reason = progress.slice(-LINES_IN_ERROR).join('\n')
      reject(new Error(`docker ${args.slice(0, 2).join(' ')} failed (${code}):\n${reason}`))
    })
    // Docker can stop reading before the end, when it refuses the file.
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
