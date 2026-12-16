import migrations from '@convex-dev/migrations/convex.config.js'
import rateLimiter from '@convex-dev/rate-limiter/convex.config.js'
import { defineApp } from 'convex/server'

const app = defineApp()
// How often a paired watch may call (`watch.ts`, APP-653).
app.use(rateLimiter)
app.use(migrations)

export default app
