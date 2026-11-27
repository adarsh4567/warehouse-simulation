import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import amqp from 'amqplib'
import { chromium, expect } from '@playwright/test'
import { fromBinary } from '@bufbuild/protobuf'
import { BatterySchema } from '../src/generated/proto/telemetry/Battery_pb.ts'
import { OdometrySchema } from '../src/generated/proto/telemetry/Odometry_pb.ts'
import { fleet, profiles } from '../src/simulation/scenario.ts'
import { validateTask } from '../src/simulation/tasks.ts'
import { resultsQueue } from '../server/topology.mjs'

if (!process.env.AMQP_URL) throw new Error('Set AMQP_URL to the local integration broker.')
const connection = await amqp.connect(process.env.AMQP_URL)
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const channel = await connection.createChannel()
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
  const browserErrors = []
  page.on('pageerror', error => browserErrors.push(error.message))
  await page.goto(process.env.DEMO_URL ?? 'http://127.0.0.1:5173')
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled({ timeout: 30000 })
  await page.getByRole('button', { name: 'Telemetry', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'RabbitMQ telemetry' })
  await expect(dialog.getByRole('status')).toHaveText('Connected')
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()

  const tasks = await Promise.all([['amr-02-pick'], ['apt-01-pick'], ['AMR-10'], ['APT-07', 'move']].map(async args => {
    const { stdout } = await promisify(execFile)(process.execPath, ['--experimental-strip-types', 'scripts/tasks.mjs', 'send', ...args])
    return JSON.parse(stdout)
  }))
  const deliveries = new Map(tasks.map(task => [task.taskId, []]))
  await channel.consume(resultsQueue, message => {
    if (!message) return
    const result = JSON.parse(message.content.toString())
    const events = deliveries.get(result.taskId)
    if (!events) return
    events.push(result)
    channel.ack(message)
  })
  const screenshotDir = process.env.DEMO_SCREENSHOTS
  if (screenshotDir) {
    await expect.poll(() => [...deliveries.values()].every(events => events.some(event => event.status === 'started')), {
      timeout: 20000,
    }).toBe(true)
    await page.screenshot({ path: resolve(screenshotDir, 'warehouse-fleet-assigned.png') })
  }
  await expect.poll(() => [...deliveries.values()].map(events => events.at(-1)?.status), {
    timeout: 120000, intervals: [250, 500, 1000],
  }).toEqual(tasks.map(() => 'completed'))
  for (const task of tasks) {
    const assignment = fleet.find(robot => robot.id === task.robotId)
    const events = deliveries.get(task.taskId)
    assert.deepEqual(events.map(event => event.status), ['accepted', 'started', 'completed'])
    assert.ok(events.every(event => event.robotId === task.robotId))
    const end = task.type === 'move' ? validateTask(task).distances.at(-1) :
      assignment.track.length - profiles[assignment.kind].approach
    const { x, y, yaw } = assignment.track.pose(end)
    assert.deepEqual(events.at(-1).pose, { x, y, yaw })
    for (const [stream, schema] of [['position', OdometrySchema], ['battery', BatterySchema]]) {
      const sample = await channel.get('robot.' + task.robotId + '.' + stream, { noAck: false })
      assert.ok(sample, 'expected a live telemetry sample')
      assert.equal(sample.fields.exchange, 'robot.' + task.robotId)
      assert.equal(sample.fields.routingKey, stream)
      assert.equal(sample.properties.contentType, 'application/x-protobuf')
      assert.equal(sample.properties.type, schema.typeName)
      const data = fromBinary(schema, sample.content)
      const frame = task.robotId.toLowerCase() + '/base_link'
      assert.equal(stream === 'position' ? data.ChildFrameId : data.Header?.FrameId, frame)
      channel.ack(sample)
    }
    console.log(task.robotId + ' completed at ' + JSON.stringify(events.at(-1).pose) + ' and published both Protobuf streams.')
  }
  if (screenshotDir) await page.screenshot({ path: resolve(screenshotDir, 'warehouse-fleet-completed.png') })
  assert.deepEqual(browserErrors, [])
} finally {
  await browser.close()
  await connection.close()
}
