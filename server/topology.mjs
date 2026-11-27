import { fleet } from '../src/simulation/scenario.ts'

export const taskQueue = 'fleet.tasks'
export const resultsQueue = 'fleet.task-results'
export const invalidQueue = 'fleet.tasks.invalid'
export const robotIds = new Set(fleet.map(robot => robot.id))

const streams = ['position', 'battery']
const agentTopics = {
  position: 'odom_with_amcl',
  battery: 'uavcanRosBridge.uavcan_ros_bridge.Battery',
}
const simulatorProfile = { name: 'simulator', acceptsTasks: true }

export function normalizeAgentId(value) {
  const normalized = value.trim().toLowerCase().replace(/[_-]/g, '')
  const amrNumber = /^amr\.?([+]?\d+)$/.exec(normalized)
  if (amrNumber) {
    const number = BigInt(amrNumber[1])
    if (number <= 9223372036854775807n) return 'amr.' + String(number).padStart(3, '0')
  }
  return normalized
}

export function loadProfile(name = 'simulator', agentIds) {
  if (name === 'simulator') return simulatorProfile
  if (name !== 'agent') throw new Error('AMQP_PROFILE must be simulator or agent.')
  if (!agentIds || typeof agentIds !== 'object' || Array.isArray(agentIds))
    throw new Error('The agent ID map must be a JSON object.')
  for (const id of Object.keys(agentIds)) {
    if (!robotIds.has(id)) throw new Error('Unknown simulator robot in agent ID map: ' + id)
  }
  const normalizedIds = new Map()
  const seen = new Set()
  for (const robotId of robotIds) {
    const raw = agentIds[robotId]
    const id = typeof raw === 'string' ? normalizeAgentId(raw) : ''
    if (!id || /[*#\p{Cc}]/u.test(id) || Buffer.byteLength(id + '.' + agentTopics.battery + '.q') > 255)
      throw new Error('Missing or invalid agent ID for ' + robotId + '.')
    if (seen.has(id)) throw new Error('Duplicate normalized agent ID: ' + id)
    normalizedIds.set(robotId, id)
    seen.add(id)
  }
  return { name, acceptsTasks: false, agentIds: normalizedIds }
}

function telemetryRoute(profile, robotId, stream) {
  if (profile.name === 'agent') {
    const id = profile.agentIds.get(robotId)
    const routingKey = id + '.' + agentTopics[stream]
    return { exchange: id + '.exchange', routingKey, queue: routingKey + '.q' }
  }
  const exchange = 'robot.' + robotId
  return { exchange, routingKey: stream, queue: exchange + '.' + stream }
}

export function publishTelemetry(channel, profile, frame, confirm) {
  const { exchange, routingKey } = telemetryRoute(profile, frame.robotId, frame.stream)
  const properties = profile.name === 'agent'
    ? { contentType: 'application/x-protobuf', persistent: true, mandatory: true }
    : {
        contentType: 'application/x-protobuf',
        type: frame.stream === 'position' ? 'combined_odom.Odometry' : 'Battery',
        expiration: '60000',
      }
  return channel.publish(exchange, routingKey, frame.bytes, properties, confirm)
}

export async function declareTopology(channel, profile = simulatorProfile) {
  if (profile.acceptsTasks) {
    await channel.assertQueue(invalidQueue, { durable: true })
    await channel.assertQueue(taskQueue, { durable: true, deadLetterExchange: '', deadLetterRoutingKey: invalidQueue })
    await channel.assertQueue(resultsQueue, { durable: true })
  }
  const kind = profile.name === 'agent' ? 'topic' : 'direct'
  const flags = { durable: true, autoDelete: false }
  for (const id of robotIds) {
    await channel.assertExchange(telemetryRoute(profile, id, 'position').exchange, kind, flags)
    for (const stream of streams) {
      const { exchange, queue, routingKey } = telemetryRoute(profile, id, stream)
      await channel.assertQueue(queue, flags)
      await channel.bindQueue(queue, exchange, routingKey)
    }
  }
}
