import { type RobotState } from './engine.ts'
import { cycle, type AssemblyJob } from './production.ts'
import { asrsAisles, bridge } from './scenario.ts'

export const supplyStages = ['Retrieval', 'Pickup ready', 'APT transport', 'Transfer lift',
  'Kit ready', 'AMR transport', 'Assembly'] as const
export type SupplyStage = typeof supplyStages[number]
export type Aisle = typeof asrsAisles[number]

export const shuttleGrid = {
  inletX: -28.58, magazineX: -29.39, slotX: [-25.35, -23.36, -27.68],
  railHeight: 1.65, loadHeight: 2.09, lane: 0.81, berth: 1.60, bin: 2.33, outletRun: 1.05,
} as const
const palletHeight = 0.30
const toteHeight = 0.585
const pickupTime = 4
const releaseTime = 19.5
const replacementTime = 24
const parkTime = 31
const transferTime = 7.3

function blend(a: number, b: number, elapsed: number, duration: number) {
  const t = Math.max(0, Math.min(1, elapsed / duration))
  return a + (b - a) * t * t * (3 - 2 * t)
}

export class SupplyLine {
  readonly aisle: Aisle
  readonly apt: RobotState
  readonly amr: RobotState
  readonly assembly: AssemblyJob
  stage: SupplyStage = 'Retrieval'
  batch = 1
  age: number
  private shuttleTime: number
  private shipped = 0
  private aptDrops = 0
  private amrDrops = 0

  constructor(aisle: Aisle, apt: RobotState, amr: RobotState, assembly: AssemblyJob, delay: number) {
    this.aisle = aisle
    this.apt = apt
    this.amr = amr
    this.assembly = assembly
    this.age = this.shuttleTime = -delay
  }

  get slot() { return (this.batch - 1) % shuttleGrid.slotX.length }
  get rackSide() { return this.aisle.id === 'A' ? 1 : -1 }
  get shelfOccupied() { return this.shuttleTime < pickupTime || this.shuttleTime >= replacementTime }
  get shuttleActive() { return this.shuttleTime >= 0 && this.shuttleTime < parkTime }

  canPickup(robot: RobotState) {
    if (robot === this.apt) {
      return robot.side === 1 ? this.stage === 'Pickup ready'
        : this.stage !== 'Transfer lift' || this.age >= 2.25
    }
    return robot.side === 1 ? this.stage === 'Kit ready' : this.assembly.age >= cycle.take
  }

  private enter(stage: SupplyStage) {
    this.stage = stage
    this.age = 0
  }

  advance(dt: number) {
    this.age += dt
    this.shuttleTime = Math.min(parkTime, this.shuttleTime + dt)
    switch (this.stage) {
      case 'Retrieval':
        if (this.shuttleTime >= releaseTime) this.enter('Pickup ready')
        break
      case 'Pickup ready':
        if (this.apt.carrying && this.apt.side === 1) this.enter('APT transport')
        break
      case 'APT transport':
        if (this.apt.deliveries > this.aptDrops && this.apt.payloadSide === 0) this.enter('Transfer lift')
        break
      case 'Transfer lift':
        if (this.age >= transferTime) this.enter('Kit ready')
        break
      case 'Kit ready':
        if (this.amr.carrying && this.amr.side === 1) this.enter('AMR transport')
        break
      case 'AMR transport':
        if (this.amr.deliveries > this.amrDrops && this.amr.payloadSide === 0) this.enter('Assembly')
        break
      case 'Assembly':
        if (this.assembly.shipped > this.shipped) {
          this.shipped = this.assembly.shipped
          this.batch++
          this.shuttleTime = 0
          this.enter('Retrieval')
        }
        break
    }
    this.aptDrops = this.apt.deliveries
    this.amrDrops = this.amr.deliveries
  }

  shuttlePose() {
    const t = this.shuttleTime
    const g = shuttleGrid
    const slotX = g.slotX[this.slot]
    // Both wheel sets retain the same heading. Only one travel axis changes at a time.
    const travel = (from: number, to: number, start: number, end: number) =>
      blend(from, to, t - start, end - start)
    const x = t < 7 ? travel(g.inletX, slotX, 0, 2.8)
      : t < 18 ? travel(slotX, g.inletX, 7, 11)
      : t < 26 ? travel(g.inletX, slotX, 18, 21.5) : travel(slotX, g.inletX, 26, parkTime)
    const cross = t < 5.5 ? travel(g.lane, g.berth, 2.8, pickupTime)
      : t < 21.5 ? travel(g.berth, g.lane, 5.5, 7)
      : t < replacementTime ? travel(g.lane, g.berth, 21.5, 22.8)
      : travel(g.berth, g.lane, replacementTime, 26)
    const worldY = (offset: number) => this.aisle.y + this.rackSide * offset
    const y = worldY(cross)
    // The deck rollers exchange cartons sideways with the shelf and the fixed incline.
    const carton = t < 5.5 ? { x: slotX, y: worldY(travel(g.bin, g.berth, pickupTime, 5.5)), height: g.loadHeight }
      : t < 11 ? { x, y, height: g.loadHeight }
      : t < 12.5 ? { x: g.inletX, y: worldY(travel(g.lane, 0, 11, 12.5)), height: g.loadHeight }
      : t < 18 ? { x: travel(g.inletX, this.aisle.transferX - g.outletRun, 12.5, 18), y: this.aisle.y,
          height: travel(g.loadHeight, palletHeight, 12.5, 18) }
      : { x: travel(this.aisle.transferX - g.outletRun, this.aisle.transferX, 18, releaseTime),
          y: this.aisle.y, height: palletHeight }
    const refill = t < 18 ? { x: travel(g.magazineX, g.inletX, 16.5, 18), y: worldY(g.lane) }
      : { x, y: t < 22.8 ? y : worldY(travel(g.berth, g.bin, 22.8, replacementTime)) }
    return { x, y, carton, refill, showCarton: t >= pickupTime, showRefill: t < replacementTime }
  }

  transferPose() {
    if (this.stage === 'Kit ready') {
      return { x: blend(bridge.kitX, bridge.palletX, this.age, 2.4), height: bridge.height }
    }
    const time = this.stage === 'Transfer lift' ? this.age : 0
    const head = time < 2.25 ? blend(palletHeight, bridge.height, time - 0.65, 1.6)
      : time < 5.2 ? bridge.height : blend(bridge.height, toteHeight, time - 5.2, 1.65)
    return { x: blend(bridge.palletX, bridge.kitX, time - 2.25, 2.95), height: head }
  }
}
