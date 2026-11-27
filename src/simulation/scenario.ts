export type RobotKind = 'AMR' | 'APT'
export type Point = readonly [x: number, y: number]
export type Side = 0 | 1

export const facility = { length: 60, width: 40, height: 9 }

export const rackBays = [
  ...Array.from({ length: 11 }, (_, index) => ({ x: -17.3 + index * 3.48, y: 18.03, width: 3.32, index })),
  ...Array.from({ length: 5 }, (_, index) => ({ x: 24.9 + (index % 2) * 3,
    y: 4.3 - Math.floor(index / 2) * 4.4, width: 2.8, index: 20 + index })),
]

export const conveyors = [
  { x: -12.95, y: -4.08, barrierY: -4.85 },
  { x: 12.5, y: -4.35, barrierY: -5.12 },
  { x: 20.1, y: 11.08 },
]

export const assemblyCells = [
  { name: 'Drive assembly', robot: 'AMR-01', receivingSide: 1,
    dock: [0.7, 0.8], pick: [1.39, 0.8], home: [2.05, 1.08], corner: [2.05, -0.79],
    kit: [2.45, -4.64],
    benchFeet: [3.45, -0.79], bench: [3.45, -0.24], benchCenter: [3.45, 0.15],
    beltFeet: [5.86, -0.53], infeed: [5.86, 0.10], outfeed: [9.39, 0.10], beltCenter: [7.52, 0.10] },
  { name: 'Motor assembly', robot: 'AMR-03', receivingSide: 0,
    dock: [5.5, 6.1], pick: [5.5, 5.42], home: [6.4, 5.3], corner: [7.0, 5.23],
    kit: [22.1, 6.1],
    benchFeet: [9.35, 5.22], bench: [9.35, 4.65], benchCenter: [9.35, 4.29],
    beltFeet: [7.18, 4.96], infeed: [7.18, 4.25], outfeed: [3.68, 4.25], beltCenter: [5.53, 4.25] },
  ...([{ name: 'Gearbox assembly', robot: 'AMR-04', y: 9 },
    { name: 'Pump assembly', robot: 'AMR-06', y: 12.8 }] as const).map(({ name, robot, y }) => ({
    name, robot, receivingSide: 0, dock: [-4.5, y], pick: [-4.5, y + 0.69],
    home: [-3.98, y + 0.77], corner: [-3.55, y + 0.73], kit: null,
    benchFeet: [-2.35, y + 0.72], bench: [-2.35, y + 1.27], benchCenter: [-2.35, y + 1.64],
    beltFeet: [0.02, y + 0.99], infeed: [0.02, y + 1.64],
    outfeed: [3.55, y + 1.64], beltCenter: [1.68, y + 1.64],
  } as const)),
] as const

export const manufacturingProps = [
  { model: 'cnc-machine-set', x: -7.45, y: 0.04, halfX: 3.65, halfY: 1.47, yaw: 0 },
  { model: 'cnc-machine-set', x: 8.65, y: -17.88, halfX: 3.65, halfY: 1.47, yaw: Math.PI },
  { model: 'robot-arm', x: 25.5, y: -16.83, halfX: 3.25, halfY: 2.64, yaw: Math.PI },
  { model: 'forklift', x: -24.45, y: -15.42, halfX: 1.9, halfY: 1.93, yaw: -1.02 },
  { model: 'cnc-machine-set', x: 24.7, y: 8.4, halfX: 3.65, halfY: 1.47, yaw: Math.PI },
  { model: 'robot-arm', x: -24.8, y: -5.38, halfX: 2.60, halfY: 2.12, yaw: 0, scale: 0.78 },
  { model: 'tool-chest-bench', x: -12.7, y: -17.76, halfX: 1.58, halfY: 0.76, yaw: Math.PI },
  { model: 'tool-chest-bench', x: 16.5, y: -17.76, halfX: 1.58, halfY: 0.76, yaw: Math.PI },
] as const

export const lineSideCarts = [
  [-14.0, -12.3], [-11.1, -12.3], [11.8, -8.37], [14.5, -8.37],
  [-15.6, -0.02], [-18.2, -0.02], [14.1, 7.95], [16.6, 7.95],
  [-14.2, 10.88], [-17, 10.88], [12.6, 14.52], [15.2, 14.52],
].map(([x, y]) => ({ x, y, halfX: 0.77, halfY: 0.43 }))

