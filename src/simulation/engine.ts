import { asrsAisles, assemblyCells, fleet, profiles, type RobotAssignment, type Side } from './scenario.ts'
import { AssemblyJob, cycle } from './production.ts'
import { SupplyLine } from './supply.ts'
import { validateTask, type RobotTask, type TaskResult, type TaskRoute } from './tasks.ts'

export const ticksPerSecond = 50
export const stepSeconds = 1 / ticksPerSecond
export type RobotPhase = 'parked' | 'waiting' | 'pickup-approach' | 'lifting' |
  'pickup-clear' | 'transit' | 'drop-approach' | 'lowering' | 'drop-clear'

export interface RobotState {
  assignment: RobotAssignment
  phase: RobotPhase
  side: Side
  distance: number
  speed: number
  x: number
  y: number
  yaw: number
  previousX: number
  previousY: number
  previousYaw: number
  previousLift: number
  lift: number
  velocity: number
  lateralVelocity: number
  yawRate: number
  elapsed: number
  carrying: boolean
  payloadSide: Side
  deliveries: number
}

const otherSide = (side: Side): Side => side === 0 ? 1 : 0
const liftDuration = 1.65
const lowerDuration = 1.5
const standbyIds = new Set(['AMR-02', 'APT-01'])
const ease = (t: number) => t * t * (3 - 2 * t)
const unclippedAngle = (value: number) => Math.atan2(Math.sin(value), Math.cos(value))

interface ActiveTask extends TaskRoute {
  waypoint: number
  started: boolean
  emit: (result: TaskResult) => void
}

function dockDistance(robot: RobotState, side: Side) {
  return side === 0 ? 0 : robot.assignment.track.length
}

function preDockDistance(robot: RobotState, side: Side) {
  return dockDistance(robot, side) - profiles[robot.assignment.kind].approach
}

export class Simulation {
  tick = 0
  readonly taskMode: boolean
  readonly robots: RobotState[]
  readonly assembly: readonly AssemblyJob[]
  readonly supply: readonly SupplyLine[]
  private readonly productionSources: readonly { robot: RobotState; job: AssemblyJob }[]
  private readonly supplyByRobot = new Map<RobotState, SupplyLine>()
  private readonly reservations = new Map<string, { owner: RobotState; entered: boolean }>()
  private readonly activeTasks = new Map<RobotState, ActiveTask>()
  private readonly taskResults = new Map<string, TaskResult>()

  constructor(assignments: readonly RobotAssignment[] = fleet, taskMode = false) {
    this.taskMode = taskMode
    this.robots = assignments.map(assignment => {
      const { track, startSide: side, kind } = assignment
      const distance = (side === 0 ? 0 : track.length) - (assignment.parked ? 0 : profiles[kind].approach)
      const { x, y, yaw } = track.pose(distance)
      return {
        assignment, phase: assignment.parked ? 'parked' : 'waiting', side, distance,
        speed: 0, x, y, yaw, previousX: x, previousY: y, previousYaw: yaw, previousLift: 0,
        lift: 0, velocity: 0, lateralVelocity: 0, yawRate: 0, elapsed: 0, carrying: false,
        payloadSide: side, deliveries: 0,
      }
    })
    this.productionSources = assemblyCells.flatMap((cell, index) => {
      const robot = this.robots.find(candidate => candidate.assignment.id === cell.robot)
      const chained = cell.kit === null
      return robot ? [{ robot, job: new AssemblyJob(cell, chained ? cycle.shipped : index === 0 ? 11.4 : 15.25, !chained) }] : []
    })
    this.assembly = this.productionSources.map(({ job }) => job)
    this.supply = asrsAisles.flatMap((aisle, index) => {
      const source = this.productionSources.find(({ robot }) => robot.assignment.id === aisle.amr)
      const apt = this.robots.find(robot => robot.assignment.id === aisle.apt)
      if (!source || !apt) return []
      const line = new SupplyLine(aisle, apt, source.robot, source.job, index * 7.6)
      this.supplyByRobot.set(apt, line)
      this.supplyByRobot.set(source.robot, line)
      return [line]
    })
  }

  hasFleetTask(robot: RobotState) {
    return this.activeTasks.has(robot)
  }

