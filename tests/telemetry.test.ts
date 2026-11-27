import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { fromBinary } from '@bufbuild/protobuf'
import { BatterySchema } from '../src/generated/proto/telemetry/Battery_pb.ts'
import { OdometrySchema } from '../src/generated/proto/telemetry/Odometry_pb.ts'
import { Simulation } from '../src/simulation/engine.ts'
import { sampleTelemetry, updateBattery, type TelemetrySample } from '../src/telemetry/publish.ts'

test('each AMR and APT produces both binary streams at their scheduled rates', () => {
  const simulation = new Simulation()
  const samples: TelemetrySample[] = []
  const tick = sampleTelemetry(simulation, 2.5, Date.UTC(2026, 0, 1))
  for (let i = 0; i < 100; i++) {
    simulation.step()
    tick(simulation.tick, sample => samples.push(sample))
  }
  assert.equal(new Set(samples.map(sample => sample.robotId + '/' + sample.stream)).size, 38)
  assert.equal(samples.filter(sample => sample.stream === 'position').length, 19 * 5)
  assert.equal(samples.filter(sample => sample.stream === 'battery').length, 19 * 2)

  const position = samples.find(sample => sample.robotId === 'APT-01' && sample.stream === 'position')!
  const odometry = fromBinary(OdometrySchema, position.bytes)
  assert.equal(odometry.ChildFrameId, 'apt-01/base_link')
  assert.equal(odometry.Header?.FrameId, 'warehouse')
  assert.equal(odometry.Header?.Seq, 1)
  assert.equal(odometry.Header?.Stamp?.nanos, 400_000_000)
  assert.equal(odometry.Pose?.Covariance.length, 36)
  assert.equal(odometry.Twist?.Covariance.length, 36)
  assert.match(execFileSync('protoc', ['-I', 'protobuf/ros', '--decode=combined_odom.Odometry', 'telemetry/Odometry.proto'],
    { input: position.bytes, encoding: 'utf8' }), /ChildFrameId: "apt-01\/base_link"/)

  const battery = samples.find(sample => sample.robotId === 'AMR-10' && sample.stream === 'battery')!
  const parked = fromBinary(BatterySchema, battery.bytes)
  assert.equal(parked.Header?.Seq, 1)
  assert.equal(parked.Header?.Stamp?.seconds, 1767225601n)
  assert.equal(parked.Header?.FrameId, 'amr-10/base_link')
  assert.ok(parked.Charging && parked.Amps < 0 && parked.SOC > 80)
  assert.match(execFileSync('protoc', ['-I', 'protobuf/ros', '--decode=Battery', 'telemetry/Battery.proto'],
    { input: battery.bytes, encoding: 'utf8' }), /Charging: true/)
})

test('battery integrates load and charge while offline and clamps to pack capacity', () => {
  const simulation = new Simulation()
  const parked = simulation.robots.find(robot => robot.assignment.id === 'AMR-10')!
  const active = simulation.robots[0]
  assert.ok(updateBattery(active, 64, 3600).RemainingCapacity < 64)
  assert.equal(updateBattery(active, 0.1, 3600).RemainingCapacity, 0)
  const full = updateBattery(parked, 39, 3600)
  assert.equal(full.SOC, 100)
  assert.equal(full.RemainingCapacity, full.CapacityFull)
  assert.equal(full.Charging, false)
  assert.equal(full.Amps, 0)

  const tick = sampleTelemetry(simulation, 2.5, 0)
  for (let n = 1; n < 100; n++) tick(n)
  tick(100, sample => {
    if (sample.robotId !== active.assignment.id || sample.stream !== 'battery') return
    const battery = fromBinary(BatterySchema, sample.bytes)
    assert.equal(battery.Header?.Seq, 2)
    assert.ok(battery.SOC < 80)
  })
})
