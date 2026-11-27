import {
  BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, type BufferGeometry, type Material,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { type RobotKind } from '../simulation/scenario.ts'

export function makeRobotModels() {
  const cube = new BoxGeometry()
  const rounded = new RoundedBoxGeometry(1, 1, 1, 2, 0.13)
  const cylinder = new CylinderGeometry(1, 1, 1, 18)
  const panel = new PlaneGeometry()
  const materials = {
    blue: new MeshStandardMaterial({ color: '#267b8b', metalness: 0.32, roughness: 0.35 }),
    orange: new MeshStandardMaterial({ color: '#e99c26', metalness: 0.26, roughness: 0.36 }),
    white: new MeshStandardMaterial({ color: '#d8e0db', metalness: 0.22, roughness: 0.32 }),
    rubber: new MeshStandardMaterial({ color: '#252a2a', roughness: 0.85 }),
    steel: new MeshStandardMaterial({ color: '#4f5958', metalness: 0.65, roughness: 0.44 }),
    metal: new MeshStandardMaterial({ color: '#bcc8c5', metalness: 0.75, roughness: 0.38 }),
    dark: new MeshStandardMaterial({ color: '#202f33', metalness: 0.12, roughness: 0.35 }),
    green: new MeshStandardMaterial({ color: '#526d62', roughness: 0.35 }),
    red: new MeshStandardMaterial({ color: '#682d31', roughness: 0.35 }),
    wood: new MeshStandardMaterial({ color: '#b29263', roughness: 0.86 }),
    woodDark: new MeshStandardMaterial({ color: '#826b4f', roughness: 0.94 }),
    crate: new MeshStandardMaterial({ color: '#506b74', roughness: 0.65, metalness: 0.12 }),
    box: new MeshStandardMaterial({ color: '#bf9b70', roughness: 0.93 }),
    tape: new MeshStandardMaterial({ color: '#95764f', roughness: 0.84 }),
    paper: new MeshStandardMaterial({ color: '#eee6d1', roughness: 0.8 }),
    tote: new MeshStandardMaterial({ color: '#457dad', roughness: 0.61 }),
    toteRim: new MeshStandardMaterial({ color: '#435257', roughness: 0.65 }),
  }
  const badges = new Map<string, { material: MeshBasicMaterial; texture: CanvasTexture }>()
  const combinedGeometries: BufferGeometry[] = []
  const indicators: MeshStandardMaterial[] = []

  function combineParts(group: Group) {
    const byMaterial = new Map<Material, Mesh[]>()
    for (const part of group.children) {
      if (!(part instanceof Mesh) || !part.castShadow || Array.isArray(part.material)) continue
      const parts = byMaterial.get(part.material) ?? []
      parts.push(part)
      byMaterial.set(part.material, parts)
    }
    for (const [material, parts] of byMaterial) {
      if (parts.length < 2) continue
      const geometries = parts.map(part => {
        part.updateMatrix()
        const geometry = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone()
        return geometry.applyMatrix4(part.matrix)
      })
      const geometry = mergeGeometries(geometries)
      geometries.forEach(piece => piece.dispose())
      if (!geometry) continue
      const merged = new Mesh(geometry, material)
      merged.castShadow = merged.receiveShadow = true
      group.remove(...parts)
      group.add(merged)
      combinedGeometries.push(geometry)
    }
  }

  function box(group: Group, material: Material, size: [number, number, number],
    x: number, y: number, z: number, soften = false) {
    const mesh = new Mesh(soften ? rounded : cube, material)
    mesh.scale.set(...size)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    return mesh
  }

  function wheel(group: Group, x: number, y: number, z: number, radius: number, width: number) {
    const rotor = new Group()
    rotor.position.set(x, y, z)
    const tire = new Mesh(cylinder, materials.rubber)
    tire.scale.set(radius, width, radius)
    tire.rotation.x = Math.PI / 2
    tire.castShadow = true
    rotor.add(tire)
    const hub = new Mesh(cylinder, materials.metal)
    hub.scale.set(radius * 0.52, width + 0.009, radius * 0.52)
    hub.rotation.x = Math.PI / 2
    rotor.add(hub)
    box(rotor, materials.dark, [radius * 0.62, 0.016, width + 0.012], 0, 0, 0)
    group.add(rotor)
    return { rotor, radius, offset: z }
  }

  function badge(group: Group, id: string, x: number, h: number, z: number, size: number) {
    let asset = badges.get(id)
    if (!asset) {
      const canvas = document.createElement('canvas')
      canvas.width = 256
      canvas.height = 95
      const context = canvas.getContext('2d')!
      context.fillStyle = '#223639'
      context.fillRect(0, 0, 256, 95)
      context.fillStyle = '#e6efed'
      context.font = 'bold 51px monospace'
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.fillText(id, 128, 50)
      const texture = new CanvasTexture(canvas)
      texture.colorSpace = SRGBColorSpace
      asset = { material: new MeshBasicMaterial({ map: texture }), texture }
      badges.set(id, asset)
    }
    const mesh = new Mesh(panel, asset.material)
    mesh.position.set(x, h, z)
    mesh.rotation.x = -Math.PI / 2
    mesh.scale.set(size, size * 95 / 256, 1)
    group.add(mesh)
  }

  function makeUnit(kind: RobotKind, id: string, openTote = false, barePallet = false) {
    const body = new Group()
    const lift = new Group()
    const payload = new Group()
    const wheels: ReturnType<typeof wheel>[] = []
    const indicator = new MeshStandardMaterial({ color: '#243b36', emissive: '#36ffa0', emissiveIntensity: 0 })
    indicators.push(indicator)
    body.add(lift)
    if (kind === 'APT') {
      box(body, materials.rubber, [1.02, 0.19, 0.88], -0.3, 0.175, 0, true)
      box(body, materials.orange, [1.02, 0.48, 0.89], -0.34, 0.5, 0, true)
      box(body, materials.white, [0.62, 0.15, 0.73], -0.43, 0.789, 0, true)
      box(body, materials.dark, [0.14, 0.57, 0.68], 0.16, 0.49, 0, true)
      box(body, materials.green, [0.062, 0.042, 0.67], -0.54, 0.868, 0, true)
      box(body, materials.red, [0.068, 0.055, 0.068], -0.67, 0.878, 0.24, true)
      box(body, indicator, [0.097, 0.06, 0.094], -0.65, 0.888, -0.25, true)
      box(body, materials.dark, [0.06, 0.095, 0.42], -0.868, 0.414, 0, true)
      badge(body, id, -0.34, 0.866, 0, 0.35)
      for (const side of [-1, 1]) {
        const z = side * 0.3
        box(body, materials.steel, [0.16, 0.67, 0.08], 0.253, 0.43, z, true)
        box(body, materials.metal, [0.1, 0.62, 0.045], 0.325, 0.43, z, true)
        box(body, materials.dark, [0.27, 0.082, 0.025], -0.34, 0.52, side * 0.454, true)
        box(body, materials.green, [0.21, 0.024, 0.031], -0.35, 0.547, side * 0.47, true)
        box(lift, materials.steel, [0.11, 0.26, 0.115], 0.34, 0.19, z, true)
        box(lift, materials.steel, [1.15, 0.062, 0.143], 0.925, 0.064, side * 0.244, true)
        box(lift, materials.metal, [0.22, 0.041, 0.141], 1.43, 0.057, side * 0.244, true)
        wheels.push(wheel(body, -0.52, 0.157, side * 0.352, 0.15, 0.12))
        wheels.push(wheel(body, 1.23, 0.034, side * 0.244, 0.031, 0.092))
      }
      box(lift, materials.steel, [0.1, 0.125, 0.67], 0.355, 0.217, 0, true)
      for (const z of [-0.385, 0, 0.385]) {
        for (const x of [-0.41, 0.41]) box(payload, materials.woodDark, [0.19, 0.096, 0.108], x, 0.049, z)
      }
      for (const z of [-0.39, -0.195, 0, 0.195, 0.39]) {
        box(payload, materials.wood, [1.13, 0.044, 0.143], 0, 0.117, z)
      }
      if (!barePallet && (id === 'APT-01' || id === 'APT-03')) {
        box(payload, materials.crate, [0.99, 0.12, 0.75], 0, 0.194, 0, true)
        for (const side of [-1, 1]) {
          box(payload, materials.crate, [1.0, 0.26, 0.056], 0, 0.37, side * 0.351)
          box(payload, materials.crate, [0.055, 0.26, 0.75], side * 0.47, 0.37, 0)
          box(payload, materials.paper, [0.17, 0.087, 0.007], 0.23, 0.35, side * 0.383)
        }
        for (const x of [-0.28, 0, 0.28]) {
          box(payload, materials.steel, [0.22, 0.20, 0.49], x, 0.349, 0, true)
          for (const z of [-0.13, 0.13]) {
            box(payload, materials.metal, [0.12, 0.084, 0.095], x, 0.483, z, true)
          }
        }
      } else if (!barePallet) {
        for (const [x, size] of [[-0.262, 0.48], [0.259, 0.46]] as const) {
          box(payload, materials.box, [size, 0.45, 0.76], x, 0.364, 0, true)
          box(payload, materials.tape, [0.04, 0.009, 0.753], x, 0.591, 0)
          box(payload, materials.paper, [0.15, 0.094, 0.009], x - 0.07, 0.42, 0.381)
        }
        box(payload, materials.box, [0.68, 0.27, 0.59], -0.072, 0.724, 0.02, true)
        box(payload, materials.tape, [0.047, 0.007, 0.585], -0.07, 0.86, 0.02)
        box(payload, materials.paper, [0.13, 0.067, 0.008], 0.07, 0.75, 0.316)
      }
    } else {
      box(body, materials.rubber, [0.99, 0.13, 0.74], 0, 0.084, 0, true)
      box(body, materials.blue, [0.96, 0.18, 0.72], 0, 0.185, 0, true)
      box(body, materials.white, [0.87, 0.064, 0.63], 0, 0.279, 0, true)
      box(body, materials.dark, [0.053, 0.073, 0.33], 0.482, 0.16, 0, true)
      box(body, materials.green, [0.043, 0.025, 0.266], 0.499, 0.169, 0, true)
      box(body, materials.dark, [0.053, 0.065, 0.33], -0.483, 0.167, 0, true)
      box(body, materials.red, [0.036, 0.028, 0.103], -0.508, 0.173, 0, true)
      for (const side of [-1, 1]) {
        box(body, indicator, [0.16, 0.037, 0.027], 0.31, 0.236, side * 0.357, true)
      }
      for (const side of [-1, 1]) {
        box(body, materials.dark, [0.41, 0.046, 0.032], 0, 0.17, side * 0.356, true)
        box(body, materials.green, [0.28, 0.013, 0.039], 0, 0.187, side * 0.367, true)
        wheels.push(wheel(body, -0.066, 0.078, side * 0.303, 0.072, 0.101))
      }
      box(lift, materials.metal, [0.53, 0.035, 0.48], 0, 0.3225, 0, true)
      badge(lift, id, 0, 0.341, 0, 0.265)
      box(payload, materials.metal, [0.93, 0.037, 0.94], 0, 0.359, 0, true)
      if (openTote) {
        box(payload, materials.tote, [0.75, 0.046, 0.63], 0, 0.4, 0, true)
        for (const sign of [-1, 1]) {
          box(payload, materials.tote, [0.78, 0.24, 0.035], 0, 0.50, sign * 0.31)
          box(payload, materials.tote, [0.034, 0.24, 0.59], sign * 0.373, 0.50, 0)
          box(payload, materials.toteRim, [0.80, 0.044, 0.048], 0, 0.63, sign * 0.32)
          box(payload, materials.toteRim, [0.049, 0.044, 0.61], sign * 0.38, 0.63, 0)
        }
      } else {
        box(payload, materials.tote, [0.78, 0.33, 0.66], 0, 0.54, 0, true)
        box(payload, materials.toteRim, [0.82, 0.047, 0.7], 0, 0.717, 0, true)
      }
      if (['AMR-02', 'AMR-05', 'AMR-09', 'AMR-12'].includes(id)) {
        for (const x of [-0.42, 0.42]) for (const z of [-0.39, 0.39])
          box(payload, materials.steel, [0.036, 1.46, 0.036], x, 1.10, z)
        for (const h of [0.79, 1.30]) {
          box(payload, materials.metal, [0.88, 0.037, 0.82], 0, h, 0)
          box(payload, materials.tote, [0.72, 0.36, 0.63], 0, h + 0.20, 0, true)
          box(payload, materials.toteRim, [0.76, 0.034, 0.66], 0, h + 0.39, 0)
        }
      }
      box(payload, materials.paper, [0.193, 0.095, 0.011], 0.14, 0.545, 0.335, true)
      for (const z of [-0.333, 0.333]) {
        for (let x = -0.275; x <= 0.28; x += 0.11) {
          box(payload, materials.toteRim, [0.021, openTote ? 0.175 : 0.235, 0.025], x, 0.53, z, true)
        }
      }
    }
    for (const group of [body, lift, payload]) combineParts(group)
    return { body, lift, payload, wheels, indicator }
  }

  return { makeUnit, dispose() {
    for (const geometry of [cube, rounded, cylinder, panel, ...combinedGeometries]) geometry.dispose()
    Object.values(materials).forEach(material => material.dispose())
    indicators.forEach(material => material.dispose())
    for (const { material, texture } of badges.values()) {
      material.dispose()
      texture.dispose()
    }
  } }
}