  dispatchTask(task: RobotTask, emit: (result: TaskResult) => void) {
    const previous = this.taskResults.get(task.taskId)
    if (previous) {
      emit(previous.robotId === task.robotId ? previous :
        { robotId: task.robotId, taskId: task.taskId, status: 'rejected', reason: 'Task ID belongs to another robot.' })
      return
    }
    const active = [...this.activeTasks.values()].find(entry => entry.task.taskId === task.taskId)
    if (active) {
      if (active.task.robotId === task.robotId) {
        active.emit = emit
        this.reportTask(active, active.started ? 'started' : 'accepted')
      } else {
        emit({ robotId: task.robotId, taskId: task.taskId, status: 'rejected', reason: 'Task ID belongs to another robot.' })
      }
      return
    }
    const robot = this.robots.find(candidate => candidate.assignment.id === task.robotId)
    try {
      if (!this.taskMode) throw new Error('Open the warehouse in task mode.')
      if (!robot) throw new Error('Unknown robot.')
      if (this.activeTasks.has(robot)) throw new Error('Robot is busy.')
      const route = validateTask(task)
      const entry = { ...route, emit, started: false, waypoint: route.pickup === undefined ? 0 : 1 }
      this.activeTasks.set(robot, entry)
      this.reportTask(entry, 'accepted')
      return robot
    } catch (error) {
      const result = { robotId: task.robotId, taskId: task.taskId, status: 'rejected' as const,
        reason: error instanceof Error ? error.message : 'Invalid task.' }
      this.taskResults.set(task.taskId, result)
      emit(result)
    }
  }

  private reportTask(entry: ActiveTask, status: TaskResult['status'], pose?: TaskResult['pose']) {
    const { taskId, robotId } = entry.task
    const result = { robotId, taskId, status, ...(pose && { pose }) }
    if (status === 'completed') this.taskResults.set(taskId, result)
    entry.emit(result)
  }

  private advanceTask(robot: RobotState, entry: ActiveTask) {
    if (!entry.started) {
      // Finish the in-progress delivery and clear its dock before the fleet takes over.
      // A regular delivery also stages the load if the new task starts at the other dock.
      if ((robot.phase !== 'waiting' && robot.phase !== 'parked') ||
        (entry.pickup !== undefined && entry.pickup !== robot.payloadSide)) {
        this.advance(robot)
        return
      }
      if (entry.pickup !== undefined) {
        robot.side = entry.pickup
        if (this.supplyByRobot.get(robot)?.canPickup(robot) === false) return
        robot.phase = 'pickup-approach'
      } else {
        robot.phase = 'transit'
      }
      robot.elapsed = 0
      entry.started = true
      this.reportTask(entry, 'started')
    }
    if (entry.pickup === undefined) {
      if (!this.travel(robot, entry.distances[entry.waypoint], profiles[robot.assignment.kind].loadedSpeed)) return
      entry.waypoint++
      if (entry.waypoint < entry.distances.length) return
      robot.phase = robot.assignment.parked && robot.distance < 0.001 ? 'parked' : 'waiting'
    } else {
      this.advance(robot, entry)
      if (robot.phase !== 'waiting') return
    }
    this.activeTasks.delete(robot)
    this.reportTask(entry, 'completed', robot.assignment.track.pose(robot.distance))
  }

  step() {
    this.tick++
    for (const robot of this.robots) {
      robot.previousX = robot.x
      robot.previousY = robot.y
      robot.previousYaw = robot.yaw
      robot.previousLift = robot.lift
      robot.elapsed += stepSeconds
      const fleetTask = this.activeTasks.get(robot)
      if (fleetTask) this.advanceTask(robot, fleetTask)
      else if (!this.taskMode || !standbyIds.has(robot.assignment.id)) this.advance(robot)
      const { x, y, yaw } = robot.assignment.track.pose(robot.distance)
      robot.x = x
      robot.y = y
      robot.yaw = yaw
      const dx = (x - robot.previousX) / stepSeconds
      const dy = (y - robot.previousY) / stepSeconds
      robot.velocity = dx * Math.cos(yaw) + dy * Math.sin(yaw)
      robot.lateralVelocity = -dx * Math.sin(yaw) + dy * Math.cos(yaw)
      robot.yawRate = unclippedAngle(yaw - robot.previousYaw) / stepSeconds
      this.updateReservation(robot)
    }
    for (const { robot, job } of this.productionSources) job.advance(robot, stepSeconds)
    for (const line of this.supply) line.advance(stepSeconds)
  }

