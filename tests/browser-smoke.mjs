import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { chromium, expect } from '@playwright/test'
import { fromBinary } from '@bufbuild/protobuf'
import { BatterySchema } from '../src/generated/proto/telemetry/Battery_pb.ts'
import { OdometrySchema } from '../src/generated/proto/telemetry/Odometry_pb.ts'
import { decodeTelemetry } from '../src/telemetry/wire.ts'

const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  const errors = []
  const batches = []
  const telemetryChecks = []
  const taskResults = []
  const sessions = []
  let fleetSocket
  const endpoint = /\/ws$/
  await page.routeWebSocket(endpoint, socket => {
    const session = { socket, frames: [] }
    sessions.push(session)
    socket.onClose((code, reason) => { void socket.close({ code, reason }) })
    socket.onMessage(frame => {
      if (typeof frame === 'string') {
        const hello = JSON.parse(frame)
        if (hello.type === 'task_result') {
          taskResults.push(hello.result)
          return
        }
        assert.equal(hello.type, 'hello')
        assert.equal(hello.version, 1)
        if (hello.taskMode) fleetSocket = socket
        else if (sessions.length === 1) session.id = hello.sessionId
        else assert.equal(hello.sessionId, sessions[0].id)
        socket.send(JSON.stringify({ type: 'status', broker: true }))
      } else {
        const { robotId, stream, bytes } = decodeTelemetry(frame)
        const schema = stream === 'position' ? OdometrySchema : BatterySchema
        const message = fromBinary(schema, bytes)
        assert.ok(message.Header?.Seq > 0)
        session.frames.push({ destination: robotId + '/' + stream, message })
      }
    })
  })
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
    if (message.type() === 'log' && message.text().startsWith('nav_msgs.Odometry')) {
      const sample = message.args()[1].jsonValue().then(batch => batches.push(batch))
      telemetryChecks.push(sample)
    }
  })

  await page.goto(new URL('/?mode=demo', process.env.DEMO_URL ?? 'http://127.0.0.1:5173').href, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Pause', exact: true }).waitFor()
  assert.equal(await page.getByRole('complementary', { name: 'Production flow' }).count(), 0)
  assert.equal(await page.locator('button:not(.control-panel button)').count(), 0)
  const toolbar = page.getByRole('group', { name: 'Warehouse controls' })
  const desktopToolbar = await toolbar.boundingBox()
  assert.ok(desktopToolbar.y < 40 && 1920 - desktopToolbar.x - desktopToolbar.width < 40)
  const canvas = await page.locator('canvas').boundingBox()
  assert.deepEqual(canvas, { x: 0, y: 0, width: 1920, height: 1080 })
  assert.equal(await page.locator('canvas').evaluate(element => Boolean(element.getContext('webgl2'))), true)

  const deadline = Date.now() + 15_000
  while (batches.length < 14 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100))
  assert.ok(batches.length >= 14, 'odometry should reach the browser console while motion is running')
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await Promise.all(telemetryChecks)
  const beforePause = batches.length
  const first = batches[0]
  const second = batches[1]
  const latest = batches.at(-1)
  assert.equal(first.length, 19)
  assert.equal(first[0].robotId, 'APT-01')
  assert.equal(Date.parse(second[0].message.Header.Stamp) - Date.parse(first[0].message.Header.Stamp), 400)
  assert.ok(latest[0].message.Pose.Pose.Position.X > first[0].message.Pose.Pose.Position.X + 1)
  const parked = latest.find(sample => sample.robotId === 'AMR-10')
  assert.deepEqual(parked.message.Twist.Twist.Linear, { X: 0, Y: 0, Z: 0 })
  assert.deepEqual(parked.message.Twist.Twist.Angular, { X: 0, Y: 0, Z: 0 })

  const screenshotDir = process.env.DEMO_SCREENSHOTS
  assert.equal(await page.getByRole('button', { name: 'Overview', exact: true }).getAttribute('aria-pressed'), 'true')
  await page.getByRole('button', { name: 'Operations', exact: true }).click()
  if (screenshotDir) await page.screenshot({ path: resolve(screenshotDir, 'warehouse-operations.png') })
  const storage = page.getByRole('button', { name: 'AS/RS racks', exact: true })
  await storage.click()
  assert.equal(await storage.getAttribute('aria-pressed'), 'true')
  if (screenshotDir) await page.screenshot({ path: resolve(screenshotDir, 'warehouse-storage.png') })
  const rackDetail = { x: 480, y: 230, width: 960, height: 600 }
  const beforeRackZoom = await page.screenshot({ clip: rackDetail })
  await page.mouse.move(960, 490)
  for (let step = 0; step < 8; step++) await page.mouse.wheel(0, -120)
  assert.notDeepEqual(await page.screenshot({ clip: rackDetail }), beforeRackZoom, 'AS/RS racks should support close-up zoom')
  if (screenshotDir) await page.screenshot({ path: resolve(screenshotDir, 'warehouse-storage-detail.png') })
  const transfers = page.getByRole('button', { name: 'Transfers', exact: true })
  await transfers.click()
  assert.equal(await transfers.getAttribute('aria-pressed'), 'true')
  if (screenshotDir) await page.screenshot({ path: resolve(screenshotDir, 'warehouse-transfers.png') })
  const overview = page.getByRole('button', { name: 'Overview', exact: true })
  await overview.click()
  assert.equal(await overview.getAttribute('aria-pressed'), 'true')
  const sceneClip = { x: 320, y: 120, width: 1280, height: 760 }
  const beforeOrbit = await page.screenshot({ clip: sceneClip })
  await page.mouse.move(900, 460)
  await page.mouse.down()
  await page.mouse.move(1120, 550, { steps: 8 })
  await page.mouse.up()
  const afterOrbit = await page.screenshot({ clip: sceneClip })
  assert.notDeepEqual(afterOrbit, beforeOrbit, 'left drag should orbit the paused scene')
  await page.getByRole('button', { name: 'Reset view', exact: true }).click()
  const beforePan = await page.screenshot({ clip: sceneClip })
  await page.mouse.move(900, 460)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(1120, 550, { steps: 8 })
  await page.mouse.up({ button: 'right' })
  const afterPan = await page.screenshot({ clip: sceneClip })
  assert.notDeepEqual(afterPan, beforePan, 'right drag should pan the paused scene')
  await page.getByRole('button', { name: 'Reset view', exact: true }).click()
  const beforeShiftPan = await page.screenshot({ clip: sceneClip })
  await page.mouse.move(900, 460)
  await page.keyboard.down('Shift')
  await page.mouse.down()
  await page.mouse.move(900, 640, { steps: 8 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  assert.notDeepEqual(await page.screenshot({ clip: sceneClip }), beforeShiftPan, 'Shift + left drag should pan vertically')
  await page.getByRole('button', { name: 'Reset view', exact: true }).click()
  const beforeZoom = await page.screenshot({ clip: sceneClip })
  await page.mouse.move(960, 490)
  await page.mouse.wheel(0, -520)
  const afterZoom = await page.screenshot({ clip: sceneClip })
  assert.notDeepEqual(afterZoom, beforeZoom, 'scroll should zoom the paused scene')
  await page.getByRole('button', { name: 'Reset view', exact: true }).click()
  if (screenshotDir) await page.screenshot({ path: resolve(screenshotDir, 'warehouse-overview.png') })
  assert.equal(batches.length, beforePause, 'pause should stop odometry publication')
  assert.equal(sessions.length, 0, 'the app must start offline')
  await page.getByRole('button', { name: 'Telemetry', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'RabbitMQ telemetry' })
  await expect(dialog.getByRole('status')).toHaveText('Offline')
  await dialog.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(dialog.getByRole('status')).toHaveText('Connected')
  assert.equal(sessions[0].frames.length, 0, 'connecting while paused sends no samples')
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Resume', exact: true }).click()
  const destinations = first.flatMap(({ robotId }) => ['position', 'battery'].map(kind => robotId + '/' + kind)).sort()
  await expect.poll(() => [...new Set(sessions[0].frames.map(frame => frame.destination))].sort()).toEqual(destinations)

  const route = 'APT-01/position'
  const lastPosition = sessions[0].frames.filter(frame => frame.destination === route).at(-1).message
  await sessions[0].socket.close({ code: 1011, reason: 'Test reconnect' })
  await expect.poll(() => sessions[1]?.frames.find(frame => frame.destination === route)?.message.Header.Seq).toBeGreaterThan(lastPosition.Header.Seq + 1)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await page.waitForTimeout(200)
  const pausedCount = sessions[1].frames.length
  await page.waitForTimeout(1100)
  assert.equal(sessions[1].frames.length, pausedCount, 'pause stops both RabbitMQ streams')
  await page.getByRole('button', { name: 'Telemetry', exact: true }).click()
  await dialog.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await expect(dialog.getByRole('status')).toHaveText('Offline')
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Resume', exact: true }).click()
  await page.waitForTimeout(1300)
  assert.equal(sessions.length, 2, 'manual disconnect cancels retries')
  assert.equal(sessions[1].frames.length, pausedCount, 'manual disconnect stops sending')

  await page.goto(new URL('/', process.env.DEMO_URL ?? 'http://127.0.0.1:5173').href)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect.poll(() => Boolean(fleetSocket)).toBe(true)
  const beforeFocus = await page.screenshot({ clip: sceneClip })
  fleetSocket.send(JSON.stringify({ type: 'task', task: {
    version: 1, taskId: 'camera-test', robotId: 'APT-01', type: 'move', path: [{ x: -6, y: -2.2 }],
  } }))
  const angle = page.getByRole('combobox', { name: 'Robot camera angle' })
  await expect(angle).toBeVisible()
  await expect(page.getByText('Tracking APT-01', { exact: true })).toHaveCount(0)
  await page.waitForTimeout(900)
  const threeQuarter = await page.screenshot({ clip: sceneClip })
  assert.notDeepEqual(threeQuarter, beforeFocus)
  if (screenshotDir) await page.screenshot({ path: resolve(screenshotDir, 'warehouse-task-focus.png') })
  await angle.selectOption('side')
  await page.waitForTimeout(900)
  const side = await page.screenshot({ clip: sceneClip })
  assert.notDeepEqual(side, threeQuarter)
  await angle.selectOption('overhead')
  await page.waitForTimeout(900)
  const assignedOverhead = await page.screenshot({ clip: sceneClip })
  assert.notDeepEqual(assignedOverhead, side)
  const greenPixels = image => page.evaluate(async source => {
    const bitmap = await createImageBitmap(await (await fetch(source)).blob())
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
    let count = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 1] > 180 && data[i + 1] > data[i] * 1.35 && data[i + 1] > data[i + 2] * 1.15) count++
    }
    return count
  }, 'data:image/png;base64,' + image.toString('base64'))
  await page.getByRole('button', { name: 'Resume', exact: true }).click()
  await expect.poll(() => taskResults.some(result => result.taskId === 'camera-test' && result.status === 'completed'),
    { timeout: 30000 }).toBe(true)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  const completedOverhead = await page.screenshot({ clip: sceneClip })
  assert.ok(await greenPixels(assignedOverhead) > await greenPixels(completedOverhead) + 100,
    'the green task glow should disappear when the assigned robot completes its task')
  await page.getByRole('button', { name: 'Top view', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Top view', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(angle).toHaveCount(0)
  await page.getByRole('button', { name: 'Auto-focus', exact: true }).click()
  fleetSocket.send(JSON.stringify({ type: 'task', task: {
    version: 1, taskId: 'camera-test-off', robotId: 'AMR-02', type: 'move', path: [{ x: -20, y: 6.1 }],
  } }))
  await expect(page.getByRole('button', { name: 'Auto-focus', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(angle).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  const bounds = await toolbar.boundingBox()
  assert.ok(bounds.y < 30 && bounds.x >= 0 && bounds.x + bounds.width <= 390)
  const overviewButton = toolbar.getByRole('button', { name: 'Overview', exact: true })
  const telemetryButton = toolbar.getByRole('button', { name: 'Telemetry', exact: true })
  assert.ok((await telemetryButton.boundingBox()).y > (await overviewButton.boundingBox()).y)
  await expect(overviewButton.locator('svg')).toHaveCount(1)
  await overviewButton.hover()
  await expect.poll(() => overviewButton.locator('svg').evaluate(el => getComputedStyle(el).transform))
    .toBe('matrix(1, 0, 0, 1, 0, -2)')
  await overviewButton.click()
  if (screenshotDir) await page.screenshot({ path: resolve(screenshotDir, 'warehouse-toolbar-mobile.png') })
  assert.deepEqual(errors, [])
  console.log('Chrome smoke passed: task auto-focus, camera angles, console odometry, and 38 telemetry streams.')
} finally {
  await browser.close()
}
