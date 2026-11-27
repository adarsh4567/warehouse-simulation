import { Suspense, useEffect, useMemo } from 'react'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import {
  AnimationMixer, CylinderGeometry, Group, MathUtils, Mesh, MeshStandardMaterial,
  BoxGeometry, Quaternion, Vector3, type AnimationClip, type Object3D,
} from 'three'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { ticksPerSecond, type Simulation } from '../simulation/engine.ts'
import { asrsRackRows, manufacturingProps, materialStaging, operatorDesks, stationPose } from '../simulation/scenario.ts'
import { cycle } from '../simulation/production.ts'
import { totePartHeight, workerMotion } from './worker-motion.ts'
import { type ClockView } from './WarehouseScene.tsx'
import { AssemblyPress } from './AssemblyPress.tsx'
import { StatusSignal } from './StatusSignal.tsx'

const base = import.meta.env.BASE_URL + 'assets/'
const modelFiles = [...new Set(manufacturingProps.map(prop => prop.model)),
  'worker', 'conveyor-roller-straight', 'steel-pallet-rack', 'wrapped-pallet-load',
  'delivery', 'truck', 'computerscreen', 'computerkeyboard', 'cardboardboxopen', 'chairdesk'] as const
const modelUrls = modelFiles.map(model => base + 'production/' + model + '.glb')

function setShadows(object: Object3D) {
  object.traverse(child => {
    if (!(child instanceof Mesh)) return
    child.castShadow = true
    child.receiveShadow = true
  })
  return object
}

function limb(model: Object3D, joint: string, middle: string, end: string) {
  return { first: model.getObjectByName(joint)!, second: model.getObjectByName(middle)!, end: model.getObjectByName(end)! }
}

function makeWorker(source: Object3D, animations: AnimationClip[]) {
  const model = setShadows(clone(source))
  const mixer = new AnimationMixer(model)
  const idle = mixer.clipAction(animations.find(clip => clip.name === 'idle')!).play()
  const walk = mixer.clipAction(animations.find(clip => clip.name === 'walk')!).play()
  const hips = model.getObjectByName('hips')!
  const spine = model.getObjectByName('spine')!
  const arms = ['L', 'R'].map(side => limb(model, 'upperarm_' + side, 'forearm_' + side, 'hand_' + side))
  const legs = ['L', 'R'].map(side => limb(model, 'thigh_' + side, 'calf_' + side, 'foot_' + side))
  return {
    model, mixer, idle, walk, hips, spine, arms, legs,
    baseHips: hips.position.clone(),
    jointRest: [spine, ...[...arms, ...legs].flatMap(({ first, second }) => [first, second])]
      .map(joint => ({ joint, rotation: joint.quaternion.clone() })),
    feet: [new Vector3(), new Vector3()],
    lastTick: -1,
  }
}

type Limb = ReturnType<typeof limb>
const start = new Vector3()
const middle = new Vector3()
const goal = new Vector3()
const direction = new Vector3()
const bend = new Vector3()
const current = new Vector3()
const desired = new Vector3()
const axis = new Vector3()
const correction = new Quaternion()
const parent = new Quaternion()
const inverseParent = new Quaternion()

function aim(bone: Object3D, child: Object3D, at: Vector3) {
  bone.getWorldPosition(start)
  child.getWorldPosition(current)
  current.sub(start).normalize()
  desired.copy(at).sub(start).normalize()
  correction.setFromUnitVectors(current, desired)
  bone.parent!.getWorldQuaternion(parent)
  correction.premultiply(inverseParent.copy(parent).invert()).multiply(parent)
  bone.quaternion.premultiply(correction)
  bone.updateWorldMatrix(false, true)
}

function reach(limb: Limb, target: Vector3, pole: Vector3) {
  limb.first.getWorldPosition(start)
  direction.copy(target).sub(start)
  const upper = limb.second.position.length()
  const lower = limb.end.position.length()
  const length = MathUtils.clamp(direction.length(), Math.abs(upper - lower) + 0.003, upper + lower - 0.003)
  direction.normalize()
  goal.copy(start).addScaledVector(direction, length)
  bend.copy(pole).addScaledVector(direction, -pole.dot(direction)).normalize()
  const along = (upper * upper - lower * lower + length * length) / (2 * length)
  middle.copy(start).addScaledVector(direction, along).addScaledVector(bend, Math.sqrt(Math.max(0, upper * upper - along * along)))
  aim(limb.first, limb.second, middle)
  aim(limb.second, limb.end, goal)
}

