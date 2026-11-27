import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fromBinary, toBinary } from '@bufbuild/protobuf'
import { Vector3 } from 'three'
import { Simulation, stepSeconds, ticksPerSecond, type RobotState } from '../src/simulation/engine.ts'
import { bridge, facility, fixtures, fleet, profiles, stationPose } from '../src/simulation/scenario.ts'
import { cycle } from '../src/simulation/production.ts'
import { shuttleGrid, supplyStages } from '../src/simulation/supply.ts'
import { workerMotion } from '../src/scene/worker-motion.ts'
import { consoleOdometry, makeOdometry } from '../src/telemetry/odometry.ts'
import { OdometrySchema } from '../src/generated/proto/nav_msgs/Odometry_pb.ts'

function bounds(robot: RobotState) {
  const profile = profiles[robot.assignment.kind]
  const halfX = profile.length / 2
  const halfY = (robot.carrying ? profile.loadedWidth : profile.width) / 2
  const c = Math.cos(robot.yaw)
  const s = Math.sin(robot.yaw)
  return {
    x: robot.x + profile.footprintCenter * c, y: robot.y + profile.footprintCenter * s,
    halfX: Math.abs(c) * halfX + Math.abs(s) * halfY,
    halfY: Math.abs(s) * halfX + Math.abs(c) * halfY,
  }
}

function overlap(a: ReturnType<typeof bounds>, b: ReturnType<typeof bounds>) {
  return Math.abs(a.x - b.x) < a.halfX + b.halfX && Math.abs(a.y - b.y) < a.halfY + b.halfY
}

test('19 vehicles complete five minutes of clearance checks with continuous handoffs', () => {
  const simulation = new Simulation()
  const parked = simulation.robots.filter(robot => robot.assignment.parked)
  const startPositions = parked.map(({ x, y }) => [x, y])
  const active = simulation.robots.filter(robot => !robot.assignment.parked)
  assert.equal(fleet.filter(robot => robot.kind === 'AMR').length, 12)
  assert.equal(fleet.filter(robot => robot.kind === 'APT').length, 7)
  assert.equal(active.length, 18)
  let approvalJobs = 0
  let turningSamples = 0
  let movingSamples = 0
  for (let i = 0; i < ticksPerSecond * 300; i++) {
    simulation.step()
    if (i === ticksPerSecond * 60 - 1) {
      approvalJobs = active.filter(robot => ['APT-01', 'AMR-01'].includes(robot.assignment.id) && robot.deliveries > 0).length
    }
    turningSamples += active.filter(robot => Math.abs(robot.yawRate) > 0.015).length
    movingSamples += active.filter(robot => Math.abs(robot.velocity) > 0.1).length
    const footprints = simulation.robots.map(bounds)
    for (const [index, robot] of simulation.robots.entries()) {
      const box = footprints[index]
      assert.ok(Math.abs(box.x) + box.halfX < facility.length / 2)
      assert.ok(Math.abs(box.y) + box.halfY < facility.width / 2)
      for (let other = index + 1; other < footprints.length; other++) {
        assert.ok(!overlap(box, footprints[other]), 'tick ' + i + ': ' + robot.assignment.id + ' / ' + simulation.robots[other].assignment.id)
      }
      for (const fixture of fixtures) {
        assert.ok(!overlap(box, fixture), 'tick ' + i + ': ' + robot.assignment.id + ' near fixture ' + JSON.stringify(fixture))
      }
      assert.ok(Math.abs(robot.lift - robot.previousLift) < 0.007)
      if (robot.phase === 'lifting' || robot.phase === 'lowering') assert.ok(Math.abs(robot.velocity) < 0.16)
    }
  }
  assert.equal(approvalJobs, 2)
  assert.ok(turningSamples > 1_000)
  assert.ok(movingSamples > ticksPerSecond * 300 * 7, 'most working robots should move at any given time')
  assert.ok(active.every(robot => robot.deliveries >= 4))
  assert.deepEqual(parked.map(({ x, y }) => [x, y]), startPositions)
  assert.ok(parked.every(robot => robot.velocity === 0 && robot.deliveries === 0))
})

