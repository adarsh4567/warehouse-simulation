import {
  BoxGeometry, CanvasTexture, Color, Euler, Group, InstancedMesh, Matrix4,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion,
  RepeatWrapping, SRGBColorSpace, Vector2, Vector3, type Texture,
} from 'three'
import {
  asrsAisles, assemblyCells, bridge, conveyors, facility, fleet, materialStaging,
  lineSideCarts, operatorDesks, rackBays, stationPose, type Side,
} from '../simulation/scenario.ts'

import { shuttleGrid } from '../simulation/supply.ts'

type Dimensions = [number, number, number]

export function buildWarehouse(diffuse: Texture, roughness: Texture, normal: Texture) {
  const group = new Group()
  const geometry = new BoxGeometry()
  for (const texture of [diffuse, roughness, normal]) {
    texture.wrapS = texture.wrapT = RepeatWrapping
    texture.repeat.set(21, 14)
    texture.anisotropy = 8
  }
  diffuse.colorSpace = SRGBColorSpace
  const floorGeometry = new PlaneGeometry(facility.length, facility.width)
  const floorMaterial = new MeshStandardMaterial({
    color: '#303c56', roughness: 0.59, metalness: 0.16, roughnessMap: roughness,
    bumpMap: diffuse, bumpScale: 0.012,
    normalMap: normal, normalScale: new Vector2(0.20, 0.20),
  })
  const floor = new Mesh(floorGeometry, floorMaterial)
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  group.add(floor)

  const batches = new Map<string, { material: MeshStandardMaterial; matrices: Matrix4[]; colors: Color[] }>()
  const position = new Vector3()
  const scale = new Vector3()
  const rotation = new Quaternion()
  const euler = new Euler()
  const materials = {
    painted: new MeshStandardMaterial({ roughness: 0.62, metalness: 0.12 }),
    steel: new MeshStandardMaterial({ roughness: 0.38, metalness: 0.55 }),
    wood: new MeshStandardMaterial({ roughness: 0.9 }),
    lamp: new MeshStandardMaterial({ emissive: '#fff6db', emissiveIntensity: 2, roughness: 0.3 }),
  }

  function box(x: number, height: number, z: number, size: Dimensions, color: string,
    surface: keyof typeof materials = 'painted', yaw = 0, roll = 0, castShadow = true) {
    const key = surface + String(castShadow)
    let batch = batches.get(key)
    if (!batch) {
      batch = { material: materials[surface], matrices: [], colors: [] }
      batches.set(key, batch)
    }
    batch.matrices.push(new Matrix4().compose(position.set(x, height, z),
      rotation.setFromEuler(euler.set(0, yaw, roll)), scale.set(...size)))
    batch.colors.push(new Color(color))
  }

  const signs: { texture: CanvasTexture; mesh: Mesh<PlaneGeometry, MeshBasicMaterial> }[] = []
  function label(text: string, x: number, height: number, z: number, width: number,
    background: string, flat = false, yaw = 0) {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 144
    const context = canvas.getContext('2d')!
    context.fillStyle = background
    context.fillRect(0, 0, 512, 144)
    context.fillStyle = '#f9fbf2'
    context.font = '700 62px sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(text, 256, 75, 470)
    const texture = new CanvasTexture(canvas)
    texture.colorSpace = SRGBColorSpace
    texture.anisotropy = 8
    const mesh = new Mesh(new PlaneGeometry(width, width * 144 / 512),
      new MeshBasicMaterial({ map: texture, polygonOffset: true, polygonOffsetFactor: -2 }))
    mesh.position.set(x, height, z)
    mesh.rotation.set(flat ? -Math.PI / 2 : 0, 0, yaw)
    signs.push({ texture, mesh })
    group.add(mesh)
  }

  const metal = '#77899d'
  const wall = '#67748d'
  const trim = '#2c394e'
  const safety = '#edb34f'
  box(0, -0.84, 0, [310, 0.2, 310], '#95a9ce', 'painted', 0, 0, false)
  box(0, -0.57, 0, [81, 0.37, 62], '#48546e', 'painted', 0, 0, false)
  box(0, -0.20, 0, [60.4, 0.39, 40.4], '#313f59', 'steel')
  for (const side of [-1, 1]) {
    box(0, -0.37, side * 30.45, [80.1, 0.025, 0.12], '#d5dded')
    box(side * 39.95, -0.37, 0, [0.12, 0.025, 60.9], '#d5dded')
    for (let x = -37; x <= 37; x += 5) box(x, -0.37, side * 26.1, [2.1, 0.025, 0.12], '#c7d5e7')
    for (let z = -23; z <= 23; z += 5) box(side * 35.3, -0.37, z, [0.12, 0.025, 2.1], '#c7d5e7')
  }
  // Two window ribbons open up the cutaway and admit light from the yard.
  for (const west of [false, true]) {
    const span = west ? 40 : 60
    const section = (along: number, h: number, size: Dimensions, color: string, inset = 0) =>
      west ? box(-30.12 + inset, h, along, [size[2], size[1], size[0]], color, 'painted', 0, 0, false)
        : box(along, h, -20.12 + inset, size, color, 'painted', 0, 0, false)
    section(0, 2.53, [span, 5.06, 0.24], wall)
    section(0, 6.99, [span, 0.36, 0.25], wall)
    section(0, 5.05, [span, 0.11, 0.31], trim, 0.04)
    section(0, 6.80, [span, 0.09, 0.31], trim, 0.04)
    section(0, 0.28, [span, 0.56, 0.28], trim)
    for (let p = -span / 2; p <= span / 2; p += 2.5) {
      section(p, 5.92, [0.075, 1.8, 0.22], trim)
      if (p % 5 === 0) {
        section(p, 3.48, [0.19, 6.98, 0.25], '#455368', 0.07)
        section(p + 1.2, 4.76, [1.56, 0.075, 0.12], '#d9ebf7', 0.18)
      }
    }
  }

  function barrier(x: number, z: number, width: number, yaw = 0) {
    const dx = Math.cos(yaw) * width * 0.5
    const dz = -Math.sin(yaw) * width * 0.5
    for (const direction of [-1, 1]) {
      box(x + dx * direction, 0.49, z + dz * direction, [0.11, 0.98, 0.11], safety)
      box(x + dx * direction, 0.024, z + dz * direction, [0.24, 0.046, 0.22], '#4e4e3e')
    }
    for (const height of [0.38, 0.76]) box(x, height, z, [width, 0.09, 0.09], safety, 'painted', yaw)
  }

  // Loading doors and bumpers.
  for (const [index, x] of [-24.6, -19.6, 19.7, 24.7].entries()) {
    box(x, 2.08, -19.74, [3.55, 4.15, 0.32], '#58625f', 'steel')
    box(x, 1.95, -19.53, [3.25, 3.9, 0.11], '#a1a9a3', 'painted')
    for (let h = 0.22; h < 3.85; h += 0.21) box(x, h, -19.46, [3.25, 0.021, 0.034], '#6e7773', 'steel')
    for (const sign of [-1, 1]) {
      box(x + sign * 1.81, 0.49, -19.1, [0.15, 1.0, 0.15], safety)
      box(x + sign * 1.02, 0.18, -19.29, [0.27, 0.34, 0.24], '#292e2c')
    }
    label('DOCK ' + (index + 1), x, 4.6, -19.46, 2, '#304b4e')
  }

  function rack(x: number, z: number, width: number, index: number, height = 4.85) {
    const depth = 1.48
    for (const direction of [-1, 1]) {
      const side = x + direction * width / 2
      for (const face of [-1, 1]) {
        box(side, height / 2, z + face * depth / 2, [0.105, height, 0.12], '#2b4665', 'steel')
        box(side, 0.04, z + face * depth / 2, [0.23, 0.08, 0.25], '#a29c67', 'steel')
      }
      for (const h of [0.55, 1.65, 2.8, 3.95]) box(side, h, z, [0.064, 0.085, depth], '#578086', 'steel')
    }
    for (const [level, h] of [0.45, 1.61, 2.77, 3.93].entries()) {
      box(x, h, z, [width, 0.09, depth], '#877d6b', 'wood')
      for (const face of [-1, 1]) box(x, h, z + face * depth / 2, [width, 0.12, 0.11], '#526986', 'steel')
      for (let slot = 0; slot < Math.floor(width / 0.85); slot++) {
        if ((slot + index * 3 + level * 7) % 11 === 0) continue
        const offset = x - width / 2 + 0.52 + slot * 0.85
        const tall = 0.43 + ((index * 19 + slot * 13 + level * 7) % 21) / 50
        if ((index + level) % 3 === 1) {
          box(offset, h + 0.23, z, [0.73, 0.34, 0.96], '#477aa7')
          box(offset, h + 0.408, z, [0.77, 0.045, 1.0], '#78a7cf')
          box(offset, h + 0.433, z, [0.65, 0.009, 0.88], '#355676')
          box(offset, h + 0.27, z + 0.482, [0.21, 0.08, 0.014], '#dbe6eb')
          continue
        }
        box(offset, h + 0.075, z, [0.7, 0.09, 1.02], '#857257', 'wood')
        box(offset, h + 0.12 + tall / 2, z, [0.67, tall, 0.94],
          ['#b98b57', '#d1a475', '#bd9c73', '#a98c6c'][((slot + index + level) % 4)], 'wood')
        box(offset, h + 0.255, z + 0.474, [0.2, 0.09, 0.011], '#e4dfcf', 'wood')
        box(offset, h + 0.12 + tall, z, [0.048, 0.008, 0.946], '#9e7649', 'wood')
      }
    }
  }
  for (const { x, y, width, index } of rackBays) rack(x, -y, width, index)
  label('COMPONENT STORAGE', -1.6, 5.75, -19.42, 5.8, '#315359')

  function conveyor(x: number, z: number) {
    box(x, 0.8, z, [5.5, 0.18, 1.08], '#415350', 'steel')
    for (const edge of [-0.54, 0.54]) box(x, 0.95, z + edge, [5.65, 0.1, 0.075], '#667d78', 'steel')
    for (let i = 0; i < 29; i++) box(x - 2.7 + i * 0.19, 0.94, z, [0.095, 0.09, 1.04], '#80928e', 'steel')
    for (const dx of [-2.24, 0, 2.24]) {
      for (const dz of [-0.45, 0.45]) box(x + dx, 0.4, z + dz, [0.085, 0.8, 0.085], '#526862', 'steel')
      box(x + dx, 0.35, z, [0.058, 0.07, 1.0], '#526862', 'steel')
    }
    box(x + 1.2, 1.24, z, [0.74, 0.57, 0.76], '#ae8d65', 'wood')
    box(x + 1.2, 1.515, z, [0.08, 0.015, 0.76], '#896a4a', 'wood')
  }

  for (const { x, y, barrierY } of conveyors) {
    conveyor(x, -y)
    if (barrierY !== undefined) barrier(x, -barrierY, 5.3)
  }

  function mark(x: number, z: number, width: number, depth: number, yaw: number, color: string) {
    for (const sign of [-1, 1]) {
      box(x + Math.sin(yaw) * depth / 2 * sign, 0.006, z + Math.cos(yaw) * depth / 2 * sign,
        [width, 0.008, 0.055], color, 'painted', yaw, 0, false)
      box(x + Math.cos(yaw) * width / 2 * sign, 0.006, z - Math.sin(yaw) * width / 2 * sign,
        [0.055, 0.008, depth], color, 'painted', yaw, 0, false)
    }
  }
  for (const assignment of fleet) {
    if (assignment.parked) {
      const { x, y } = assignment.track.pose(0)
      mark(x, -y, 1.55, 1.23, Math.PI / 2, '#d9b258')
      box(x, 0.42, -y - 0.91, [0.88, 0.84, 0.36], '#366c6c')
      box(x, 0.64, -y - 0.71, [0.19, 0.048, 0.036], '#a9efbd', 'lamp')
      continue
    }
    for (const side of [0, 1] as const satisfies readonly Side[]) {
      const { x, y, yaw } = stationPose(assignment, side)
      const z = -y
      const isApt = assignment.kind === 'APT'
      mark(x, z, isApt ? 1.58 : 1.28, isApt ? 1.38 : 1.22, yaw, isApt ? '#e7bd5f' : '#8fbdb8')
      if (!isApt) {
        for (const direction of [-1, 1]) {
          const dx = Math.sin(yaw) * 0.485 * direction
          const dz = Math.cos(yaw) * 0.485 * direction
          box(x + dx, 0.31, z + dz, [1.03, 0.061, 0.095], '#487775', 'steel', yaw)
          for (const end of [-1, 1]) {
            box(x + dx + Math.cos(yaw) * end * 0.43, 0.15,
              z + dz - Math.sin(yaw) * end * 0.43, [0.09, 0.3, 0.09], '#46645e', 'steel', yaw)
          }
        }
      }
    }
  }
  for (const aisle of asrsAisles) {
    const g = shuttleGrid
    const side = aisle.id === 'A' ? 1 : -1
    const z = -aisle.y
    const gridZ = (offset: number) => z - side * offset
    const gridEnd = Math.max(...g.slotX) + 0.49
    const gridStart = g.inletX - 0.47
    for (const rail of [-0.33, 0.33]) {
      box((gridStart + gridEnd) / 2, g.railHeight - 0.044, gridZ(g.lane + rail),
        [gridEnd - gridStart, 0.088, 0.14], '#8297a9', 'steel')
    }
    for (const gx of [g.inletX, ...g.slotX]) {
      for (const rail of [-0.40, 0.40]) {
        box(gx + rail, g.railHeight - 0.049, gridZ((g.berth + g.lane) / 2),
          [0.13, 0.092, g.berth - g.lane + 0.70], '#839bae', 'steel')
      }
      box(gx, 0.8, gridZ(g.lane), [0.12, 1.6, 0.12], '#304a62', 'steel')
      box(gx, 1.54, gridZ(g.lane), [0.15, 0.12, 0.82], '#465f78', 'steel')
    }
    const rollerBed = (gx: number, offset: number, width: number, depth: number) => {
      box(gx, g.loadHeight - 0.22, gridZ(offset), [width, 0.12, depth], trim, 'steel')
      for (let dz = -depth / 2 + 0.065; dz < depth / 2; dz += 0.13)
        box(gx, g.loadHeight - 0.165, gridZ(offset + dz), [width, 0.024, 0.066], '#9db1c2', 'steel')
    }
    for (const sx of g.slotX) rollerBed(sx, g.bin, 0.82, 0.78)
    rollerBed(g.magazineX, g.lane, 0.82, 0.66)
    rollerBed(g.inletX, 0.14, 0.76, 0.70)
    const endX = aisle.transferX - g.outletRun
    const slope = Math.atan2(0.30 - g.loadHeight, endX - g.inletX)
    const length = Math.hypot(endX - g.inletX, 0.30 - g.loadHeight)
    const cx = (endX + g.inletX) / 2
    const h = (g.loadHeight + 0.30) / 2 - 0.155
    for (const dz of [-0.34, 0.34])
      box(cx, h + 0.028, z + dz, [length, 0.13, 0.055], '#436077', 'steel', 0, slope)
    for (let i = 0; i <= 34; i++) {
      const t = i / 34
      box(g.inletX + t * (endX - g.inletX), g.loadHeight + t * (0.30 - g.loadHeight) - 0.181,
        z, [0.09, 0.050, 0.64], '#9eb0be', 'steel', 0, slope)
    }
    for (const t of [0.02, 0.45, 0.86]) {
      const height = g.loadHeight + t * (0.30 - g.loadHeight) - 0.22
      box(g.inletX + t * (endX - g.inletX), height / 2, z, [0.115, height, 0.47], trim, 'steel')
    }
    box(endX + 0.12, 0.114, z, [0.26, 0.06, 0.62], metal, 'steel')
    const x = aisle.transferX
    mark(x, z, 1.45, 1.36, 0, aisle.color)
    label('AS/RS ' + aisle.id, x - 0.76, 0.014, z + 0.8, 2.2, '#275468', true)
    for (const portalX of [bridge.palletX, bridge.kitX]) {
      for (const side of [-1, 1]) {
        box(portalX, 1.48, z + side * bridge.postOffset, [0.28, 2.96, 0.22], '#3a5966', 'steel')
        box(portalX, 0.34, z + side * bridge.postOffset, [0.31, 0.67, 0.27], safety)
      }
      box(portalX, 2.98, z, [0.30, 0.18, 2.0], '#416071', 'steel')
    }
    const middle = (bridge.palletX + bridge.kitX) * 0.5
    box(middle, 3.03, z, [bridge.kitX - bridge.palletX + 0.32, 0.19, 0.45], '#4c6975', 'steel')
    label('PALLET TO TOTE ' + aisle.id, middle, 3.08, z + 0.242, 3.2, '#305966')
    mark(bridge.kitX, z, 1.36, 1.63, 0, aisle.color)
    for (let offset = 0; offset < 13; offset++) {
      const laneX = x + 1.4 + offset * 1.27
      box(laneX, 0.008, z + 0.7, [0.59, 0.01, 0.043], aisle.color, 'painted', 0, 0, false)
      box(laneX, 0.008, z - 0.7, [0.59, 0.01, 0.043], aisle.color, 'painted', 0, 0, false)
    }
  }
  label('AS/RS STORAGE', -27.9, 4.14, -19.94, 2.85, '#275468')
  barrier(-27, -5.92, 3.4)

  for (const stock of materialStaging) {
    const { x, y, halfX, halfY } = stock
    box(x, 0.004, -y, [2 * halfX, 0.007, 2 * halfY], '#647272', 'painted', 0, 0, false)
    mark(x, -y, 2 * halfX, 2 * halfY, 0, safety)
    label(stock.label, x, 0.013, -y + halfY * 0.65, 2.75, '#365351', true)
    if (stock.label === 'OUTBOUND') continue
    const loadZ = -y - Math.min(0.28, halfY * 0.2)
    for (let i = 0; i < 4; i++) {
      const dx = x - 2.04 + 1.36 * i
      for (const shift of [-0.34, 0.0, 0.34]) {
        box(dx, 0.074, loadZ + shift, [1.17, 0.135, 0.14], '#a1835b', 'wood')
      }
      if (stock.label === 'RAW STOCK' || stock.label === 'CASTINGS') {
        for (let j = 0; j < 3; j++) {
          box(dx, 0.22 + j * 0.13, loadZ, [1.15, 0.11, 0.83], ['#596968', '#718281', '#697976'][j], 'steel')
          box(dx + 0.48, 0.224 + j * 0.13, loadZ, [0.065, 0.117, 0.835], '#324249', 'steel')
        }
      } else {
        const height = 0.48 + i % 3 * 0.19
        box(dx, 0.14 + height / 2, loadZ, [0.98, height, 0.78],
          stock.label === 'MACHINED PARTS' ? '#637e6b' : '#367787')
        box(dx, 0.145 + height / 2, loadZ + 0.395, [0.25, 0.11, 0.013], '#ebe8d4')
        box(dx, 0.143 + height, loadZ, [0.06, 0.009, 0.77], '#7e7869')
      }
    }
  }

  for (const [index, { x, y }] of lineSideCarts.entries()) {
    const z = -y
    for (const dx of [-0.69, 0.69]) for (const dz of [-0.35, 0.35]) {
      box(x + dx, 0.10, z + dz, [0.13, 0.20, 0.07], '#232c3b')
      box(x + dx, 0.98, z + dz, [0.042, 1.67, 0.042], trim, 'steel')
    }
    for (const h of [0.24, 0.95, 1.67]) {
      box(x, h, z, [1.44, 0.052, 0.78], '#5e7289', 'steel')
      for (const dx of [-0.46, 0, 0.46]) {
        if (h > 1.5 && (index + Math.round(dx * 2)) % 3 === 0) continue
        const bulk = index % 3 === 0
        box(x + dx, h + 0.19, z, [0.44, 0.325, 0.66], bulk ? '#d4ab76' : '#4688ba')
        box(x + dx, h + 0.36, z, [bulk ? 0.055 : 0.46, 0.024, 0.68], bulk ? '#edcc95' : '#79a6ca')
        box(x + dx, h + 0.23, z + 0.333, [0.14, 0.065, 0.011], '#e3e9e9')
      }
    }
  }
  for (const { x, y } of operatorDesks) {
    box(x, 0.88, -y, [2.92, 0.08, 0.86], '#76899e', 'steel')
    box(x + 1.12, 0.42, -y, [0.56, 0.84, 0.73], '#3f5269')
    for (const dz of [-0.31, 0.31]) box(x - 1.28, 0.43, -y + dz, [0.07, 0.86, 0.07], trim, 'steel')
    for (const h of [0.27, 0.47, 0.67]) box(x + 1.12, h, -y + 0.38, [0.37, 0.032, 0.032], metal, 'steel')
  }
  for (const cell of assemblyCells) {
    if (cell.kit) {
      const [kx, ky] = cell.kit
      box(kx, 0.46, -ky, [1.48, 0.09, 0.73], '#5c7374', 'steel')
      box(kx, 0.14, -ky, [1.39, 0.085, 0.68], '#415e5d', 'steel')
      for (const dx of [-0.62, 0.62]) {
        for (const dz of [-0.29, 0.29]) box(kx + dx, 0.24, -ky + dz, [0.077, 0.49, 0.077], '#5a7779', 'steel')
      }
      for (const dx of [-0.5, 0, 0.5]) {
        box(kx + dx, 0.595, -ky, [0.4, 0.185, 0.48], '#446f7a')
        box(kx + dx, 0.614, -ky + 0.246, [0.19, 0.07, 0.012], '#ebead9')
      }
      label('KIT SUPPLY', kx, 0.013, -ky + 0.68, 1.72, '#365b60', true)
    }

    const [x, y] = cell.benchCenter
    const z = -y
    const approach = Math.sign(cell.benchFeet[1] - y)
    box(x, 0.004, z, [2.72, 0.007, 1.53], '#435f61', 'painted', 0, 0, false)
    mark(x, z, 2.72, 1.53, 0, '#b5c1ab')
    box(x, 0.899, z, [2.24, 0.081, 0.84], '#485c5d', 'steel')
    box(x, 0.943, z, [2.2, 0.026, 0.8], '#9a9a82')
    for (const dx of [-1.0, 1.0]) {
      for (const dz of [-0.32, 0.32]) box(x + dx, 0.445, z + dz, [0.08, 0.89, 0.07], '#4d6264', 'steel')
      box(x + dx, 1.475, z + approach * 0.34, [0.075, 1.13, 0.072], '#52696c', 'steel')
    }
    box(x, 1.45, z + approach * 0.34, [2.02, 0.39, 0.056], '#647b7c', 'steel')
    box(x, 1.69, z + approach * 0.28, [2.13, 0.075, 0.21], '#3e5456')
    box(x, 1.646, z + approach * 0.25, [1.32, 0.022, 0.13], '#d6f5ee', 'lamp', 0, 0, false)
    box(x + 0.78, 0.43, z + approach * 0.04, [0.5, 0.72, 0.67], '#345c63')
    for (const height of [0.27, 0.43, 0.59, 0.72]) {
      box(x + 0.78, height, z - approach * 0.31, [0.36, 0.025, 0.036], metal, 'steel')
    }
    for (const offset of [-0.84, -0.53, 0.62]) {
      box(x + offset, 1.026, z + approach * 0.17, [0.2, 0.14, 0.24], offset < -0.7 ? '#c0753a' : '#456e84')
    }
    box(x, 1.905, z + approach * 0.34, [2.02, 0.37, 0.07], '#31555a')
    label(cell.name.toUpperCase(), x, 1.905, z + approach * 0.34 + 0.039, 1.99, '#31555a')
    const [ox, oy] = cell.outfeed
    // Cartons travel into the open-ended packing hood.
    for (const sign of [-1, 1]) {
      box(ox, 1.21, -oy + sign * 0.48, [0.71, 0.75, 0.075], '#4b676c')
    }
    box(ox, 1.576, -oy, [0.71, 0.10, 1.04], '#526e75')
    box(ox, 1.51, -oy + 0.526, [0.56, 0.074, 0.012], '#a8e2b1', 'lamp', 0, 0, false)
  }

  label('RAW MATERIAL TRANSFER', -6.7, 0.011, 3.38, 4.4, '#7d632e', true)
  for (let x = -25; x < 25; x += 1.85) {
    for (const z of [0.82, 3.75, 7.9, 11.9, 16.18]) {
      if (Math.abs(x - 0.7) < 1.9 && z < 4) continue
      box(x, 0.007, z, [0.78, 0.008, 0.049], '#cbac58', 'painted', 0, 0, false)
    }
  }
  for (const x of [-0.13, 1.53]) {
    box(x, 0.007, 2.15, [0.055, 0.008, 2.94], '#d9bd72', 'painted', 0, 0, false)
  }
  for (const z of [1.1, 1.48, 2.84, 3.22]) {
    box(0.7, 0.008, z, [1.46, 0.009, 0.114], '#c5b278', 'painted', 0, 0, false)
  }
  for (let x = -27; x <= 27; x += 1.25) {
    box(x, 0.005, 15.9, [0.66, 0.009, 0.105], '#d9b255', 'painted', 0, 0, false)
    box(x, 0.005, 18.1, [0.66, 0.009, 0.105], '#d9b255', 'painted', 0, 0, false)
  }
  for (let x = -25; x <= 25; x += 8.3) {
    box(x, 0.004, 0, [0.013, 0.006, 39.8], '#898981', 'painted', 0, 0, false)
  }
  for (const z of [-16.2, -8.1, 0.2, 8.25, 16.3]) {
    box(0, 0.004, z, [59.8, 0.006, 0.014], '#888a81', 'painted', 0, 0, false)
  }

  for (const [key, batch] of batches) {
    const instances = new InstancedMesh(geometry, batch.material, batch.matrices.length)
    batch.matrices.forEach((matrix, index) => {
      instances.setMatrixAt(index, matrix)
      instances.setColorAt(index, batch.colors[index])
    })
    instances.castShadow = key.endsWith('true')
    instances.receiveShadow = true
    group.add(instances)
  }

  return { group, dispose() {
    floorGeometry.dispose()
    floorMaterial.dispose()
    geometry.dispose()
    group.children.forEach(object => { if (object instanceof InstancedMesh) object.dispose() })
    Object.values(materials).forEach(material => material.dispose())
    for (const { texture, mesh } of signs) {
      texture.dispose()
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  } }
}
