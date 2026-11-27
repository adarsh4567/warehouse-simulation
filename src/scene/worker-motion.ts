import { MathUtils, Vector3 } from 'three'
import { cycle, type AssemblyCell } from '../simulation/production.ts'
import { type Point } from '../simulation/scenario.ts'

export const totePartHeight = 0.53
const benchPartHeight = 1.055
const beltPartHeight = 0.96
const handHeight = 1.09

const direction = (from: Point, to: Point) => Math.atan2(to[0] - from[0], from[1] - to[1])
const blendAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t
const smooth = (a: number, b: number, time: number) => MathUtils.smoothstep(time, a, b)

export function workerMotion(cell: AssemblyCell, age: number, piece: Vector3) {
  let x: number = cell.home[0]
  let y: number = cell.home[1]
  let heading = direction(cell.home, cell.dock)
  let walking = false
  let reach = 0
  let crouch = 0
  let holding = false
  let finished = false
  let visible = false

  function at(point: Point, facing: Point) {
    x = point[0]
    y = point[1]
    heading = direction(point, facing)
  }

  function walk(from: Point, to: Point, facing: Point, start: number, end: number, departure = facing) {
    const amount = MathUtils.clamp((age - start) / (end - start), 0, 1)
    x = MathUtils.lerp(from[0], to[0], amount)
    y = MathUtils.lerp(from[1], to[1], amount)
    const travel = direction(from, to)
    heading = amount < 0.24
      ? blendAngle(direction(from, departure), travel, amount / 0.24)
      : blendAngle(travel, direction(to, facing), smooth(0.78, 1, amount))
    walking = true
  }

  function point(where: Point, height: number) {
    piece.set(where[0], height, -where[1])
  }

  function carry() {
    piece.set(x + Math.sin(heading) * 0.49, handHeight, -y + Math.cos(heading) * 0.49)
  }

  const t = cycle
  if (age < t.dockReach) {
    walk(cell.home, cell.pick, cell.dock, 0, t.dockReach)
  } else if (age < t.lift) {
    at(cell.pick, cell.dock)
    crouch = smooth(t.dockReach, t.take, age) * (1 - smooth(t.take, t.lift, age))
    reach = smooth(t.dockReach, t.take, age)
    holding = visible = age >= t.take
    carry()
    const up = smooth(t.take, t.lift, age)
    piece.set(MathUtils.lerp(cell.dock[0], piece.x, up), MathUtils.lerp(totePartHeight, piece.y, up),
      MathUtils.lerp(-cell.dock[1], piece.z, up))
  } else if (age < t.benchArrival) {
    if (age < t.corner) walk(cell.pick, cell.corner, cell.benchFeet, t.lift, t.corner, cell.dock)
    else walk(cell.corner, cell.benchFeet, cell.bench, t.corner, t.benchArrival, cell.benchFeet)
    holding = visible = true
    carry()
  } else if (age < t.benchSet) {
    at(cell.benchFeet, cell.bench)
    holding = visible = true
    carry()
    const down = smooth(t.benchArrival, t.benchSet, age)
    piece.set(MathUtils.lerp(piece.x, cell.bench[0], down), MathUtils.lerp(piece.y, benchPartHeight, down),
      MathUtils.lerp(piece.z, -cell.bench[1], down))
  } else if (age < t.assembled) {
    at(cell.benchFeet, cell.bench)
    point(cell.bench, benchPartHeight)
    reach = 0.7 + 0.23 * Math.sin(age * 7)
    visible = true
  } else if (age < t.benchLift) {
    at(cell.benchFeet, cell.bench)
    holding = visible = finished = true
    carry()
    const up = smooth(t.assembled, t.benchLift, age)
    piece.set(MathUtils.lerp(cell.bench[0], piece.x, up), MathUtils.lerp(benchPartHeight, piece.y, up),
      MathUtils.lerp(-cell.bench[1], piece.z, up))
  } else if (age < t.beltArrival) {
    walk(cell.benchFeet, cell.beltFeet, cell.infeed, t.benchLift, t.beltArrival, cell.bench)
    holding = visible = finished = true
    carry()
  } else if (age < t.beltSet) {
    at(cell.beltFeet, cell.infeed)
    holding = visible = finished = true
    carry()
    const down = smooth(t.beltArrival, t.beltSet, age)
    piece.set(MathUtils.lerp(piece.x, cell.infeed[0], down), MathUtils.lerp(piece.y, beltPartHeight, down),
      MathUtils.lerp(piece.z, -cell.infeed[1], down))
  } else if (age < t.shipped) {
    const amount = MathUtils.clamp((age - t.beltSet) / (t.shipped - t.beltSet), 0, 1)
    piece.set(MathUtils.lerp(cell.infeed[0], cell.outfeed[0], amount), beltPartHeight, -cell.infeed[1])
    finished = visible = true
    if (age < t.beltClear) at(cell.beltFeet, cell.infeed)
    else if (age < 16.35) walk(cell.beltFeet, cell.corner, cell.home, t.beltClear, 16.35, cell.infeed)
    else if (age < t.workerHome) walk(cell.corner, cell.home, cell.dock, 16.35, t.workerHome, cell.home)
  }
  return { x, y, heading, walking, reach, crouch, holding, finished, visible }
}
