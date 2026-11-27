import { useEffect, useRef, useState } from 'react'
import { type ConnectionStatus, type WarehouseBridge } from './bridge.ts'
import { ControlButton } from '../controls.tsx'

export function TelemetryControls({ broker, taskMode }: { broker: WarehouseBridge; taskMode: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [status, setStatus] = useState<ConnectionStatus>('Offline')
  const active = status !== 'Offline' && status !== 'Simulation already connected'

  useEffect(() => {
    if (taskMode) broker.connect(setStatus)
  }, [broker, taskMode])

  function disconnect() {
    broker.disconnect()
    setStatus('Offline')
  }

  return <>
    <ControlButton icon="telemetry" label="Telemetry" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()} />
    <dialog ref={dialog} className="telemetry" aria-labelledby="telemetry-heading">
      <h2 id="telemetry-heading">RabbitMQ telemetry</h2>
      <p role="status">{status}</p>
      <div className="telemetry-actions">
        {active
          ? <ControlButton key="disconnect" icon="disconnect" label="Disconnect" onClick={disconnect} />
          : <ControlButton key="connect" icon="connect" label="Connect" onClick={() => broker.connect(setStatus)} />}
        <ControlButton icon="close" label="Close" onClick={() => dialog.current?.close()} />
      </div>
    </dialog>
  </>
}
