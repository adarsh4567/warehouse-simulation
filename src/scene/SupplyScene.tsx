import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { MathUtils, type Group } from 'three'
import { type RobotState, type Simulation } from '../simulation/engine.ts'
import { bridge, profiles } from '../simulation/scenario.ts'
import { shuttleGrid, type SupplyLine } from '../simulation/supply.ts'
import { cycle } from '../simulation/production.ts'
import { StatusSignal } from './StatusSignal.tsx'
import { type ClockView } from './WarehouseScene.tsx'

function Block({ at, size, color, metal = 0.21 }: {
  at: [number, number, number]
  size: [number, number, number]
  color: string
  metal?: number
}) {
  return <mesh position={at} castShadow receiveShadow>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} metalness={metal} roughness={0.54} />
  </mesh>
}

function Carton({ color }: { color: string }) {
  return <group>
    <Block at={[0, 0, 0]} size={[0.52, 0.31, 0.46]} color="#c6a576" metal={0} />
    <Block at={[0, 0.157, 0]} size={[0.105, 0.005, 0.46]} color={color} metal={0} />
    <Block at={[0, 0, 0.232]} size={[0.105, 0.31, 0.006]} color={color} metal={0} />
    <Block at={[0, 0, -0.232]} size={[0.105, 0.31, 0.006]} color={color} metal={0} />
    <Block at={[0.19, 0.048, 0.234]} size={[0.10, 0.078, 0.005]} color="#f4f0dd" metal={0} />
  </group>
}

function onboard(target: Group, robot: RobotState, height: number, alpha: number) {
  const yaw = MathUtils.lerp(robot.previousYaw, robot.yaw, alpha)
  const offset = profiles[robot.assignment.kind].payloadOffset
  target.rotation.y = yaw + (robot.assignment.kind === 'APT' ? Math.PI : 0)
  target.position.set(MathUtils.lerp(robot.previousX, robot.x, alpha) + Math.cos(yaw) * offset,
    height + MathUtils.lerp(robot.previousLift, robot.lift, alpha),
    -(MathUtils.lerp(robot.previousY, robot.y, alpha) + Math.sin(yaw) * offset))
}

function ShuttleWheels({ wheels }: { wheels: React.RefObject<(Group | null)[]> }) {
  return [-1, 1].flatMap(side => [-1, 1].flatMap(end => [0, 1].map(axis => {
    const index = (side + 1) * 2 + (end + 1) + axis
    return <group key={index} position={axis === 0 ? [end * 0.27, 0.094, side * 0.327] : [side * 0.40, 0.094, end * 0.18]}
      rotation={axis === 0 ? [Math.PI / 2, 0, 0] : [0, 0, -Math.PI / 2]}>
      <group ref={node => { wheels.current[index] = node }}>
        <mesh castShadow><cylinderGeometry args={[0.094, 0.094, 0.057, 14]} /><meshStandardMaterial color="#172333" /></mesh>
        <Block at={[0, 0, 0]} size={[0.14, 0.061, 0.026]} color="#a6bed4" />
      </group>
    </group>
  })))
}

