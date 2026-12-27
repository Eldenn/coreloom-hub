import app from '@adonisjs/core/services/app'
import router from '@adonisjs/core/services/router'

import { middleware } from '#start/kernel'

const AccountController = () => import('#app/access/controllers/account-controller')
const AppsController = () => import('#app/apps/controllers/apps-controller')
const HealthController = () => import('#app/health/controllers/health-controller')
const InstallationController = () => import('#app/apps/controllers/installation-controller')
const SessionController = () => import('#app/access/controllers/session-controller')

// Coreloom Auth calls it, not a page: a signed token says so.
router.post('/api/session/backchannel-logout', [SessionController, 'backchannelLogout'])

router
  .group(() => {
    router.get('/health', [HealthController])
    router.get('/session', [SessionController, 'show'])
    router.post('/session', [SessionController, 'store'])
    router.delete('/session', [SessionController, 'destroy'])
    router.get('/session/login', [SessionController, 'login'])
    router.get('/session/callback', [SessionController, 'callback'])
    router
      .group(() => {
        router.get('/apps', [AppsController, 'index'])
        router.get('/apps/:id/plan', [AppsController, 'plan'])
        router.post('/apps/:id/installation', [InstallationController, 'store'])
        router.post('/apps/:id/start', [AppsController, 'start'])
        router.post('/apps/:id/stop', [AppsController, 'stop'])
        router.post('/recovery', [InstallationController, 'recover'])
        router.delete('/apps/:id', [AppsController, 'destroy'])
        router.get('/account', [AccountController, 'show'])
        router.put('/account', [AccountController, 'update'])
        router.get('/installation', [InstallationController, 'show'])
      })
      .where('id', /^coreloom-[a-z0-9-]+$/)
      .use(middleware.signedIn())
    router.any('*', ({ response }) => response.notFound({ message: 'Not found' }))
  })
  .prefix('/api')
  .use(middleware.sameOrigin())

// Every other address is a screen of the web app, which has its own router. In development, Vite
// serves them.
router.get('*', ({ response }) => {
  response.header('Cache-Control', 'no-cache')
  response.download(app.publicPath('index.html'))
})
