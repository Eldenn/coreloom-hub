import { readConfig } from './config.ts'
import { runDocker } from './docker.ts'
import { Engine } from './engine.ts'
import { listen } from './server.ts'

const config = readConfig(process.env)
const engine = new Engine({ docker: runDocker, config })
await engine.reconcile()
const server = await listen(engine, config.socket)
console.log('The engine is ready')

process.on('SIGTERM', () => server.close())
