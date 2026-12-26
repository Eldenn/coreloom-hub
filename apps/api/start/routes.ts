import app from '@adonisjs/core/services/app'
import router from '@adonisjs/core/services/router'

const HealthController = () => import('#app/health/controllers/health-controller')

router
  .group(() => {
    router.get('/health', [HealthController])
    router.any('*', ({ response }) => response.notFound({ message: 'Not found' }))
  })
  .prefix('/api')

// Every other address is a screen of the web app, which has its own router. In development, Vite
// serves them.
router.get('*', ({ response }) => {
  response.header('Cache-Control', 'no-cache')
  response.download(app.publicPath('index.html'))
})
