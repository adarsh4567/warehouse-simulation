import { useEffect, useLayoutEffect, useMemo, useRef, type ComponentRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Environment, OrbitControls, useTexture } from '@react-three/drei'
import { ACESFilmicToneMapping, Color, Fog, MathUtils, MOUSE, PerspectiveCamera, TOUCH, Vector3 } from 'three'
import { stationPose, profiles } from '../simulation/scenario.ts'
import { type RobotState, type Simulation } from '../simulation/engine.ts'
import { buildWarehouse } from './warehouse.ts'
import { makeRobotModels } from './robots.ts'
import { ProductionScene } from './ProductionScene.tsx'
import { SupplyScene } from './SupplyScene.tsx'
import { FleetIndicators } from './FleetIndicators.tsx'

export interface PresentationView { mode: 'operations' | 'storage' | 'handoff' | 'overview' | 'top'; reset: number }
export interface ClockView { alpha: number }
export type RobotAngle = 'three-quarter' | 'side' | 'overhead'

const views = {
  operations: { camera: [12.6, 7.7, 14.7], target: [0.4, 0.32, -1.1] },
  storage: { camera: [-17.35, 5.05, -12.65], target: [-24.85, 1.66, -12.8] },
  handoff: { camera: [-0.6, 9.0, 3.6], target: [-8.8, 0.8, -10.2] },
  overview: { camera: [42, 39.5, 55.8], target: [0, 1.8, 3.4] },
  top: { camera: [0, 74, 0.1], target: [0, 0, 0] },
} as const
const robotOffsets = {
  'three-quarter': [6, 4.1, 6.8],
  side: [0, 3.3, 8.6],
  overhead: [0, 12, 0.05],
} as const

const asset = (name: string) => import.meta.env.BASE_URL + 'assets/' + name
const mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN }
const touches = { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN }

function Facility() {
  const [diffuse, roughness, normal] = useTexture([
    asset('concrete-floor.jpg'), asset('concrete-roughness.jpg'), asset('concrete-normal.jpg'),
  ])
  const warehouse = useMemo(() => buildWarehouse(diffuse, roughness, normal), [diffuse, roughness, normal])
  useEffect(() => () => warehouse.dispose(), [warehouse])
  return <primitive object={warehouse.group} />
}

function Robots({ simulation, clock }: { simulation: Simulation; clock: ClockView }) {
  const models = useMemo(makeRobotModels, [])
  const units = useMemo(() => simulation.robots.map(robot => ({
    robot, ...models.makeUnit(robot.assignment.kind, robot.assignment.id,
      simulation.assembly.some(job => job.cell.robot === robot.assignment.id),
      simulation.supply.some(line => line.apt === robot)),
    station: [stationPose(robot.assignment, 0), stationPose(robot.assignment, 1)],
    distance: robot.distance,
    yaw: robot.yaw,
  })), [simulation, models])

  useEffect(() => () => models.dispose(), [models])

  useFrame(() => {
    const alpha = clock.alpha
    for (const unit of units) {
      const { robot, body, lift, payload, wheels, station, indicator } = unit
      const x = MathUtils.lerp(robot.previousX, robot.x, alpha)
      const y = MathUtils.lerp(robot.previousY, robot.y, alpha)
      const yaw = MathUtils.lerp(robot.previousYaw, robot.yaw, alpha)
      const height = MathUtils.lerp(robot.previousLift, robot.lift, alpha)
      body.position.set(x, 0, -y)
      body.rotation.y = yaw
      lift.position.y = height
      const stationPlacement = station[robot.payloadSide]
      const offset = profiles[robot.assignment.kind].payloadOffset
      // Rendering is one tick behind, so finish the last fraction of lowering before release.
      const attached = robot.carrying || height > 0
      if (attached) {
        payload.position.set(x + Math.cos(yaw) * offset, height, -y - Math.sin(yaw) * offset)
        payload.rotation.y = yaw
      } else {
        payload.position.set(stationPlacement.x, 0, -stationPlacement.y)
        payload.rotation.y = stationPlacement.yaw
      }
      const travel = robot.distance - unit.distance
      if (travel !== 0) {
        const turn = robot.yaw - unit.yaw
        for (const wheel of wheels) wheel.rotor.rotation.z -= (travel + turn * wheel.offset) / wheel.radius
      }
      unit.distance = robot.distance
      unit.yaw = robot.yaw
      indicator.emissiveIntensity = simulation.hasFleetTask(robot) && simulation.tick % 38 < 20 ? 5.2 : 0
    }
  })

  return units.map(unit => (
    <group key={unit.robot.assignment.id}>
      <primitive object={unit.body} />
      {!unit.robot.assignment.parked && <primitive object={unit.payload} />}
    </group>
  ))
}