test('odometry follows actual motion in meters, publishes only at 2.5 Hz, and round trips', () => {
  const simulation = new Simulation()
  const batches: unknown[] = []
  const epochMs = Date.UTC(2026, 0, 1)
  const emit = consoleOdometry(2.5, epochMs, (...values) => batches.push(values))
  const start = simulation.robots[0].x
  for (let i = 0; i < 100; i++) {
    simulation.step()
    emit(simulation)
  }
  assert.equal(batches.length, 5)
  const [type, messages] = batches[0] as [string, { robotId: string; message: { Header: { Stamp: string } } }[]]
  assert.equal(type, 'nav_msgs.Odometry')
  assert.equal(messages.length, fleet.length)
  assert.deepEqual(messages[0].message.Header.Stamp, '2026-01-01T00:00:00.400Z')
  assert.throws(() => consoleOdometry(3), /frequency/)

  const primary = simulation.robots[0]
  while (primary.x - start < 5 && simulation.tick < 2000) simulation.step()
  const actual = makeOdometry(primary, simulation.tick, 1, epochMs)
  assert.ok(Math.abs((actual.Pose?.Pose?.Position?.X ?? 0) - start - 5) <= stepSeconds * 1.3)
  assert.equal(actual.Header?.FrameId, 'warehouse')
  assert.equal(actual.ChildFrameId, 'apt-01/base_link')
  assert.equal(actual.Twist?.Twist?.Linear?.X, primary.velocity)
  assert.ok(primary.velocity > 0)
  const bytes = toBinary(OdometrySchema, actual)
  assert.deepEqual(fromBinary(OdometrySchema, bytes), actual)
  const decoded = execFileSync('protoc', [
    '-I', 'protobuf/ros', '--decode=nav_msgs.Odometry', 'nav_msgs/Odometry.proto',
  ], { input: bytes, encoding: 'utf8' })
  assert.match(decoded, /FrameId: "warehouse"/)
  assert.match(decoded, /ChildFrameId: "apt-01\/base_link"/)
  assert.match(decoded, /Orientation \{/)
  assert.match(decoded, /Covariance: 0/)
})

test('all assembly cells consume one part per delivery and send output along their own conveyors', () => {
  const simulation = new Simulation()
  const parts = new Vector3()
  for (const job of simulation.assembly) {
    const source = simulation.robots.find(robot => robot.assignment.id === job.cell.robot)!
    const dock = stationPose(source.assignment, job.cell.receivingSide)
    assert.ok(Math.hypot(dock.x - job.cell.dock[0], dock.y - job.cell.dock[1]) < 1e-6)
    const infeed = workerMotion(job.cell, cycle.beltSet, parts)
    assert.equal(infeed.finished, true)
    assert.deepEqual([parts.x, -parts.z], [...job.cell.infeed])
    const running = workerMotion(job.cell, cycle.shipped - 0.02, parts)
    assert.equal(running.visible, true)
    assert.equal(running.holding, false)
    assert.ok(Math.abs(parts.x - job.cell.outfeed[0]) < 0.012)
  }
  const received = new Map()
  for (let tick = 0; tick < ticksPerSecond * 600; tick++) {
    const stock = simulation.assembly.map(job => job.materialInTote)
    simulation.step()
    simulation.assembly.forEach((job, index) => {
      assert.ok(job.shipped <= job.delivered)
      if (stock[index] && !job.materialInTote) {
        assert.ok(job.age >= cycle.take && job.age < cycle.take + stepSeconds)
        received.set(job.cell.name, (received.get(job.cell.name) ?? 0) + 1)
      }
    })
  }
  for (const job of simulation.assembly) {
    assert.ok(job.shipped >= 4)
    assert.ok(job.delivered - job.shipped <= 1)
    assert.ok(Math.abs(job.shipped - received.get(job.cell.name)) <= 1)
  }
})

test('four-way shuttles exchange cartons at fixed-height berths and feed the pallet continuously', () => {
  const simulation = new Simulation()
  for (const line of simulation.supply) {
    let previous = line.shuttlePose()
    const directions = new Set<string>()
    let descended = false
    let received = false
    for (let tick = 0; tick < 50 * ticksPerSecond; tick++) {
      line.advance(stepSeconds)
      const pose = line.shuttlePose()
      const dx = pose.x - previous.x
      const dy = pose.y - previous.y
      assert.ok(Math.abs(dx * dy) < 1e-12)
      if (Math.abs(dx) > 0.001) directions.add(dx > 0 ? 'east' : 'west')
      if (Math.abs(dy) > 0.001) directions.add(dy > 0 ? 'north' : 'south')
      if (pose.showCarton && previous.showCarton) {
        assert.ok(Math.hypot(pose.carton.x - previous.carton.x, pose.carton.y - previous.carton.y,
          pose.carton.height - previous.carton.height) < 0.065)
        if (pose.carton.height < previous.carton.height) {
          descended = true
          assert.equal(pose.carton.y, line.aisle.y)
        }
      }
      if (line.stage === 'Pickup ready') {
        received = true
        assert.deepEqual(pose.carton, { x: line.aisle.transferX, y: line.aisle.y, height: 0.30 })
      }
      previous = pose
    }
    assert.equal(directions.size, 4)
    assert.ok(descended && received && line.shelfOccupied)
    assert.equal(previous.x, shuttleGrid.inletX)
  }
})

test('both rack orders pass through the physical handoffs and repeat for a simulated hour', () => {
  const simulation = new Simulation()
  const observed = simulation.supply.map(line => ({ stage: line.stage, batch: line.batch, stocked: line.shelfOccupied, restocked: 0 }))
  for (const line of simulation.supply) {
    const pickup = stationPose(line.apt.assignment, 1)
    const pallet = stationPose(line.apt.assignment, 0)
    const kit = stationPose(line.amr.assignment, 1)
    assert.ok(Math.abs(pickup.x - line.aisle.transferX) < 0.001 && Math.abs(pickup.y - line.aisle.y) < 0.001)
    assert.ok(Math.abs(pallet.x - bridge.palletX) < 0.001 && Math.abs(pallet.y - line.aisle.y) < 0.001)
    assert.ok(Math.abs(kit.x - bridge.kitX) < 0.001 && Math.abs(kit.y - line.aisle.y) < 0.001)
    assert.equal(line.canPickup(line.apt), false)
    assert.equal(line.canPickup(line.amr), false)
  }
  for (let tick = 0; tick < ticksPerSecond * 3600; tick++) {
    simulation.step()
    simulation.supply.forEach((line, index) => {
      const previous = observed[index]
      const apt = bounds(line.apt)
      assert.ok(apt.x - apt.halfX > line.shuttlePose().x + 0.43, 'the APT forks must clear the shuttle grid')
      if (line.stage !== previous.stage) {
        assert.equal(line.stage, supplyStages[(supplyStages.indexOf(previous.stage) + 1) % supplyStages.length])
        if (line.stage === 'Retrieval') assert.equal(line.batch, previous.batch + 1)
        else assert.equal(line.batch, previous.batch)
      }
      if (line.shelfOccupied && !previous.stocked) previous.restocked++
      previous.stage = line.stage
      previous.batch = line.batch
      previous.stocked = line.shelfOccupied
    })
  }
  simulation.supply.forEach((line, index) => {
    assert.ok(line.assembly.shipped >= 35)
    assert.equal(line.batch, line.assembly.shipped + 1)
    assert.ok(observed[index].restocked >= line.assembly.shipped)
  })
})
