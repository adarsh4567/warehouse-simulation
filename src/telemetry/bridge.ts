import { type RobotState, type Simulation } from '../simulation/engine.ts'
import { type RobotTask, type TaskResult } from '../simulation/tasks.ts'
import { type TelemetrySample } from './publish.ts'
import { encodeTelemetry } from './wire.ts'

export type ConnectionStatus = 'Offline' | 'Connecting' | 'Reconnecting' |
  'Bridge connected · RabbitMQ offline' | 'Connected' | 'Simulation already connected'

export class WarehouseBridge {
  private socket?: WebSocket
  private retry?: ReturnType<typeof setTimeout>
  private ready = false
  private readonly sessionId = crypto.randomUUID()

  constructor(private readonly simulation: Simulation, private readonly focus: (robot: RobotState) => void) {}

  get connected() { return this.ready && this.socket?.readyState === WebSocket.OPEN }

  connect(report: (status: ConnectionStatus) => void) {
    if (this.socket || this.retry) return
    let delay = 1000
    const open = () => {
      this.retry = undefined
      const url = new URL('/ws', window.location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      const socket = new WebSocket(url)
      this.socket = socket
      socket.onopen = () => socket.send(JSON.stringify({
        type: 'hello', version: 1, sessionId: this.sessionId, taskMode: this.simulation.taskMode,
      }))
      socket.onmessage = event => {
        if (this.socket !== socket || typeof event.data !== 'string') return
        const message = JSON.parse(event.data)
        if (message.type === 'status') {
          delay = 1000
          this.ready = message.broker === true
          report(this.ready ? 'Connected' : 'Bridge connected · RabbitMQ offline')
        } else if (message.type === 'task') {
          const robot = this.simulation.dispatchTask(message.task as RobotTask, this.sendResult)
          if (robot) this.focus(robot)
        }
      }
      socket.onclose = event => {
        if (this.socket !== socket) return
        this.socket = undefined
        this.ready = false
        if (event.code === 4009) {
          report('Simulation already connected')
          return
        }
        report('Reconnecting')
        this.retry = setTimeout(open, delay)
        delay = Math.min(delay * 2, 15000)
      }
    }
    report('Connecting')
    open()
  }

  disconnect() {
    clearTimeout(this.retry)
    this.retry = undefined
    const socket = this.socket
    this.socket = undefined
    this.ready = false
    socket?.close()
  }

  private sendResult = (result: TaskResult) => {
    if (this.socket?.readyState === WebSocket.OPEN)
      this.socket.send(JSON.stringify({ type: 'task_result', result }))
  }

  send = ({ robotId, stream, bytes }: TelemetrySample) => {
    if (!this.connected || !this.socket || this.socket.bufferedAmount > 256 * 1024) return
    this.socket.send(encodeTelemetry(robotId, stream, bytes))
  }
}
