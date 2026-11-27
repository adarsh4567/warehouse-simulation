import { create, toBinary } from '@bufbuild/protobuf'
import { BatterySchema } from '../generated/proto/seven_robotics_msgs/Battery_pb.ts'
import { OdometrySchema } from '../generated/proto/nav_msgs/Odometry_pb.ts'
import { stepSeconds, type RobotState, type Simulation } from '../simulation/engine.ts'
import { baseFrame, odometryFields, telemetryInterval, telemetryHeader } from './odometry.ts'

export const defaultBatteryHz = 1

export interface TelemetrySample {
  robotId: string
  stream: 'position' | 'battery'
  bytes: Uint8Array
}

const packs = {
  AMR: { cells: 8, capacity: 40, idle: 1, drive: 6, lift: 10, charge: 8 },
  APT: { cells: 16, capacity: 80, idle: 2, drive: 12, lift: 20, charge: 16 },
} as const

export function updateBattery(robot: RobotState, remaining: number, elapsed: number) {
  const pack = packs[robot.assignment.kind]
  const docked = robot.assignment.id === 'AMR-10' && robot.phase === 'parked'
  const lifting = robot.phase === 'lifting' || robot.phase === 'lowering'
  const discharge = lifting ? pack.lift : Math.abs(robot.velocity) > 0.05 ? pack.drive : pack.idle
  const requestedAmps = docked ? remaining < pack.capacity ? -pack.charge : 0 : discharge
  const capacity = Math.max(0, Math.min(pack.capacity, remaining - requestedAmps * elapsed / 3600))
  const amps = capacity === pack.capacity && docked || capacity === 0 && !docked ? 0 : requestedAmps
  const soc = 100 * capacity / pack.capacity
  return {
    Charging: amps < 0,
    CapacityDesigned: pack.capacity,
    CapacityFull: pack.capacity,
    NCells: pack.cells,
    Volts: pack.cells * (3.0 + 0.6 * soc / 100),
    Amps: amps,
    TempC: 23 + Math.abs(amps) * 0.35,
    RemainingTime: amps < 0 ? (pack.capacity - capacity) / -amps : amps > 0 ? capacity / amps : 0,
    RemainingCapacity: capacity,
    SOC: soc,
    SOH: 100,
  }
}

export function sampleTelemetry(simulation: Simulation, positionHz: number, epochMs: number, batteryHz = defaultBatteryHz) {
  const positionInterval = telemetryInterval(positionHz, 'Odometry')
  const batteryInterval = telemetryInterval(batteryHz, 'Battery')
  const units = simulation.robots.map(robot => ({
    robot, remaining: packs[robot.assignment.kind].capacity * 0.8,
  }))
  return (tick: number, send?: (sample: TelemetrySample) => void) => {
    const positionDue = tick % positionInterval === 0
    const batteryDue = tick % batteryInterval === 0
    for (const unit of units) {
      const { robot } = unit
      const robotId = robot.assignment.id
      const battery = updateBattery(robot, unit.remaining, stepSeconds)
      unit.remaining = battery.RemainingCapacity
      if (!send || tick === 0) continue
      if (positionDue) {
        const data = odometryFields(robot, tick, tick / positionInterval, epochMs)
        send({ robotId, stream: 'position', bytes: toBinary(OdometrySchema, create(OdometrySchema, data)) })
      }
      if (batteryDue) {
        const Header = telemetryHeader(baseFrame(robot), tick, tick / batteryInterval, epochMs)
        send({ robotId, stream: 'battery', bytes: toBinary(BatterySchema, create(BatterySchema, { Header, ...battery })) })
      }
    }
  }
}
