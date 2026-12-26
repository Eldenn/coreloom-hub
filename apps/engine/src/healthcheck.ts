// What Docker runs to know whether the engine answers.
import { request } from 'node:http'
import { readConfig } from './config.ts'

const call = request(
  { socketPath: readConfig(process.env).socket, path: '/health', timeout: 2000 },
  (response) => {
    response.resume()
    if (response.statusCode !== 200) process.exitCode = 1
  },
)
call.on('timeout', () => call.destroy(new Error('no answer')))
call.on('error', () => {
  process.exitCode = 1
})
call.end()
