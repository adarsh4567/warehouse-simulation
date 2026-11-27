import { type ComponentPropsWithoutRef } from 'react'

const paths = {
  overview: 'M3 9.5 12 4l9 5.5-9 5.5-9-5.5Z M3 9.5v5L12 20l9-5.5v-5 M12 15v5',
  operations: 'M3 20V9l6 3V8l6 3V5h4l2 15H3Z M7 16h1m4 0h1m4 0h1',
  storage: 'M4 4h16v16H4z M4 9h16M4 15h16 M9 6h6M9 12h6M9 18h6',
  transfers: 'M4 8h15m-4-4 4 4-4 4 M20 16H5m4-4-4 4 4 4',
  top: 'M4 4h16v16H4z M4 11h16M11 4v16',
  focus: 'M9 4H4v5m11-5h5v5m0 6v5h-5m-6 0H4v-5 M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  angle: 'M4 11l8-6 8 6-8 6-8-6Z M4 16l8 5 8-5 M12 5v12',
  reset: 'M4 11a8 8 0 1 1 2 6 M4 5v6h6',
  pause: 'M9 5v14m6-14v14',
  play: 'm8 5 11 7-11 7V5Z',
  telemetry: 'M3 12h4l3-6 4 12 3-6h4',
  fullscreen: 'M9 4H4v5m11-5h5v5m0 6v5h-5m-6 0H4v-5',
  minimize: 'M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4',
  connect: 'M8 3v5m8-5v5M6 8h12v3a6 6 0 0 1-6 6v4 M12 17a6 6 0 0 1-6-6',
  disconnect: 'M5 3l14 18 M8 3v3m8-3v5h2v3c0 1.3-.4 2.5-1.1 3.5 M6 9v2a6 6 0 0 0 6 6v4',
  close: 'm6 6 12 12M18 6 6 18',
}

type IconName = keyof typeof paths

export function ControlIcon({ name }: { name: IconName }) {
  return <svg className="control-icon" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>
}

export function ControlButton({ icon, label, ...props }: Omit<ComponentPropsWithoutRef<'button'>, 'children' | 'className'> & {
  icon: IconName
  label: string
}) {
  return <button type="button" className="control-button" {...props}>
    <ControlIcon name={icon} />
    <span>{label}</span>
  </button>
}
