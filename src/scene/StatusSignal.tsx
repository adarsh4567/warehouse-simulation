import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { type MeshStandardMaterial } from 'three'
import { type Simulation } from '../simulation/engine.ts'

type Status = 'ready' | 'running' | 'waiting'

export function StatusSignal({ simulation, position, status, size = 1 }: {
  simulation: Simulation
  position: [number, number, number]
  status: () => Status
  size?: number
}) {
  const green = useRef<MeshStandardMaterial>(null)
  const amber = useRef<MeshStandardMaterial>(null)
  useFrame(() => {
    const value = status()
    if (green.current) green.current.emissiveIntensity = value === 'ready' || value === 'running' ? 2.5 : 0.11
    if (amber.current) amber.current.emissiveIntensity = value === 'running'
      ? (simulation.tick % 34 < 18 ? 3.9 : 0.08) : value === 'waiting' ? 1.65 : 0.08
  })
  return <group position={position} scale={size}>
    <mesh position-y={0.08}>
      <cylinderGeometry args={[0.028, 0.042, 0.16, 12]} />
      <meshStandardMaterial color="#293638" roughness={0.58} />
    </mesh>
    <mesh position-y={0.187}>
      <cylinderGeometry args={[0.063, 0.063, 0.055, 12]} />
      <meshStandardMaterial ref={green} color="#1f5d46" emissive="#29e296" roughness={0.38} />
    </mesh>
    <mesh position-y={0.252}>
      <cylinderGeometry args={[0.062, 0.062, 0.054, 12]} />
      <meshStandardMaterial ref={amber} color="#674822" emissive="#ffb842" roughness={0.38} />
    </mesh>
  </group>
}
