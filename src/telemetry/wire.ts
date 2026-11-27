const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

export function encodeTelemetry(robotId: string, stream: 'position' | 'battery', bytes: Uint8Array) {
  const id = encoder.encode(robotId)
  const frame = new Uint8Array(3 + id.length + bytes.length)
  frame.set([1, stream === 'position' ? 1 : 2, id.length])
  frame.set(id, 3)
  frame.set(bytes, 3 + id.length)
  return frame
}

export function decodeTelemetry(frame: Uint8Array) {
  const [version, kind, length] = frame
  if (version !== 1 || (kind !== 1 && kind !== 2) || length < 1 ||
    length > 32 || frame.length <= 3 + length || frame.length > 4096) throw new Error('Invalid telemetry frame.')
  return {
    robotId: decoder.decode(frame.subarray(3, 3 + length)),
    stream: kind === 1 ? 'position' : 'battery',
    bytes: frame.subarray(3 + length),
  } as const
}