export const operatorDesks = [
  { x: -25.4, y: 2.1, halfX: 1.65, halfY: 1.31 },
  { x: 23.2, y: -12.42, halfX: 1.65, halfY: 1.31 },
] as const

export const asrsAisles = [
  { id: 'A', x: -26.05, y: 12.8, length: 6.75, transferX: -22.05, apt: 'APT-06', amr: 'AMR-06', color: '#38bfc3' },
  { id: 'B', x: -26.05, y: 9, length: 6.75, transferX: -22.05, apt: 'APT-07', amr: 'AMR-04', color: '#e1a24d' },
] as const

export const asrsRackRows = [14.7, 10.9, 7.1].map(y => ({ x: -25.35, y, halfX: 3.67, halfY: 0.8 }))
export const bridge = { palletX: -13.31, kitX: -9.1, height: 2.72, postOffset: 0.89 } as const

export const materialStaging = [
  { x: -25.1, y: -9.0, halfX: 2.8, halfY: 1.7, label: 'RAW STOCK' },
  { x: -23.75, y: -1.6, halfX: 3.0, halfY: 1.56, label: 'PARTS SUPPLY' },
  { x: 24.65, y: -8.9, halfX: 2.9, halfY: 1.55, label: 'OUTBOUND' },
  { x: -6.8, y: -8.42, halfX: 2.7, halfY: 0.88, label: 'CASTINGS' },
  { x: 5.1, y: -12.34, halfX: 2.7, halfY: 0.88, label: 'MACHINED PARTS' },
  { x: -7.9, y: 4.35, halfX: 2.7, halfY: 0.65, label: 'LINE-SIDE STOCK' },
] as const

export const fixtures = [
  ...rackBays.map(({ x, y, width }) => ({ x, y, halfX: width / 2 + 0.105, halfY: 0.86 })),
  ...asrsRackRows,
  ...asrsAisles.flatMap(({ y }) => [bridge.palletX, bridge.kitX].flatMap(x =>
    [-1, 1].map(side => ({ x, y: y + bridge.postOffset * side, halfX: 0.17, halfY: 0.14 })))),
  ...manufacturingProps,
  ...operatorDesks,
  ...lineSideCarts,
  ...materialStaging,
  ...assemblyCells.flatMap(({ kit, benchCenter, beltCenter, outfeed }) => [
    ...(kit ? [{ x: kit[0], y: kit[1], halfX: 0.77, halfY: 0.43 }] : []),
    { x: benchCenter[0], y: benchCenter[1], halfX: 1.14, halfY: 0.44 },
    { x: beltCenter[0], y: beltCenter[1], halfX: 2.08, halfY: 0.52 },
    { x: outfeed[0], y: outfeed[1], halfX: 0.55, halfY: 0.56 },
  ]),
  ...conveyors.flatMap(({ x, y, barrierY }) => [
    { x, y, halfX: 2.85, halfY: 0.59 },
    ...(barrierY === undefined ? [] : [{ x, y: barrierY, halfX: 2.75, halfY: 0.13 }]),
  ]),
]

export const profiles = {
  AMR: { length: 1.06, width: 0.8, loadedWidth: 0.98, footprintCenter: 0, loadedSpeed: 1.2, reverseSpeed: 1.12,
    acceleration: 0.9, dockSpeed: 0.54, approach: 0.94, payloadOffset: 0, travelLift: 0.13 },
  APT: { length: 2.45, width: 0.98, loadedWidth: 0.98, footprintCenter: 0.335, loadedSpeed: 1.04, reverseSpeed: 1.0,
    acceleration: 0.66, dockSpeed: 0.55, approach: 1.9, payloadOffset: 0.86, travelLift: 0.24 },
} as const

export interface Track {
  length: number
  pose: (distance: number) => { x: number; y: number; yaw: number }
}