function makePieces() {
  const cube = new BoxGeometry()
  const tube = new CylinderGeometry(1, 1, 1, 14)
  const colors = {
    metal: new MeshStandardMaterial({ color: '#7e979a', metalness: 0.64, roughness: 0.42 }),
    motor: new MeshStandardMaterial({ color: '#668182', metalness: 0.58, roughness: 0.49 }),
    paper: new MeshStandardMaterial({ color: '#bb905e', roughness: 0.83 }),
    tape: new MeshStandardMaterial({ color: '#e8cf94', roughness: 0.75 }),
    label: new MeshStandardMaterial({ color: '#e5e2d4', roughness: 0.89 }),
  }
  const packingTape = new Map<string, MeshStandardMaterial>()
  function part() {
    const group = new Group()
    const base = new Mesh(cube, colors.motor)
    base.scale.set(0.345, 0.13, 0.34)
    group.add(base)
    for (const x of [-0.092, 0.095]) {
      const flange = new Mesh(tube, colors.metal)
      flange.scale.set(0.077, 0.047, 0.077)
      flange.position.set(x, 0.077, 0)
      group.add(flange)
    }
    return setShadows(group)
  }
  function carton(batchColor?: string) {
    const group = new Group()
    const body = new Mesh(cube, colors.paper)
    body.scale.set(0.39, 0.21, 0.36)
    group.add(body)
    if (batchColor && !packingTape.has(batchColor)) {
      packingTape.set(batchColor, new MeshStandardMaterial({ color: batchColor, roughness: 0.75 }))
    }
    const seam = new Mesh(cube, batchColor ? packingTape.get(batchColor)! : colors.tape)
    seam.scale.set(0.05, 0.006, 0.36)
    seam.position.y = 0.107
    group.add(seam)
    const label = new Mesh(cube, colors.label)
    label.scale.set(0.11, 0.066, 0.005)
    label.position.set(0.073, 0.022, 0.181)
    group.add(label)
    return setShadows(group)
  }
  return { part, carton, dispose() {
    cube.dispose()
    tube.dispose()
    Object.values(colors).forEach(material => material.dispose())
    packingTape.forEach(material => material.dispose())
  } }
}

