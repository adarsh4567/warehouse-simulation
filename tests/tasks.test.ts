import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { Simulation, ticksPerSecond } from '../src/simulation/engine.ts'
import { fleet } from '../src/simulation/scenario.ts'
import { validateTask, type RobotTask, type TaskResult } from '../src/simulation/tasks.ts'
import { decodeTelemetry, encodeTelemetry } from '../src/telemetry/wire.ts'

function route(robotId: string, type: RobotTask['type'], fractions: number[]): RobotTask {
  const { track } = fleet.find(robot => robot.id === robotId)!
  return { version: 1, taskId: robotId + '-' + type, robotId, type, path: fractions.map(fraction => {
    const { x, y } = track.pose(track.length * fraction)
    return { x, y }
  }) }
}

test('the task CLI lists valid presets and a runnable move for all 19 robots', () => {
  const output = execFileSync(process.execPath, ['--experimental-strip-types', 'scripts/tasks.mjs', 'list'], { encoding: 'utf8' })
  const presets = Object.entries(JSON.parse(output) as Record<string, Omit<RobotTask, 'taskId'>>)
    .map(([taskId, preset]) => validateTask({ ...preset, taskId }))
  const moves = presets.filter(({ task }) => task.type === 'move')
  assert.equal(presets.length, 55)
  assert.deepEqual(moves.map(({ task }) => task.robotId), fleet.map(robot => robot.id))

  const sim = new Simulation(undefined, true)
  const completed = new Map<string, TaskResult>()
  for (const { task } of moves) {
    sim.dispatchTask(task, result => {
      if (result.status === 'completed' || result.status === 'rejected') completed.set(result.robotId, result)
    })
  }
  for (let i = 0; i < ticksPerSecond * 120 && completed.size < fleet.length; i++) sim.step()
  for (const { task, distances } of moves) {
    const assigned = fleet.find(robot => robot.id === task.robotId)!
    const end = assigned.track.pose(distances.at(-1)!)
    assert.deepEqual(completed.get(task.robotId),
      { taskId: task.taskId, robotId: task.robotId, status: 'completed', pose: end })
  }
})

test('task validation enforces warehouse lanes, docking endpoints, and crossing clearance', () => {
  const task = route('APT-01', 'pick_and_drop', [0, 0.25, 0.5, 1])
  assert.equal(validateTask(task).pickup, 0)
  assert.throws(() => validateTask({ ...task, robotId: 'OTHER' }), /Unknown robot/)
  assert.throws(() => validateTask({ ...task, path: [task.path[0], { x: 10, y: 4 }, task.path.at(-1)] }), /outside the robot lane/)
  assert.throws(() => validateTask(route('APT-01', 'move', [0.5])), /reserved crossing/)
  assert.throws(() => validateTask(route('APT-01', 'pick_and_drop', [0.25, 0.75])), /opposite docks/)
  assert.throws(() => validateTask(route('APT-01', 'pick_and_drop', [0, 0.75, 0.5, 1])), /reverses/)
  assert.throws(() => validateTask(route('AMR-10', 'pick_and_drop', [0, 1])), /move-only/)
})

test('standby robots execute external routes concurrently while the warehouse keeps moving', () => {
  const sim = new Simulation(undefined, true)
  const tasks = [route('AMR-02', 'pick_and_drop', [0, 0.25, 0.5, 0.98, 1]),
    route('APT-01', 'pick_and_drop', [0, 0.25, 0.5, 0.98, 1])]
  const robots = tasks.map(task => sim.robots.find(robot => robot.assignment.id === task.robotId)!)
  const initial = sim.robots.map(({ x, y }) => [x, y])
  for (let i = 0; i < ticksPerSecond * 8; i++) sim.step()
  const stationary = sim.robots.filter(({ x, y }, i) => x === initial[i][0] && y === initial[i][1])
  for (const id of ['AMR-02', 'AMR-10', 'APT-01']) assert.ok(stationary.some(robot => robot.assignment.id === id))
  assert.ok(sim.robots.filter(robot => robot.speed > 0.05).length > sim.robots.length / 2)

  const events: TaskResult[][] = [[], []]
  const reached = [0, 0]
  const distances = tasks.map(task => validateTask(task).distances.slice(1, -1))
  tasks.forEach((task, i) => sim.dispatchTask(task, event => events[i].push(event)))
  assert.ok(robots.every(robot => sim.hasFleetTask(robot)))
  let movingTogether = false
  for (let n = 0; n < ticksPerSecond * 90 && events.some(list => list.at(-1)?.status !== 'completed'); n++) {
    sim.step()
    movingTogether ||= robots.every(robot => robot.speed > 0)
    robots.forEach((robot, i) => {
      if (robot.carrying && Math.abs(robot.distance - distances[i][reached[i]]) < 0.0001) reached[i]++
    })
  }
  assert.ok(movingTogether)
  assert.deepEqual(reached, [3, 3])
  tasks.forEach((task, index) => {
    assert.deepEqual(events[index].map(event => event.status), ['accepted', 'started', 'completed'])
    assert.ok(events[index].every(event => event.robotId === task.robotId))
    assert.equal(robots[index].deliveries, 1)
    assert.equal(sim.hasFleetTask(robots[index]), false)
    sim.dispatchTask(task, event => events[index].push(event))
    assert.deepEqual(events[index].at(-1), events[index].at(-2))
  })
  assert.equal(sim.robots.find(robot => robot.assignment.id === 'AMR-10')?.phase, 'parked')
})