function AisleEquipment({ line, simulation, clock }: { line: SupplyLine; simulation: Simulation; clock: ClockView }) {
  const shuttle = useRef<Group>(null)
  const wheels = useRef<(Group | null)[]>([])
  const bridgeHead = useRef<Group>(null)
  const bridgeRail = useRef<Group>(null)
  const hoist = useRef<Group>(null)
  const box = useRef<Group>(null)
  const replacement = useRef<Group>(null)
  const { aisle } = line
  const steel = '#648089'
  const frame = '#294957'
  const guard = '#e7b447'

  useFrame(() => {
    if (!shuttle.current || !box.current || !replacement.current || !bridgeHead.current || !bridgeRail.current || !hoist.current) return
    const pose = line.shuttlePose()
    const transfer = line.transferPose()
    shuttle.current.position.set(pose.x, shuttleGrid.railHeight, -pose.y)
    wheels.current.forEach((wheel, index) => {
      if (wheel) wheel.rotation.y = (index % 2 ? -pose.y : -pose.x) / 0.094
    })
    bridgeRail.current.position.x = transfer.x
    bridgeHead.current.position.y = transfer.height
    bridgeHead.current.visible = line.stage === 'Transfer lift'
    const liftLength = Math.max(0.05, 2.91 - transfer.height - 0.23)
    hoist.current.visible = bridgeHead.current.visible
    hoist.current.position.y = 2.91 - liftLength / 2
    hoist.current.scale.y = liftLength
    replacement.current.visible = pose.showRefill
    replacement.current.position.set(pose.refill.x, shuttleGrid.loadHeight, -pose.refill.y)
    const load = box.current
    load.rotation.y = 0
    load.visible = true
    switch (line.stage) {
      case 'Retrieval':
        load.visible = pose.showCarton
        load.position.set(pose.carton.x, pose.carton.height, -pose.carton.y)
        break
      case 'Pickup ready':
        load.position.set(aisle.transferX, 0.30, -aisle.y)
        break
      case 'APT transport':
        onboard(load, line.apt, 0.30, clock.alpha)
        break
      case 'Transfer lift':
        load.position.set(transfer.x, transfer.height, -aisle.y)
        break
      case 'Kit ready':
        load.position.set(bridge.kitX, 0.585, -aisle.y)
        break
      case 'AMR transport':
        onboard(load, line.amr, 0.585, clock.alpha)
        break
      case 'Assembly':
        load.position.set(line.assembly.cell.dock[0], 0.585, -line.assembly.cell.dock[1])
        load.visible = line.assembly.age < cycle.take
        break
    }
  })

  return <group>
    <group ref={shuttle}>
      <Block at={[0, 0.14, 0]} size={[0.81, 0.15, 0.64]} color="#192e49" />
      <Block at={[0, 0.22, 0]} size={[0.82, 0.10, 0.67]} color="#39bcd2" />
      <Block at={[0, 0.264, 0]} size={[0.71, 0.032, 0.61]} color="#36465b" />
      {[-2,-1,0,1,2].map(i => <Block key={i} at={[0, 0.277, i * 0.115]} size={[0.64, 0.017, 0.065]} color="#b4cad6" metal={0.68} />)}
      <ShuttleWheels wheels={wheels} />
      <StatusSignal simulation={simulation} position={[-0.36, 0.27, 0.26]} size={0.62}
        status={() => line.shuttleActive ? 'running' : 'ready'} />
    </group>
    <group ref={replacement}><Carton color={aisle.color} /></group>
    <group ref={box}><Carton color={aisle.color} /></group>
    <group ref={bridgeRail} position={[bridge.palletX, 0, -aisle.y]}>
      <Block at={[0, 2.94, 0]} size={[0.46, 0.24, 0.47]} color={guard} />
      <group ref={hoist}><Block at={[0, 0, 0]} size={[0.13, 1, 0.15]} color={steel} metal={0.55} /></group>
      <group ref={bridgeHead} position-y={0.30}>
        <Block at={[0, 0.23, 0]} size={[0.42, 0.12, 0.34]} color={frame} />
        {[-0.29, 0.29].map(z => <Block key={z} at={[0, 0.08, z]} size={[0.11, 0.28, 0.072]} color={steel} />)}
      </group>
    </group>
    <StatusSignal simulation={simulation} position={[bridge.palletX, 3.10, -aisle.y + 0.77]} size={1.34}
      status={() => line.stage === 'Transfer lift' ? 'running' : 'ready'} />
    <StatusSignal simulation={simulation} position={[aisle.transferX + 0.45, 0, -aisle.y + 0.77]} size={2}
      status={() => line.stage === 'Pickup ready' ? 'ready' : line.shuttleActive ? 'running' : 'waiting'} />
    {shuttleGrid.slotX.map((x, index) => (
      <ShelfCarton key={x} line={line} index={index} x={x} />
    ))}
  </group>
}

function ShelfCarton({ line, index, x }: { line: SupplyLine; index: number; x: number }) {
  const carton = useRef<Group>(null)
  useFrame(() => { if (carton.current) carton.current.visible = line.slot !== index || line.shelfOccupied })
  return <group ref={carton} position={[x, shuttleGrid.loadHeight, -line.aisle.y - line.rackSide * shuttleGrid.bin]}><Carton color={line.aisle.color} /></group>
}

export function SupplyScene({ simulation, clock }: { simulation: Simulation; clock: ClockView }) {
  return <group>{simulation.supply.map(line =>
    <AisleEquipment key={line.aisle.id} line={line} simulation={simulation} clock={clock} />)}</group>
}