function ProductionAssets({ simulation, clock, decoder }: {
  simulation: Simulation
  clock: ClockView
  decoder: KTX2Loader
}) {
  const assets = useLoader(GLTFLoader, modelUrls, loader => {
    loader.setKTX2Loader(decoder).setMeshoptDecoder(MeshoptDecoder)
  })
  const layout = useMemo(() => {
    const model = (name: typeof modelFiles[number]) => assets[modelFiles.indexOf(name)]
    const props = manufacturingProps.map(prop => {
      const object = setShadows(model(prop.model).scene.clone())
      const driver = object.getObjectByName(prop.model === 'robot-arm' ? 'axis_1' : 'lathe_chuck')
      const elbow = prop.model === 'robot-arm' ? object.getObjectByName('axis_2') : undefined
      return { ...prop, object, driver, elbow, zero: driver?.rotation.y ?? 0, zeroElbow: elbow?.rotation.x ?? 0 }
    })
    const storage = asrsRackRows.map(row => ({ ...row, object: setShadows(model('steel-pallet-rack').scene.clone()) }))
    // Shelf tops of the scaled rack model are at 1.6, 3.2 and 4.8 m.
    const rackLoads = asrsRackRows.flatMap((row, index) => [
      { x: row.x - 2.33, y: row.y, height: 1.61 },
      { x: row.x, y: row.y, height: index === 1 ? 1.61 : 3.21 },
      { x: row.x + 2.33, y: row.y, height: index === 2 ? 3.21 : 1.61 },
      { x: row.x + (index === 1 ? 0 : -2.33), y: row.y, height: 4.81 },
    ].filter(slot => index === 1 || slot.height > 2).map(slot => ({ ...slot, object: setShadows(model('wrapped-pallet-load').scene.clone()) })))
    const outbound = materialStaging.find(zone => zone.label === 'OUTBOUND')!
    const outboundPallets = Array.from({ length: 4 }, (_, index) => ({
      x: outbound.x - 2.04 + index * 1.36, y: outbound.y + 0.2,
      object: setShadows(model('wrapped-pallet-load').scene.clone()),
    }))
    const propAt = (name: typeof modelFiles[number], x: number, h: number, z: number, yaw = 0, scale = 1) => {
      const object = setShadows(model(name).scene.clone())
      object.position.set(x, h, z)
      object.rotation.y = yaw
      object.scale.setScalar(scale)
      return object
    }
    const yard = [
      propAt('delivery', -18, -0.38, 23.35, Math.PI / 2, 1.86),
      propAt('truck', 34.2, -0.38, -7, Math.PI, 1.94),
      propAt('delivery', 24.7, -0.38, -23.3, Math.PI, 1.78),
      propAt('truck', -24.6, -0.38, -23.4, Math.PI, 1.89),
      propAt('forklift', 12.7, -0.38, 22.2, -1.3),
      ...[5.3, 7, 8.7, 10.4].map((x, i) => propAt('wrapped-pallet-load', x, -0.38, 22.1, i % 2 * Math.PI / 2)),
    ]
    const office = operatorDesks.flatMap(({ x, y }) => [
      propAt('computerscreen', x - 1.04, 0.92, -y - 0.10, 0, 1.7),
      propAt('computerscreen', x - 0.27, 0.92, -y - 0.10, -0.15, 1.7),
      propAt('computerkeyboard', x - 0.67, 0.92, -y + 0.22, 0, 1.5),
      propAt('chairdesk', x - 0.34, 0, -y + 0.89, Math.PI + 0.1, 1.48),
      propAt('cardboardboxopen', x + 0.88, 0.92, -y + 0.05, -0.25, 1.56),
    ])
    const pieces = makePieces()
    const workers = model('worker')
    const cells = simulation.assembly.map(job => {
      const { cell } = job
      const robot = simulation.robots.find(candidate => candidate.assignment.id === cell.robot)!
      const batchColor = simulation.supply.find(line => line.assembly === job)?.aisle.color
      const belt = setShadows(model('conveyor-roller-straight').scene.clone())
      const rollers: Object3D[] = []
      belt.traverse(node => {
        if (/^straight_roller_\d+$/.test(node.name)) rollers.push(node)
      })
      return {
        job, robot, belt, rollers, worker: makeWorker(workers.scene, workers.animations),
        raw: pieces.part(), loaded: pieces.part(), finished: pieces.carton(batchColor),
        stations: [stationPose(robot.assignment, 0), stationPose(robot.assignment, 1)],
      }
    })
    return { props, pieces, cells, storage, rackLoads, outboundPallets, scenery: [...yard, ...office] }
  }, [assets, simulation])

  useEffect(() => () => {
    layout.pieces.dispose()
    for (const { worker } of layout.cells) worker.mixer.stopAllAction().uncacheRoot(worker.model)
  }, [layout])

  const item = useMemo(() => new Vector3(), [])
  const hand = useMemo(() => new Vector3(), [])
  const pole = useMemo(() => new Vector3(), [])

  useFrame(() => {
    const simTime = simulation.tick / ticksPerSecond
    for (const prop of layout.props) {
      if (!prop.driver) continue
      if (prop.model === 'robot-arm') {
        prop.driver.rotation.y = prop.zero + Math.sin(simTime * 1.25) * 0.43
        if (prop.elbow) prop.elbow.rotation.x = prop.zeroElbow + Math.sin(simTime * 1.25 + 0.7) * 0.18
      } else {
        prop.driver.rotation.x = simTime * 22
      }
    }
    for (const { job, robot, worker, raw, loaded, finished, rollers, stations } of layout.cells) {
      const age = job.age
      const pose = workerMotion(job.cell, age, item)
      if (worker.lastTick !== simulation.tick) {
        worker.lastTick = simulation.tick
        // Restore the unmoved animation pose before applying a fresh procedural reach.
        worker.hips.position.copy(worker.baseHips)
        worker.jointRest.forEach(({ joint, rotation }) => joint.quaternion.copy(rotation))
        const gait = pose.walking ? pose.holding ? 0.64 : 0.92 : 0
        worker.idle.setEffectiveWeight(1 - gait)
        worker.walk.setEffectiveWeight(gait)
        worker.mixer.setTime(simTime)
        worker.baseHips.copy(worker.hips.position)
        worker.jointRest.forEach(({ joint, rotation }) => rotation.copy(joint.quaternion))
        worker.model.position.set(pose.x, 0, -pose.y)
        worker.model.rotation.y = pose.heading
        worker.model.updateWorldMatrix(true, true)

        if (pose.crouch > 0) {
          worker.legs.forEach((leg, index) => leg.end.getWorldPosition(worker.feet[index]))
          worker.hips.position.y -= 0.24 * pose.crouch
          worker.model.updateWorldMatrix(false, true)
          pole.set(Math.sin(pose.heading), 0, Math.cos(pose.heading))
          worker.legs.forEach((leg, index) => reach(leg, worker.feet[index], pole))
        }
        if (pose.reach > 0 || pose.holding) {
          worker.spine.rotateX(0.7 * pose.crouch + (pose.holding ? 0.13 : 0.04))
          worker.model.updateWorldMatrix(false, true)
          axis.set(Math.cos(pose.heading), 0, -Math.sin(pose.heading))
          worker.arms.forEach((arm, index) => {
            const side = index === 0 ? 1 : -1
            hand.copy(item).addScaledVector(axis, side * (pose.finished ? 0.203 : 0.18))
            arm.end.getWorldPosition(current)
            hand.lerp(current, pose.holding ? 0 : 1 - pose.reach)
            pole.set(axis.x * 0.45 * side, -1, axis.z * 0.45 * side)
            reach(arm, hand, pole)
          })
        }
      }
      const station = stations[robot.payloadSide]
      const lift = MathUtils.lerp(robot.previousLift, robot.lift, clock.alpha)
      const attached = robot.carrying || lift > 0
      loaded.visible = job.cell.kit !== null && job.materialInTote
      loaded.position.set(attached ? MathUtils.lerp(robot.previousX, robot.x, clock.alpha) : station.x,
        totePartHeight + lift, -(attached ? MathUtils.lerp(robot.previousY, robot.y, clock.alpha) : station.y))
      loaded.rotation.y = attached ? robot.yaw : station.yaw
      raw.visible = pose.visible && !pose.finished
      finished.visible = pose.visible && pose.finished
      raw.position.copy(item)
      finished.position.copy(item)
      finished.rotation.y = pose.holding
        ? pose.heading * (1 - MathUtils.smoothstep(age, cycle.beltArrival, cycle.beltSet)) : 0
      const rollerTime = MathUtils.clamp(age, cycle.beltSet, cycle.shipped) - cycle.beltSet
      for (const roller of rollers) roller.rotation.x = rollerTime * 9
    }
  })

  return <group>
    {layout.scenery.map(object => <primitive key={object.uuid} object={object} />)}
    {layout.props.map(prop => <group key={prop.x + ':' + prop.y}>
      <primitive object={prop.object} position={[prop.x, 0, -prop.y]} rotation-y={prop.yaw} scale={'scale' in prop ? prop.scale : 1} />
      {prop.driver && <StatusSignal simulation={simulation}
        position={[prop.x - 1.7, prop.model === 'robot-arm' ? 2.6 : 0.03, -prop.y + 1.35]}
        status={() => 'running'} size={1.55} />}
    </group>)}
    {layout.storage.map(row => <primitive key={row.y} object={row.object} position={[row.x, 0, -row.y]}
      scale={[0.83, 1.1, 1]} />)}
    {layout.rackLoads.map(load => <primitive key={load.x + ':' + load.y + ':' + load.height} object={load.object}
      position={[load.x, load.height, -load.y]} scale={[1, 0.67, 0.90]} />)}
    {layout.outboundPallets.map(pallet => <primitive key={pallet.x} object={pallet.object} position={[pallet.x, 0, -pallet.y]} />)}
    {layout.cells.map(({ job, belt, worker, raw, loaded, finished }) => (
      <group key={job.cell.name}>
        <primitive object={belt} position={[job.cell.beltCenter[0], 0, -job.cell.beltCenter[1]]} rotation-y={Math.PI / 2} />
        <primitive object={worker.model} />
        <AssemblyPress job={job} simulation={simulation} />
        <StatusSignal simulation={simulation} position={[job.cell.outfeed[0], 1.64, -job.cell.outfeed[1] + 0.31]}
          status={() => job.age >= cycle.beltSet && job.age < cycle.shipped ? 'running' : 'ready'} />
        <primitive object={raw} />
        <primitive object={loaded} />
        <primitive object={finished} />
      </group>
    ))}
  </group>
}

export function ProductionScene({ simulation, clock, onReady }: {
  simulation: Simulation
  clock: ClockView
  onReady: () => void
}) {
  const gl = useThree(state => state.gl)
  const decoder = useMemo(() => new KTX2Loader().detectSupport(gl), [gl])
  useEffect(() => () => decoder.dispose(), [decoder])
  return <Suspense fallback={null}>
    <ProductionAssets simulation={simulation} clock={clock} decoder={decoder} />
    <Ready onReady={onReady} />
  </Suspense>
}

function Ready({ onReady }: { onReady: () => void }) {
  useEffect(onReady, [onReady])
  return null
}
