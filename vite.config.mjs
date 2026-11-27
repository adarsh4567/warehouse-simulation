import { defineConfig } from 'vite'

const proxy = { '/ws': { target: 'http://127.0.0.1:' + (process.env.BRIDGE_PORT ?? '8080'), ws: true } }
export default defineConfig({ server: { proxy }, preview: { proxy } })
