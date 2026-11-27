import { create, toJson } from '@bufbuild/protobuf'
import { OdometrySchema } from '../generated/proto/nav_msgs/Odometry_pb.ts'
import { ticksPerSecond, type RobotState, type Simulation } from '../simulation/engine.ts'

export const defaultOdometryHz = 2.5

export function telemetryHeader(frameId: string, elapsedTicks: number, sequence: number, epochMs: number) {
  const milliseconds = epochMs + elapsedTicks * (1000 / ticksPerSecond)
  return {
    Seq: sequence >>> 0,
    Stamp: {
      seconds: BigInt(Math.floor(milliseconds / 1000)),
      nanos: (milliseconds % 1000) * 1_000_000,
    },
    FrameId: frameId,
  }
}

export function baseFrame(robot: RobotState) {
  return robot.assignment.id.toLowerCase() + '/base_link'
}

export function odometryFields(robot: RobotState, elapsedTicks: number, sequence: number, epochMs: number) {
  return {
    Header: telemetryHeader('warehouse', elapsedTicks, sequence, epochMs),
    ChildFrameId: baseFrame(robot),
    Pose: {
      Pose: {
        Position: { X: robot.x, Y: robot.y, Z: 0 },
        Orientation: { X: 0, Y: 0, Z: Math.sin(robot.yaw / 2), W: Math.cos(robot.yaw / 2) },
      },
      Covariance: Array<number>(36).fill(0),
    },
    Twist: {
      Twist: {
        Linear: { X: robot.velocity, Y: robot.lateralVelocity, Z: 0 },
        Angular: { X: 0, Y: 0, Z: robot.yawRate },
      },
      Covariance: Array<number>(36).fill(0),
    },
  }
}

export function makeOdometry(robot: RobotState, elapsedTicks: number, sequence: number, epochMs: number) {
  return create(OdometrySchema, odometryFields(robot, elapsedTicks, sequence, epochMs))
}

export function telemetryInterval(hz: number, stream: 'Odometry' | 'Battery') {
  const interval = ticksPerSecond / hz
  if (!Number.isSafeInteger(interval) || interval < 1) {
    throw new RangeError(stream + ' frequency must be a positive divisor of 50 Hz.')
  }
  return interval
}

export function consoleOdometry(hz: number, epochMs = Date.now(), write = console.log) {
  const interval = telemetryInterval(hz, 'Odometry')
  return (simulation: Simulation) => {
    if (simulation.tick === 0 || simulation.tick % interval !== 0) return
    const sequence = simulation.tick / interval
    const messages = simulation.robots.map(robot => ({
      robotId: robot.assignment.id,
      message: toJson(OdometrySchema, makeOdometry(robot, simulation.tick, sequence, epochMs),
        { useProtoFieldName: true, alwaysEmitImplicit: true }),
    }))
    write('nav_msgs.Odometry', messages)
  }
}