  private advance(robot: RobotState, task?: ActiveTask) {
    const profile = profiles[robot.assignment.kind]
    const destination = otherSide(robot.side)
    const change = (phase: RobotPhase) => {
      robot.phase = phase
      robot.elapsed = 0
    }
    switch (robot.phase) {
      case 'parked':
        return
      case 'waiting':
        if (robot.elapsed >= (robot.deliveries === 0 ? robot.assignment.delay : 0.9)
          && (this.supplyByRobot.get(robot)?.canPickup(robot) ?? true)) change('pickup-approach')
        return
      case 'pickup-approach':
        if (this.travel(robot, dockDistance(robot, robot.side), profile.dockSpeed)) change('lifting')
        return
      case 'lifting': {
        const progress = Math.min(1, robot.elapsed / liftDuration)
        robot.carrying = true
        robot.lift = profile.travelLift * ease(progress)
        if (progress === 1) change('pickup-clear')
        return
      }
      case 'pickup-clear':
        if (this.travelLoaded(robot, preDockDistance(robot, robot.side), profile.dockSpeed, task)) change('transit')
        return
      case 'transit':
        if (this.travelLoaded(robot, preDockDistance(robot, destination), profile.loadedSpeed, task)) change('drop-approach')
        return
      case 'drop-approach':
        if (this.travelLoaded(robot, dockDistance(robot, destination), profile.dockSpeed, task)) change('lowering')
        return
      case 'lowering': {
        const progress = Math.min(1, robot.elapsed / lowerDuration)
        robot.lift = profile.travelLift * (1 - ease(progress))
        if (progress === 1) {
          robot.payloadSide = destination
          robot.carrying = false
          robot.deliveries++
          robot.side = destination
          change('drop-clear')
        }
        return
      }
      case 'drop-clear':
        if (this.travel(robot, preDockDistance(robot, robot.side), profile.dockSpeed)) change('waiting')
    }
  }

  private travelLoaded(robot: RobotState, target: number, speed: number, task?: ActiveTask) {
    if (task && task.waypoint < task.distances.length - 1) {
      const next = task.distances[task.waypoint]
      if (next >= Math.min(robot.distance, target) && next <= Math.max(robot.distance, target)) {
        if (!this.travel(robot, next, speed)) return false
        task.waypoint++
        return next === target
      }
    }
    return this.travel(robot, target, speed)
  }

  private travel(robot: RobotState, target: number, limit: number) {
    const protectedTarget = this.reserve(robot, target)
    const remaining = protectedTarget - robot.distance
    const direction = Math.sign(remaining)
    const profile = profiles[robot.assignment.kind]
    const speedLimit = direction < 0 ? Math.min(limit, profile.reverseSpeed) : limit
    const brakeLimit = Math.sqrt(2 * profile.acceleration * Math.abs(remaining))
    const targetSpeed = Math.min(speedLimit, brakeLimit)
    const delta = profile.acceleration * stepSeconds
    const nextSpeed = Math.max(robot.speed - delta, Math.min(robot.speed + delta, targetSpeed))
    const advance = (robot.speed + nextSpeed) * stepSeconds / 2
    if (Math.abs(remaining) <= Math.max(advance, 1e-8)) {
      robot.distance = protectedTarget
      robot.speed = 0
      return protectedTarget === target
    }
    robot.distance += direction * advance
    robot.speed = nextSpeed
    return false
  }

  private reserve(robot: RobotState, target: number) {
    const conflict = robot.assignment.conflict
    if (!conflict) return target
    const { key, min, max } = conflict
    const { distance } = robot
    const eastbound = distance < min && target >= min
    const westbound = distance > max && target <= max
    if (!eastbound && !westbound) return target
    const stop = eastbound ? min - 0.12 : max + 0.12
    if (Math.abs(distance - stop) > 2.3) return target
    const reservation = this.reservations.get(key)
    if (reservation?.owner === robot) return target
    if (reservation) return stop
    this.reservations.set(key, { owner: robot, entered: false })
    return target
  }

  private updateReservation(robot: RobotState) {
    const conflict = robot.assignment.conflict
    if (!conflict) return
    const reservation = this.reservations.get(conflict.key)
    if (reservation?.owner !== robot) return
    const inside = robot.distance >= conflict.min && robot.distance <= conflict.max
    if (inside) reservation.entered = true
    else if (reservation.entered) this.reservations.delete(conflict.key)
  }
}
