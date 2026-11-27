import { mkdirSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const root = 'protobuf/ros'
const destination = 'src/generated/proto'
const schemas = new Set()

function collect(file) {
  if (file.startsWith('google/protobuf/') || schemas.has(file)) return
  schemas.add(file)
  const source = readFileSync(join(root, file), 'utf8')
  for (const match of source.matchAll(/^\s*import\s+"([^"]+)";/gm)) collect(match[1])
}

collect('nav_msgs/Odometry.proto')
collect('seven_robotics_msgs/Battery.proto')
collect('telemetry/Battery.proto')
collect('telemetry/Odometry.proto')
mkdirSync(destination, { recursive: true })
execFileSync('protoc', [
  '-I', root, '--es_out', destination, '--es_opt=target=ts,import_extension=ts',
  ...schemas,
], { stdio: 'inherit' })