function makeTrack(start: Point, end: Point, bend = 0): Track {
  const dx = end[0] - start[0]
  const dy = end[1] - start[1]
  const span = Math.hypot(dx, dy)
  const heading = Math.atan2(dy, dx)
  const ux = dx / span
  const uy = dy / span
  const sampleCount = 120
  const curve = (t: number) => bend * Math.sin(Math.PI * t) ** 2
  const distances = [0]
  for (let i = 1; i <= sampleCount; i++) {
    distances.push(distances[i - 1] + Math.hypot(
      span / sampleCount, curve(i / sampleCount) - curve((i - 1) / sampleCount),
    ))
  }
  const length = distances[sampleCount]
  return { length, pose(distance) {
    let t: number
    if (distance <= 0) t = distance / span
    else if (distance >= length) t = 1 + (distance - length) / span
    else {
      let lower = 0
      let upper = sampleCount
      while (upper - lower > 1) {
        const middle = (lower + upper) >> 1
        if (distances[middle] <= distance) lower = middle
        else upper = middle
      }
      const fraction = (distance - distances[lower]) / (distances[upper] - distances[lower])
      t = (lower + fraction) / sampleCount
    }
    const lateral = t > 0 && t < 1 ? curve(t) : 0
    const slope = t > 0 && t < 1 ? bend * Math.PI * Math.sin(2 * Math.PI * t) / span : 0
    return {
      x: start[0] + dx * t - uy * lateral,
      y: start[1] + dy * t + ux * lateral,
      yaw: heading + Math.atan(slope),
    }
  } }
}

export interface RobotAssignment {
  id: string
  kind: RobotKind
  track: Track
  startSide: Side
  delay: number
  parked?: boolean
  conflict?: { key: string; min: number; max: number }
}

function job(kind: RobotKind, number: number, start: Point, end: Point, delay = 0,
  startSide: Side = 0, bend = 0): RobotAssignment {
  return { id: kind + '-' + String(number).padStart(2, '0'), kind,
    track: makeTrack(start, end, bend), delay, startSide }
}

export const fleet: readonly RobotAssignment[] = [
  { ...job('APT', 1, [-8.6, -2.2], [7.5, -2.2]), conflict: { key: 'central-crossing', min: 7.25, max: 11.2 } },
  job('APT', 2, [-17, -6.2], [15, -6.2], 2, 1, -0.36),
  job('APT', 3, [-14, -10.3], [18, -10.3], 0, 0, -0.56),
  job('APT', 4, [-17, -14.3], [15, -14.3], 3, 1, 0.55),
  job('APT', 5, [-16, 2.4], [17, 2.4], 1, 0, 0.5),
  job('APT', 6, [-12.45, 12.8], [-21.19, 12.8], 0, 1),
  job('APT', 7, [-12.45, 9], [-21.19, 9], 0, 1),
  { ...job('AMR', 1, [0.7, -4.4], [0.7, 0.8], 0.6), conflict: { key: 'central-crossing', min: 0.75, max: 3.75 } },
  job('AMR', 2, [-20, 6.1], [-5, 6.1], 0, 0, 0.33),
  job('AMR', 3, [5.5, 6.1], [20, 6.1], 4, 1, 0.33),
  job('AMR', 4, [-4.5, 9], [bridge.kitX, 9], 0, 1),
  job('AMR', 5, [5, 9.4], [20.3, 9.4], 0, 0, 0.44),
  job('AMR', 6, [-4.5, 12.8], [bridge.kitX, 12.8], 0, 1),
  job('AMR', 7, [5.2, 12.7], [19.7, 12.7], 0.5, 1, -0.45),
  job('AMR', 8, [-19.3, 16.2], [-5.4, 16.2], 2.2, 1, -0.4),
  job('AMR', 9, [5.75, 16.2], [19.65, 16.2], 1.6, 0, -0.24),
  { ...job('AMR', 10, [24.5, 15], [24.5, 16]), parked: true },
  job('AMR', 11, [-19.5, -16.19], [-8, -16.19], 1.1, 0, 0.21),
  job('AMR', 12, [-4.4, -16.15], [4.29, -16.15], 2, 1, 0.22),
]

export function stationPose(assignment: RobotAssignment, side: Side) {
  const { track, kind } = assignment
  const dock = track.pose(side === 0 ? 0 : track.length)
  const offset = profiles[kind].payloadOffset
  return { x: dock.x + Math.cos(dock.yaw) * offset, y: dock.y + Math.sin(dock.yaw) * offset, yaw: dock.yaw }
}
