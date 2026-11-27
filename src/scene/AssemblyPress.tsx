import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { type Group } from 'three'
import { type Simulation } from '../simulation/engine.ts'
import { cycle, type AssemblyJob } from '../simulation/production.ts'
import { StatusSignal } from './StatusSignal.tsx'

const machining = (job: AssemblyJob) => job.age >= cycle.benchSet && job.age < cycle.assembled

export function AssemblyPress({ job, simulation }: { job: AssemblyJob; simulation: Simulation }) {
  const tool = useRef<Group>(null)
  const { bench, benchCenter } = job.cell
  const x = bench[0] + 0.31
  const z = -benchCenter[1] + 0.035
  useFrame(() => {
    if (tool.current) {
      const progress = machining(job) ? Math.sin((job.age - cycle.benchSet) * Math.PI / (cycle.assembled - cycle.benchSet)) : 0
      tool.current.position.y = 0.36 - 0.15 * progress
      tool.current.rotation.y = machining(job) ? job.age * 29 : 0
    }
  })
  return <group position={[x, 0.955, z]}>
    <mesh position={[0, 0.023, 0]} castShadow>
      <boxGeometry args={[0.40, 0.044, 0.37]} />
      <meshStandardMaterial color="#354c54" metalness={0.48} roughness={0.44} />
    </mesh>
    <mesh position-y={0.059} castShadow>
      <cylinderGeometry args={[0.082, 0.082, 0.028, 14]} />
      <meshStandardMaterial color="#939d98" metalness={0.63} roughness={0.4} />
    </mesh>
    <mesh position={[0.156, 0.235, -0.07]} castShadow>
      <boxGeometry args={[0.09, 0.47, 0.13]} />
      <meshStandardMaterial color="#55727b" metalness={0.32} roughness={0.48} />
    </mesh>
    <mesh position={[0.053, 0.49, -0.04]} castShadow>
      <boxGeometry args={[0.29, 0.17, 0.22]} />
      <meshStandardMaterial color="#336771" roughness={0.51} />
    </mesh>
    <group ref={tool} position-y={0.36}>
      <mesh position-y={0.024} castShadow>
        <cylinderGeometry args={[0.051, 0.04, 0.24, 12]} />
        <meshStandardMaterial color="#a7b4b2" metalness={0.75} roughness={0.38} />
      </mesh>
      <mesh position-y={-0.121}>
        <cylinderGeometry args={[0.064, 0.036, 0.054, 10]} />
        <meshStandardMaterial color="#859a98" metalness={0.65} roughness={0.33} />
      </mesh>
    </group>
    <StatusSignal simulation={simulation} position={[0.16, 0.575, -0.06]} size={0.64}
      status={() => machining(job) ? 'running' : job.age < cycle.shipped ? 'ready' : 'waiting'} />
  </group>
}
