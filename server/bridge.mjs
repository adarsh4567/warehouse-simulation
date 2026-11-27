import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import amqp from 'amqplib'
import { WebSocket, WebSocketServer } from 'ws'
import { validateTask } from '../src/simulation/tasks.ts'
import { decodeTelemetry } from '../src/telemetry/wire.ts'
import { declareTopology, loadProfile, publishTelemetry, robotIds, taskQueue, resultsQueue } from './topology.mjs'

const profileName = process.env.AMQP_PROFILE
const mapPath = process.env.AMQP_AGENT_MAP_PATH
if (profileName === 'agent' && !mapPath) throw new Error('Set AMQP_AGENT_MAP_PATH for the agent profile.')
const profile = loadProfile(profileName, profileName === 'agent' ? JSON.parse(readFileSync(mapPath, 'utf8')) : undefined)
const amqpUrl = process.env.AMQP_URL
if (!amqpUrl) throw new Error('Set AMQP_URL before starting the bridge.')
const port = Number(process.env.BRIDGE_PORT ?? 8080)
const origins = new Set((process.env.BRIDGE_ORIGINS ??
  'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:4173,http://localhost:4173').split(',').map(s => s.trim()))
const server = createServer((req, res) => {
  if (req.url !== '/health') {
    res.writeHead(404).end()
    return
  }
  res.writeHead(channel ? 200 : 503, { 'content-type': 'application/json' })
    .end(JSON.stringify({ broker: Boolean(channel), simulation: Boolean(session), taskMode: session?.taskMode ?? false, profile: profile.name }))
})
const websocket = new WebSocketServer({ noServer: true, maxPayload: 16384 })
const deliveries = new Map()
let connection
let channel
let session
let backpressured = false
let shuttingDown = false
let retry
let retryDelay = 1000

server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/ws' || !origins.has(req.headers.origin)) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    return
  }
  websocket.handleUpgrade(req, socket, head, peer => websocket.emit('connection', peer))
})

function send(peer, message) {
  if (peer?.readyState === WebSocket.OPEN) peer.send(JSON.stringify(message))
}

function sendStatus() {
  send(session?.peer, { type: 'status', broker: Boolean(channel) })
}

function publishResult(activeChannel, result) {
  return new Promise((resolve, reject) => {
    activeChannel.sendToQueue(resultsQueue, Buffer.from(JSON.stringify(result)), {
      contentType: 'application/json', persistent: true,
    }, error => error ? reject(error) : resolve())
  })
}

function pump() {
  if (!channel || !session?.taskMode || session.peer.readyState !== WebSocket.OPEN) return
  for (const queue of deliveries.values()) {
    const head = queue[0]
    if (!head || head.sentTo === session.peer || head.finishing) continue
    head.sentTo = session.peer
    send(session.peer, { type: 'task', task: head.task })
  }
}

async function consume(delivery, activeChannel) {
  if (!delivery || activeChannel !== channel) return
  let value
  let task
  try {
    if (delivery.content.length > 16384) throw new Error('Task exceeds 16 KiB.')
    value = JSON.parse(delivery.content.toString())
    task = validateTask(value).task
  } catch (error) {
    if (typeof value?.taskId !== 'string' || typeof value?.robotId !== 'string' ||
      value.taskId.length > 80 || value.robotId.length > 32) {
      activeChannel.reject(delivery, false)
      return
    }
    await publishResult(activeChannel, { taskId: value.taskId, robotId: value.robotId, status: 'rejected', reason: error.message })
    if (channel === activeChannel) activeChannel.ack(delivery)
    return
  }
  const queue = deliveries.get(task.robotId) ?? []
  queue.push({ task, delivery, seen: new Set(), channel: activeChannel })
  deliveries.set(task.robotId, queue)
  pump()
}

async function taskResult(peer, value) {
  if (!value || typeof value !== 'object') return
  const queue = deliveries.get(value.robotId)
  const entry = queue?.[0]
  const activeChannel = channel
  if (!activeChannel || !entry || entry.channel !== activeChannel || entry.task.taskId !== value.taskId ||
    entry.sentTo !== peer || entry.finishing) return
  const { status } = value
  if (!['accepted', 'started', 'completed', 'rejected'].includes(status) || entry.seen.has(status)) return
  const terminal = status === 'completed' || status === 'rejected'
  const result = { taskId: value.taskId, robotId: value.robotId, status }
  if (status === 'completed') {
    const { x, y, yaw } = value.pose ?? {}
    if (![x, y, yaw].every(Number.isFinite)) return
    result.pose = { x, y, yaw }
  }
  if (status === 'rejected') result.reason = String(value.reason ?? 'Task rejected.').slice(0, 500)
  entry.seen.add(status)
  entry.finishing = terminal
  await publishResult(activeChannel, result)
  if (!terminal || activeChannel !== channel) return
  activeChannel.ack(entry.delivery)
  queue.shift()
  if (!queue.length) deliveries.delete(value.robotId)
  pump()
}

