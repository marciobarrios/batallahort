import { defineConfig, loadEnv, type Plugin } from 'vite'

/** Runs api/ in the development server the way Vercel does. */
const api = (): Plugin => ({
  name: 'api',
  configureServer(server) {
    Object.assign(process.env, loadEnv('development', process.cwd(), ['DATABASE_URL', 'NEON_']))
    server.middlewares.use('/api', async (incoming, outgoing) => {
      const chunks: Buffer[] = []
      for await (const chunk of incoming) chunks.push(chunk)
      const { default: handler } = await server.ssrLoadModule('/api/index.ts')
      const request = new Request('http://localhost/api', { method: incoming.method, body: chunks.length ? Buffer.concat(chunks) : undefined })
      const response: Response = await handler.fetch(request)
      outgoing.writeHead(response.status, Object.fromEntries(response.headers)).end(await response.text())
    })
  },
})

export default defineConfig({ plugins: [api()] })
