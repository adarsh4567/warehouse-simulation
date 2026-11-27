import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { fromBinary } from '@bufbuild/protobuf'
import { declareTopology, loadProfile, normalizeAgentId, publishTelemetry, robotIds } from '../server/topology.mjs'
import { OdometrySchema } from '../src/generated/proto/nav_msgs/Odometry_pb.ts'
import { BatterySchema } from '../src/generated/proto/seven_robotics_msgs/Battery_pb.ts'
import { Simulation } from '../src/simulation/engine.ts'
import { sampleTelemetry } from '../src/telemetry/publish.ts'
import { decodeTelemetry, encodeTelemetry } from '../src/telemetry/wire.ts'

const ids = Object.fromEntries([...robotIds].map((id: string) => [id, id.toLowerCase().replace('-', '')]))

test('the agent profile applies Go agent IDs and rejects invalid fleet mappings', () => {
  assert.equal(normalizeAgentId(' AMR_1 '), 'amr.001')
  assert.equal(normalizeAgentId('amr.+0042'), 'amr.042')
  assert.equal(normalizeAgentId('APT-01'), 'apt01')
  assert.equal(normalizeAgentId('amr9223372036854775808'), 'amr9223372036854775808')
  assert.throws(() => loadProfile('unknown'), /AMQP_PROFILE/)
  assert.throws(() => loadProfile('agent'), /JSON object/)
  assert.throws(() => loadProfile('agent', { ...ids, 'AMR-01': '' }), /AMR-01/)
  assert.throws(() => loadProfile('agent', { ...ids, 'AMR-01': 'amr.#' }), /AMR-01/)
  assert.throws(() => loadProfile('agent', { ...ids, 'AMR-02': 'AMR_001' }), /Duplicate normalized agent ID/)
  assert.throws(() => loadProfile('agent', { ...ids, 'AMR-99': 'amr099' }), /Unknown simulator robot/)
})

test('agent telemetry routes all 19 robots with the production exchanges, queues, and properties', async () => {
  const profile = loadProfile('agent', ids)
  assert.equal(profile.acceptsTasks, false)
  const exchanges = new Map()
  const queues = new Map()
  const bindings = new Map()
  const messages: Array<{ exchange: string; key: string; bytes: Uint8Array; options: object }> = []
  const channel = {
    async assertExchange(exchange: string, kind: string, options: object) { exchanges.set(exchange, { kind, options }) },
    async assertQueue(queue: string, options: object) { queues.set(queue, options) },
    async bindQueue(queue: string, exchange: string, key: string) { bindings.set(queue, { exchange, key }) },
    publish(exchange: string, key: string, bytes: Uint8Array, options: object, confirm: () => void) {
      messages.push({ exchange, key, bytes, options })
      confirm()
      return true
    },
  }
  await declareTopology(channel, profile)
  assert.equal(exchanges.size, 19)
  assert.equal(queues.size, 38)
  assert.equal(bindings.size, 38)
  assert.equal(queues.has('fleet.tasks'), false)
  assert.deepEqual(exchanges.get('amr.001.exchange'), { kind: 'topic', options: { durable: true, autoDelete: false } })
  assert.deepEqual(bindings.get('amr.001.uavcanRosBridge.uavcan_ros_bridge.Battery.q'), {
    exchange: 'amr.001.exchange', key: 'amr.001.uavcanRosBridge.uavcan_ros_bridge.Battery',
  })
  assert.deepEqual(bindings.get('apt01.odom_with_amcl.q'), { exchange: 'apt01.exchange', key: 'apt01.odom_with_amcl' })

  const sim = new Simulation()
  const sample = sampleTelemetry(sim, 2.5, 0, 5)
  let confirmed = 0
  for (let i = 0; i < 20; i++) {
    sim.step()
    sample(sim.tick, ({ robotId, stream, bytes }) => {
      const frame = decodeTelemetry(encodeTelemetry(robotId, stream, bytes))
      publishTelemetry(channel, profile, frame, () => { confirmed++ })
    })
  }
  assert.equal(confirmed, 57)
  assert.equal(new Set(messages.map(message => message.key)).size, 38)
  for (const { exchange, key, options } of messages) {
    assert.deepEqual(bindings.get(key + '.q'), { exchange, key })
    assert.deepEqual(queues.get(key + '.q'), { durable: true, autoDelete: false })
    assert.deepEqual(options, { contentType: 'application/x-protobuf', persistent: true, mandatory: true })
  }
  const position = messages.find(message => message.key === 'apt01.odom_with_amcl')!
  const battery = messages.find(message => message.key === 'amr.001.uavcanRosBridge.uavcan_ros_bridge.Battery')!
  assert.equal(fromBinary(OdometrySchema, position.bytes).ChildFrameId, 'apt-01/base_link')
  assert.ok(fromBinary(BatterySchema, battery.bytes).Volts > 0)
  assert.equal(fromBinary(BatterySchema, battery.bytes).Header?.Stamp?.nanos, 200_000_000)
  const decode = (name: string, schema: string, bytes: Uint8Array) =>
    execFileSync('protoc', ['-I', 'protobuf/ros', '--decode=' + name, schema], { input: bytes, encoding: 'utf8' })
  assert.match(decode('nav_msgs.Odometry', 'nav_msgs/Odometry.proto', position.bytes), /ChildFrameId: "apt-01\/base_link"/)
  assert.match(decode('seven_robotics_msgs.Battery', 'seven_robotics_msgs/Battery.proto', battery.bytes), /NCells: 8/)
  assert.throws(() => sampleTelemetry(sim, 2.5, 0, 3), /Battery frequency/)

  await declareTopology(channel)
  assert.equal(queues.has('fleet.tasks'), true)
  assert.deepEqual(bindings.get('robot.AMR-01.position'), { exchange: 'robot.AMR-01', key: 'position' })
  publishTelemetry(channel, loadProfile(), { robotId: 'AMR-01', stream: 'position', bytes: position.bytes }, () => {})
  assert.deepEqual(messages.at(-1)?.options, {
    contentType: 'application/x-protobuf', type: 'combined_odom.Odometry', expiration: '60000',
  })
})