function forwardTelemetry(bytes) {
  const frame = decodeTelemetry(bytes)
  if (!robotIds.has(frame.robotId)) throw new Error('Unknown telemetry robot ID.')
  if (!channel || backpressured) return
  const activeChannel = channel
  backpressured = !publishTelemetry(activeChannel, profile, frame, error => {
    if (error && activeChannel === channel) console.warn('RabbitMQ did not confirm a telemetry sample.')
  })
}

websocket.on('connection', peer => {
  let alive = true
  const ping = setInterval(() => {
    if (!alive) return peer.terminate()
    alive = false
    peer.ping()
  }, 10000)
  const handshake = setTimeout(() => {
    if (session?.peer !== peer) peer.close(1008, 'Missing simulator hello')
  }, 5000)
  peer.on('pong', () => { alive = true })
  peer.on('error', () => peer.terminate())
  peer.on('close', () => {
    clearInterval(ping)
    clearTimeout(handshake)
    if (session?.peer === peer) session = undefined
  })
  peer.on('message', (bytes, binary) => {
    try {
      if (binary) {
        if (session?.peer === peer) forwardTelemetry(bytes)
        return
      }
      const message = JSON.parse(bytes.toString())
      if (message?.type === 'hello' && message.version === 1 && typeof message.taskMode === 'boolean' &&
        typeof message.sessionId === 'string' && /^[0-9a-f-]{36}$/i.test(message.sessionId)) {
        if (session && session.peer !== peer) {
          if (session.id !== message.sessionId) return peer.close(4009, 'Simulation already connected')
          session.peer.terminate()
        }
        session = { peer, id: message.sessionId, taskMode: profile.acceptsTasks && message.taskMode }
        clearTimeout(handshake)
        sendStatus()
        pump()
      } else if (message?.type === 'task_result' && session?.peer === peer) {
        void taskResult(peer, message.result).catch(resetBroker)
      } else {
        peer.close(1008, 'Unexpected message')
      }
    } catch {
      peer.close(1008, 'Invalid message')
    }
  })
})

function resetBroker(error) {
  if (!shuttingDown) console.error('RabbitMQ bridge error:', error.message)
  void connection?.close().catch(() => {})
}

async function connectBroker() {
  if (shuttingDown) return
  let broker
  try {
    broker = await amqp.connect(amqpUrl, { timeout: 5000 })
    connection = broker
    broker.on('error', error => console.error('RabbitMQ connection error:', error.message))
    broker.on('close', () => {
      if (connection !== broker) return
      connection = undefined
      channel = undefined
      backpressured = false
      deliveries.clear()
      sendStatus()
      scheduleRetry()
    })
    const next = await broker.createConfirmChannel()
    next.on('error', error => console.error('RabbitMQ channel error:', error.message))
    next.on('close', () => { if (connection === broker) void broker.close().catch(() => {}) })
    next.on('drain', () => { if (channel === next) backpressured = false })
    await declareTopology(next, profile)
    if (profile.acceptsTasks) await next.prefetch(64)
    channel = next
    if (profile.acceptsTasks) {
      await next.consume(taskQueue, delivery => { void consume(delivery, next).catch(resetBroker) })
    }
    retryDelay = 1000
    console.log(profile.acceptsTasks ? 'RabbitMQ ready. Listening for tasks on ' + taskQueue : 'RabbitMQ ready. Agent telemetry profile.')
    sendStatus()
  } catch (error) {
    console.error('RabbitMQ connection unavailable:', error.message)
    if (broker) await broker.close().catch(() => {})
    scheduleRetry()
  }
}

function scheduleRetry() {
  if (shuttingDown || retry) return
  retry = setTimeout(() => {
    retry = undefined
    void connectBroker()
  }, retryDelay)
  retryDelay = Math.min(retryDelay * 2, 15000)
}

server.listen(port, '127.0.0.1', () => {
  console.log('Warehouse bridge listening on http://127.0.0.1:' + port)
  void connectBroker()
})

async function shutdown() {
  shuttingDown = true
  clearTimeout(retry)
  for (const peer of websocket.clients) peer.terminate()
  server.close()
  await connection?.close().catch(() => {})
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
