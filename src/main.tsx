import { Component, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { WarehouseScene, type ClockView, type PresentationView, type RobotAngle } from './scene/WarehouseScene.tsx'
import { Simulation, stepSeconds, type RobotState } from './simulation/engine.ts'
import { consoleOdometry, defaultOdometryHz } from './telemetry/odometry.ts'
import { defaultBatteryHz, sampleTelemetry } from './telemetry/publish.ts'
import { WarehouseBridge } from './telemetry/bridge.ts'
import { TelemetryControls } from './telemetry/TelemetryControls.tsx'
import { ControlButton, ControlIcon } from './controls.tsx'
import './style.css'

const hostedDemo = import.meta.env.MODE === 'hosted-demo'

class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (this.state.failed) {
      return <div className="loading" role="alert">The warehouse could not load. Reload the page to try again.</div>
    }
    return this.props.children
  }
}

function DemoClock({ simulation, clock, active, broker }: {
  simulation: Simulation
  clock: ClockView
  active: boolean
  broker?: WarehouseBridge
}) {
  const publish = useMemo(() => {
    if (hostedDemo || !broker) return
    const value = import.meta.env.VITE_ODOMETRY_HZ
    const hz = value === undefined || value === '' ? defaultOdometryHz : Number(value)
    const batteryValue = import.meta.env.VITE_BATTERY_HZ
    const batteryHz = batteryValue === undefined || batteryValue === '' ? defaultBatteryHz : Number(batteryValue)
    const epochMs = Date.now()
    const log = consoleOdometry(hz, epochMs)
    const sample = sampleTelemetry(simulation, hz, epochMs, batteryHz)
    return () => {
      log(simulation)
      sample(simulation.tick, broker.connected ? broker.send : undefined)
    }
  }, [broker, simulation])

  useEffect(() => {
    if (!active) return
    let frame: number
    let previous = performance.now()
    let remaining = 0
    function visibilityChanged() {
      previous = performance.now()
      remaining = 0
    }
    function update(now: number) {
      const elapsed = Math.max(0, (now - previous) / 1000)
      previous = now
      if (!document.hidden) {
        remaining = Math.min(remaining + elapsed, stepSeconds * 10)
        while (remaining >= stepSeconds) {
          simulation.step()
          publish?.()
          remaining -= stepSeconds
        }
        clock.alpha = remaining / stepSeconds
      }
      frame = requestAnimationFrame(update)
    }
    document.addEventListener('visibilitychange', visibilityChanged)
    frame = requestAnimationFrame(update)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', visibilityChanged)
    }
  }, [simulation, clock, active, publish])

  return null
}

function App() {
  const [simulation] = useState(() => new Simulation(undefined, !hostedDemo && new URLSearchParams(location.search).get('mode') !== 'demo'))
  const [tracking, setTracking] = useState<{ enabled: boolean; robot?: RobotState }>({ enabled: true })
  const [angle, setAngle] = useState<RobotAngle>('three-quarter')
  const [broker] = useState(() => hostedDemo ? undefined : new WarehouseBridge(simulation, robot => {
    setTracking(current => current.enabled ? { enabled: true, robot } : current)
  }))
  const [clock] = useState<ClockView>(() => ({ alpha: 0 }))
  const [view, setView] = useState<PresentationView>({ mode: 'operations', reset: 0 })
  const [ready, setReady] = useState(false)
  const [paused, setPaused] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [fullscreenError, setFullscreenError] = useState(false)
  const onReady = useCallback(() => setReady(true), [])
  const focus = tracking.robot

  function selectView(mode: PresentationView['mode']) {
    setTracking(current => ({ enabled: current.enabled }))
    setView({ mode, reset: 0 })
  }

  useEffect(() => () => broker?.disconnect(), [broker])

  useEffect(() => {
    const changed = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [])

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
      setFullscreenError(false)
    } catch {
      setFullscreenError(true)
    }
  }

  return (
    <main className="demo" aria-label="Warehouse simulation">
      <DemoClock simulation={simulation} clock={clock} active={ready && !paused} broker={broker} />
      <div className="viewport">
        <SceneBoundary>
          <Suspense fallback={<p className="loading" role="status">Loading warehouse…</p>}>
            <WarehouseScene simulation={simulation} clock={clock} view={view} focus={focus} angle={angle} onReady={onReady} />
          </Suspense>
        </SceneBoundary>
      </div>
      <header className="control-panel">
        <div className="toolbar" role="group" aria-label="Warehouse controls">
          {fullscreenError && <span className="fullscreen-error" role="status">Full screen is unavailable.</span>}
          <div className="control-group" role="group" aria-label="Camera view">
            <ControlButton icon="overview" label="Overview" aria-pressed={!focus && view.mode === 'overview'} onClick={() => selectView('overview')} />
            <ControlButton icon="operations" label="Operations" aria-pressed={!focus && view.mode === 'operations'} onClick={() => selectView('operations')} />
            <ControlButton icon="storage" label="AS/RS racks" aria-pressed={!focus && view.mode === 'storage'} onClick={() => selectView('storage')} />
            <ControlButton icon="transfers" label="Transfers" aria-pressed={!focus && view.mode === 'handoff'} onClick={() => selectView('handoff')} />
            <ControlButton icon="top" label="Top view" aria-pressed={!focus && view.mode === 'top'} onClick={() => selectView('top')} />
          </div>
          <div className="control-group" role="group" aria-label="Simulation controls">
            {!hostedDemo && <ControlButton icon="focus" label="Auto-focus" aria-pressed={tracking.enabled}
              onClick={() => setTracking(current => ({ enabled: !current.enabled }))} />}
            {focus && <label className="control-button angle-control">
              <ControlIcon name="angle" />
              <span>Angle</span>
              <select aria-label="Robot camera angle" value={angle} onChange={event => setAngle(event.target.value as RobotAngle)}>
                <option value="three-quarter">Three-quarter</option>
                <option value="side">Side</option>
                <option value="overhead">Overhead</option>
              </select>
            </label>}
            <ControlButton icon="reset" label="Reset view" onClick={() => setView({ ...view, reset: view.reset + 1 })} />
            <ControlButton icon={paused ? 'play' : 'pause'} label={paused ? 'Resume' : 'Pause'} disabled={!ready} onClick={() => setPaused(!paused)} />
            {broker && <TelemetryControls broker={broker} taskMode={simulation.taskMode} />}
            {document.fullscreenEnabled && <ControlButton icon={fullscreen ? 'minimize' : 'fullscreen'}
              label={fullscreen ? 'Exit full screen' : 'Full screen'} onClick={() => void toggleFullscreen()} />}
          </div>
        </div>
      </header>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
