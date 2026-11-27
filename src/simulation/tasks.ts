import { facility, fleet, profiles, type RobotAssignment, type Side } from './scenario.ts'

export interface TaskPoint { x: number; y: number }
export interface RobotTask {
  version: 1
  taskId: string
  robotId: string
  type: 'move' | 'pick_and_drop'
  path: TaskPoint[]
}

export interface TaskResult {
  taskId: string
  robotId: string
  status: 'accepted' | 'started' | 'completed' | 'rejected'
  pose?: TaskPoint & { yaw: number }
  reason?: string
}

export interface TaskRoute { task: RobotTask; distances: number[]; pickup?: Side }

// The pre-dock position is part of each lane, including when a robot reverses.
export function laneStart(assignment: RobotAssignment) {
  return assignment.parked ? 0 : -profiles[assignment.kind].approach
}

function nearestDistance(point: TaskPoint, track: RobotAssignment['track'], min: number) {
  const count = Math.ceil((track.length - min) / 0.02)
  let nearest = min
  let errorSquared = Infinity
  for (let i = 0; i <= count; i++) {
    const distance = min + (track.length - min) * i / count
    const pose = track.pose(distance)
    const error = (point.x - pose.x) ** 2 + (point.y - pose.y) ** 2
    if (error < errorSquared) {
      nearest = distance
      errorSquared = error
    }
  }
  // Refine the sampled distance so rounding does not consume the lane tolerance.
  let left = Math.max(min, nearest - 0.02)
  let right = Math.min(track.length, nearest + 0.02)
  const error = (d: number) => {
    const pose = track.pose(d)
    return (point.x - pose.x) ** 2 + (point.y - pose.y) ** 2
  }
  for (let i = 0; i < 14; i++) {
    const a = (left * 2 + right) / 3
    const b = (left + right * 2) / 3
    if (error(a) <= error(b)) right = b
    else left = a
  }
  return (left + right) / 2
}

export function validateTask(value: unknown): TaskRoute {
  if (!value || typeof value !== 'object') throw new Error('Expected a task object.')
  const { version, taskId, robotId, type, path } = value as Partial<RobotTask>
  if (version !== 1 || typeof taskId !== 'string' || !/^[a-zA-Z0-9._-]{1,80}$/.test(taskId))
    throw new Error('Expected version 1 and a valid task ID.')
  const assignment = fleet.find(robot => robot.id === robotId)
  if (!assignment || !robotId) throw new Error('Unknown robot ID.')
  if (type !== 'move' && type !== 'pick_and_drop') throw new Error('Unknown task type.')
  const pickupTask = type === 'pick_and_drop'
  if (pickupTask && assignment.parked) throw new Error('This parked robot has a move-only lane.')
  if (!Array.isArray(path) || path.length < (pickupTask ? 2 : 1) || path.length > 64)
    throw new Error('The path must have the required endpoints and no more than 64 waypoints.')
  const { track, conflict } = assignment
  const points = path.map((point, index) => {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y) ||
      Math.abs(point.x) > facility.length / 2 || Math.abs(point.y) > facility.width / 2)
      throw new Error('Invalid waypoint ' + (index + 1) + '.')
    return { x: point.x, y: point.y }
  })
  const distances = points.map((point, index) => {
    const distance = nearestDistance(point, track, laneStart(assignment))
    const pose = track.pose(distance)
    if (Math.hypot(pose.x - point.x, pose.y - point.y) > 0.050001)
      throw new Error('Waypoint ' + (index + 1) + ' is outside the robot lane.')
    return distance
  })
  const task: RobotTask = { version, taskId, robotId, type, path: points }
  if (!pickupTask) {
    const end = distances[distances.length - 1]
    if (conflict && end >= conflict.min - 0.12 && end <= conflict.max + 0.12)
      throw new Error('A move cannot end inside a reserved crossing.')
    return { task, distances }
  }
  const pickup: Side = distances[0] <= track.length / 2 ? 0 : 1
  const start = pickup === 0 ? 0 : track.length
  const end = pickup === 0 ? track.length : 0
  const atDock = (point: TaskPoint, distance: number) => {
    const pose = track.pose(distance)
    return Math.hypot(point.x - pose.x, point.y - pose.y) <= 0.05
  }
  if (!atDock(points[0], start) || !atDock(points[points.length - 1], end))
    throw new Error('Pickup and drop must be at opposite docks on this lane.')
  distances[0] = start
  distances[distances.length - 1] = end
  for (let i = 1; i < distances.length; i++) {
    if ((distances[i] - distances[i - 1]) * (pickup === 0 ? 1 : -1) <= 0.001)
      throw new Error('Waypoint ' + (i + 1) + ' reverses or repeats on the loaded route.')
  }
  return { task, distances, pickup }
}
