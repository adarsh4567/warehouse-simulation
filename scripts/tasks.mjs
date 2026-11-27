import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import amqp from 'amqplib'
import { fleet } from '../src/simulation/scenario.ts'
import { validateTask } from '../src/simulation/tasks.ts'
import { declareTopology, resultsQueue, taskQueue } from '../server/topology.mjs'

const presets = new Map()
for (const { id: robotId, track, parked, startSide, conflict } of fleet) {
  const pointAt = fraction => {
    const { x, y } = track.pose(track.length * fraction)
    return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) }
  }
  const moveEnd = track.length * 0.35
  const endsInCrossing = conflict && moveEnd >= conflict.min - 0.12 && moveEnd <= conflict.max + 0.12
  const routes = [['move', 'move', [0.15, parked ? 1 : endsInCrossing ? 0.85 : 0.35]]]
  if (!parked) {
    const pick = [0, 0.25, 0.5, 0.75, 1]
    if (startSide === 1) pick.reverse()
    routes.push(['pick', 'pick_and_drop', pick], ['return', 'pick_and_drop', [...pick].reverse()])
  }
  for (const [suffix, type, points] of routes) {
    presets.set(robotId.toLowerCase() + '-' + suffix, { version: 1, robotId, type, path: points.map(pointAt) })
  }
}

function robotPresets(id) {
  const entries = [...presets].filter(([, task]) => task.robotId === id.toUpperCase())
  if (!entries.length) throw new Error('Unknown robot ID ' + id + '. Run npm run tasks -- list to see all robots.')
  return entries
}

async function main([action, input, kind, ...extra]) {
  if (action === 'list' && !kind) {
    console.log(JSON.stringify(Object.fromEntries(input ? robotPresets(input) : presets), null, 2))
    return
  }
  if (extra.length || ((action !== 'send' || !input) && (action !== 'watch' || input)))
    throw new Error('Usage: npm run tasks -- list [robot-id] | send <robot-id> [move|pick|return] | send <preset-or-json-file> | watch')
  let name = input?.toLowerCase()
  if (action === 'send' && (kind || /^(amr|apt)-\d+$/i.test(input))) {
    const entries = robotPresets(input)
    name += '-' + (kind ?? 'move').toLowerCase()
    if (!presets.has(name))
      throw new Error(input.toUpperCase() + ' supports these presets: ' + entries.map(([key]) => key).join(', '))
  }
  const preset = presets.get(name)
  if (process.env.AMQP_PROFILE === 'agent') throw new Error('Terminal task commands use the simulator AMQP profile.')
  const task = action === 'send' ? validateTask(preset
    ? { ...preset, taskId: name + '-' + randomUUID() }
    : JSON.parse(await readFile(input, 'utf8'))).task : undefined
  if (!process.env.AMQP_URL) throw new Error('Set AMQP_URL.')
  const connection = await amqp.connect(process.env.AMQP_URL, { timeout: 5000 })
  connection.on('error', error => { console.error(error.message); process.exitCode = 1 })
  try {
    const channel = await connection.createConfirmChannel()
    channel.on('error', error => { console.error(error.message); process.exitCode = 1 })
    await declareTopology(channel)
    if (task) {
      channel.sendToQueue(taskQueue, Buffer.from(JSON.stringify(task)), {
        contentType: 'application/json', persistent: true, messageId: task.taskId,
      })
      await channel.waitForConfirms()
      console.log(JSON.stringify(task, null, 2))
      return
    }
    await channel.consume(resultsQueue, message => {
      if (!message) return
      console.log(message.content.toString())
      channel.ack(message)
    })
    await new Promise(resolve => {
      process.once('SIGINT', resolve)
      process.once('SIGTERM', resolve)
      connection.once('close', resolve)
    })
  } finally {
    await connection.close().catch(() => {})
  }
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