function Camera({ view, focus, angle, clock }: {
  view: PresentationView; focus?: RobotState; angle: RobotAngle; clock: ClockView
}) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null)
  const camera = useThree(state => state.camera)
  const scene = useThree(state => state.scene)
  const size = useThree(state => state.size)
  const aspect = size.width / size.height
  const aspectMultiplier = view.mode === 'overview' || view.mode === 'top'
    ? Math.max(1, 1.48 / aspect)
    : Math.max(1, 1.02 / aspect)

  const follow = useMemo(() => ({
    anchor: new Vector3(), previous: new Vector3(), delta: new Vector3(), eye: new Vector3(), entering: false,
  }), [])

  useLayoutEffect(() => {
    const framingScale = Math.max(1, 1.48 / aspect)
    if (camera instanceof PerspectiveCamera) {
      camera.far = 270 * framingScale
      camera.updateProjectionMatrix()
    }
    if (scene.fog instanceof Fog) {
      scene.fog.near = 103 * framingScale
      scene.fog.far = 200 * framingScale
    }
  }, [aspect, camera, scene])

  useLayoutEffect(() => {
    if (focus) {
      const [x, y, z] = robotOffsets[angle]
      const scale = Math.max(1, 1.25 / aspect)
      const yaw = focus.yaw
      follow.eye.set((Math.cos(yaw) * x + Math.sin(yaw) * z) * scale, y * scale,
        (Math.cos(yaw) * z - Math.sin(yaw) * x) * scale)
      follow.previous.set(focus.x, 0.8, -focus.y)
      follow.entering = true
      return
    }
    const preset = views[view.mode]
    const target = new Vector3(...preset.target)
    const position = new Vector3(...preset.camera).sub(target).multiplyScalar(aspectMultiplier).add(target)
    camera.position.copy(position)
    camera.lookAt(target)
    controls.current?.target.copy(target)
    controls.current?.update()
  }, [camera, view, aspectMultiplier, aspect, focus, angle, follow])

  useFrame((_, dt) => {
    if (!focus || !controls.current) return
    const target = controls.current.target
    follow.anchor.set(MathUtils.lerp(focus.previousX, focus.x, clock.alpha), 0.8,
      -MathUtils.lerp(focus.previousY, focus.y, clock.alpha))
    if (follow.entering) {
      const blend = 1 - Math.exp(-5 * dt)
      target.lerp(follow.anchor, blend)
      follow.delta.copy(follow.anchor).add(follow.eye)
      camera.position.lerp(follow.delta, blend)
      if (target.distanceToSquared(follow.anchor) < 0.025 && camera.position.distanceToSquared(follow.delta) < 0.025)
        follow.entering = false
    } else {
      follow.delta.copy(follow.anchor).sub(follow.previous)
      target.add(follow.delta)
      camera.position.add(follow.delta)
    }
    follow.previous.copy(follow.anchor)
  }, -2)

  return <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.13}
    mouseButtons={mouseButtons} touches={touches} zoomToCursor screenSpacePanning
    minDistance={0.25} maxDistance={Math.max(145, 88 * aspectMultiplier)} maxPolarAngle={Math.PI * 0.48}
    zoomSpeed={0.85} panSpeed={0.85} onStart={() => { follow.entering = false }} />
}

export function WarehouseScene({ simulation, clock, view, focus, angle, onReady }: {
  simulation: Simulation
  clock: ClockView
  view: PresentationView
  focus?: RobotState
  angle: RobotAngle
  onReady: () => void
}) {
  return <Canvas
    aria-label="Interactive 3D warehouse"
    shadows="percentage"
    dpr={[1, 1.65]}
    gl={{ antialias: true, powerPreference: 'high-performance' }}
    camera={{ fov: 41, near: 0.05, far: 270, position: [...views.operations.camera] }}
    onCreated={({ gl }) => {
      gl.toneMapping = ACESFilmicToneMapping
      gl.toneMappingExposure = 1.03
      gl.setClearColor(new Color('#9caed3'))
    }}
    fallback={<p className="loading">This device could not open the 3D warehouse. Enable WebGL and try again.</p>}
  >
    <color attach="background" args={['#9caed3']} />
    <fog attach="fog" args={['#9caed3', 103, 200]} />
    <hemisphereLight args={['#e7f0ff', '#8d99b5', 1.12]} />
    <directionalLight position={[-16, 32, 12]} intensity={2.65} color="#fff6e9" castShadow
      shadow-mapSize={[2048, 2048]} shadow-camera-left={-31} shadow-camera-right={31}
      shadow-camera-top={25} shadow-camera-bottom={-22} shadow-camera-far={73}
      shadow-normalBias={0.026} shadow-bias={-0.00018} />
    <directionalLight position={[12, 11, -13]} intensity={0.7} color="#d7ebfa" />
    <Environment files={asset('warehouse-lighting.hdr')} environmentIntensity={0.7} />
    <Facility />
    <Robots simulation={simulation} clock={clock} />
    <FleetIndicators simulation={simulation} clock={clock} />
    <SupplyScene simulation={simulation} clock={clock} />
    <ProductionScene simulation={simulation} clock={clock} onReady={onReady} />
    <Camera view={view} focus={focus} angle={angle} clock={clock} />
  </Canvas>
}
