import { assemblyCells } from './scenario.ts'
import { type RobotState } from './engine.ts'

export type AssemblyCell = typeof assemblyCells[number]

export const cycle = {
  dockReach: 1.1,
  take: 1.9,
  lift: 2.65,
  corner: 4.25,
  benchArrival: 6.25,
  benchSet: 7.15,
  assembled: 10.15,
  benchLift: 11,
  beltArrival: 13.15,
  beltSet: 14,
  beltClear: 14.65,
  workerHome: 17.25,
  shipped: 21.4,
} as const

export class AssemblyJob {
  readonly cell: AssemblyCell
  materialInTote = true
  delivered = 0
  shipped = 0
  age: number
  private pending = 0
  private consumed = true
  private warmStart: boolean
  private lastDelivery = 0

  constructor(cell: AssemblyCell, initialAge: number, stocked = true) {
    this.cell = cell
    this.age = initialAge
    this.warmStart = initialAge < cycle.shipped
    this.materialInTote = stocked
  }

  advance(robot: RobotState, dt: number) {
    if (robot.deliveries > this.lastDelivery) {
      this.lastDelivery = robot.deliveries
      if (robot.payloadSide === this.cell.receivingSide) {
        this.pending++
        this.delivered++
      }
    }
    if (robot.phase === 'lifting' && robot.side !== this.cell.receivingSide) this.materialInTote = true

    if (this.age < cycle.shipped) {
      this.age = Math.min(this.age + dt, cycle.shipped)
      if (!this.consumed && this.age >= cycle.take) {
        this.materialInTote = false
        this.consumed = true
      }
      if (this.age === cycle.shipped) {
        if (!this.warmStart) this.shipped++
        this.warmStart = false
      }
    } else if (this.pending > 0) {
      this.pending--
      this.age = 0
      this.consumed = false
    }
  }
}
