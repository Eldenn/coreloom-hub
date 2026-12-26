import { request } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'

function answers(url: URL, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    // `fetch` would not let the Host header differ from the address.
    const call = request(url, { headers: { host }, timeout: 3000 }, (response) => {
      response.resume()
      resolve(response.statusCode === 200)
    })
    call.on('timeout', () => call.destroy())
    call.on('error', () => resolve(false))
    call.end()
  })
}

/** Waits until an app answers at its address, the way a browser would ask it. */
export async function waitUntilHealthy(
  { url, host }: { url: string; host: string },
  { seconds = 60 }: { seconds?: number } = {},
): Promise<void> {
  const deadline = Date.now() + seconds * 1000
  while (!(await answers(new URL(url), host))) {
    if (Date.now() > deadline) throw new Error(`${host} did not answer after ${seconds} seconds`)
    await sleep(1000)
  }
}