test('a working robot finishes its current load and stages the requested pickup before taking over', () => {
  const sim = new Simulation(undefined, true)
  const robot = sim.robots.find(candidate => candidate.assignment.id === 'APT-02')!
  while (!robot.carrying && sim.tick < ticksPerSecond * 20) sim.step()
  assert.equal(robot.carrying, true)
  const events: TaskResult[] = []
  sim.dispatchTask(route('APT-02', 'pick_and_drop', [1, 0.5, 0]), event => events.push(event))
  assert.equal(sim.hasFleetTask(robot), true)
  assert.deepEqual(events.map(event => event.status), ['accepted'])
  for (let i = 0; i < ticksPerSecond * 180 && events.at(-1)?.status !== 'completed'; i++) sim.step()
  assert.deepEqual(events.map(event => event.status), ['accepted', 'started', 'completed'])
  assert.equal(robot.deliveries, 3)
  assert.equal(robot.payloadSide, 0)
  assert.equal(sim.hasFleetTask(robot), false)
})

test('external move follows the supplied order and the return pickup uses the staged load', () => {
  const simulation = new Simulation(undefined, true)
  const robot = simulation.robots.find(candidate => candidate.assignment.id === 'AMR-02')!
  for (const task of [route('AMR-02', 'move', [0.35, 0.15]),
    route('AMR-02', 'pick_and_drop', [0, 0.45, 1]),
    { ...route('AMR-02', 'pick_and_drop', [1, 0.98, 0.22, 0.01, 0]), taskId: 'return' }]) {
    const events: TaskResult[] = []
    simulation.dispatchTask(task, result => events.push(result))
    for (let i = 0; i < ticksPerSecond * 80 && events.at(-1)?.status !== 'completed'; i++) simulation.step()
    assert.equal(events.at(-1)?.status, 'completed')
    assert.deepEqual([robot.x, robot.y], [events.at(-1)?.pose?.x, events.at(-1)?.pose?.y])
  }
  assert.equal(robot.deliveries, 2)
  assert.equal(robot.payloadSide, 0)
})

test('externally dispatched AMR and APT moves reserve the shared crossing', () => {
  const sim = new Simulation(undefined, true)
  const apt = sim.robots.find(robot => robot.assignment.id === 'APT-01')!
  const amr = sim.robots.find(robot => robot.assignment.id === 'AMR-01')!
  const complete = new Set<string>()
  const report = (event: TaskResult) => { if (event.status === 'completed') complete.add(event.robotId) }
  sim.dispatchTask(route('APT-01', 'move', [0.5, 0.9]), report)
  for (let i = 0; i < ticksPerSecond * 40 && complete.size < 2; i++) {
    if (i === ticksPerSecond * 8) sim.dispatchTask(route('AMR-01', 'move', [0.5, 1]), report)
    sim.step()
    const reserved = [apt, amr].filter(robot => {
      const zone = robot.assignment.conflict!
      return robot.distance >= zone.min && robot.distance <= zone.max
    })
    assert.ok(reserved.length < 2)
  }
  assert.deepEqual([...complete].sort(), ['AMR-01', 'APT-01'])
})

test('binary WebSocket envelopes preserve protobuf bytes', () => {
  const body = new Uint8Array([0, 8, 255])
  assert.deepEqual(decodeTelemetry(encodeTelemetry('AMR-02', 'battery', body)),
    { robotId: 'AMR-02', stream: 'battery', bytes: body })
  assert.throws(() => decodeTelemetry(new Uint8Array([2, 2, 1, 65, 0])), /Invalid telemetry frame/)
})
