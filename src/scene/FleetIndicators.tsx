import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  CanvasTexture, Group, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, Sprite, SpriteMaterial, SRGBColorSpace,
} from 'three'
import { type Simulation } from '../simulation/engine.ts'
import { type ClockView } from './WarehouseScene.tsx'

function artwork(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}


function fleetCloud() {
  return artwork(840, 320, ctx => {
    const fill = ctx.createLinearGradient(0, 30, 0, 284)
    fill.addColorStop(0, '#233e67')
    fill.addColorStop(1, '#111e36')
    ctx.beginPath()
    ctx.moveTo(152, 274)
    ctx.bezierCurveTo(45, 274, 25, 151, 128, 111)
    ctx.bezierCurveTo(160, 100, 197, 101, 226, 115)
    ctx.bezierCurveTo(257, 53, 331, 32, 388, 63)
    ctx.bezierCurveTo(466, 10, 566, 37, 604, 103)
    ctx.bezierCurveTo(688, 61, 790, 123, 784, 203)
    ctx.bezierCurveTo(779, 247, 738, 274, 680, 274)
    ctx.closePath()
    ctx.fillStyle = fill
    ctx.shadowColor = '#6bc6fc'
    ctx.shadowBlur = 22
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.strokeStyle = '#acdefb'
    ctx.lineWidth = 5
    ctx.stroke()
    const dots: [number, number][] = [[391, 135], [420, 114], [449, 135]]
    ctx.beginPath()
    ctx.moveTo(...dots[0])
    ctx.lineTo(...dots[1])
    ctx.lineTo(...dots[2])
    ctx.strokeStyle = '#91c8ed'
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.fillStyle = '#bdebff'
    for (const [x, y] of dots) {
      ctx.beginPath()
      ctx.arc(x, y, 6, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = '#f0f8ff'
    ctx.textAlign = 'center'
    ctx.font = '700 60px Inter, sans-serif'
    ctx.fillText('Seven Fleet Manager', 420, 218)
  })
}

export function FleetIndicators({ simulation, clock }: { simulation: Simulation; clock: ClockView }) {
  const lights = useMemo(() => {
    const group = new Group()
    const disc = new PlaneGeometry(1, 1)
    const taskLight = artwork(128, 128, ctx => {
      const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
      gradient.addColorStop(0, 'rgba(29,255,140,0.08)')
      gradient.addColorStop(0.48, 'rgba(26,255,151,0.23)')
      gradient.addColorStop(0.67, 'rgba(72,255,166,0.83)')
      gradient.addColorStop(0.73, 'rgba(177,255,204,0.95)')
      gradient.addColorStop(0.82, 'rgba(28,251,153,0.36)')
      gradient.addColorStop(1, 'rgba(22,244,174,0)')
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, 128, 128)
    })
    const taskGlow = new MeshBasicMaterial({ map: taskLight, transparent: true, depthWrite: false, toneMapped: false })
    const cloudMap = fleetCloud()
    const cloudMaterial = new SpriteMaterial({ map: cloudMap, transparent: true, depthWrite: false, toneMapped: false })
    const cloud = new Sprite(cloudMaterial)
    cloud.position.set(-10, 13.35, -16)
    cloud.scale.set(13.8, 5.26, 1)
    group.add(cloud)
    const units = simulation.robots.map(robot => {
      const platform = new Group()
      platform.visible = false
      const ring = new Mesh(disc, taskGlow)
      ring.rotation.x = -Math.PI / 2
      ring.scale.set(robot.assignment.kind === 'APT' ? 4.6 : 2.65, robot.assignment.kind === 'APT' ? 2.75 : 2.35, 1)
      platform.add(ring)
      group.add(platform)
      return { robot, platform }
    })
    return { group, units, taskGlow, dispose() {
      for (const resource of [disc, taskGlow, taskLight, cloudMap, cloudMaterial]) resource.dispose()
    } }
  }, [simulation])
  useEffect(() => () => lights.dispose(), [lights])
  useFrame(() => {
    lights.taskGlow.opacity = 0.65 + 0.35 * (0.5 + 0.5 * Math.sin(simulation.tick * Math.PI / 19))
    for (const { robot, platform } of lights.units) {
      platform.visible = simulation.hasFleetTask(robot)
      if (!platform.visible) continue
      const x = MathUtils.lerp(robot.previousX, robot.x, clock.alpha)
      const z = -MathUtils.lerp(robot.previousY, robot.y, clock.alpha)
      platform.position.set(x, 0.026, z)
      platform.rotation.y = MathUtils.lerp(robot.previousYaw, robot.yaw, clock.alpha)
    }
  })
  return <primitive object={lights.group} />
}
