import { defineConfig } from '@adonisjs/core/http'

export const http = defineConfig({
  generateRequestId: true,
  cookie: {
    httpOnly: true,
    // No other site has a reason to open the Hub on someone's behalf.
    sameSite: 'strict',
  },
})
