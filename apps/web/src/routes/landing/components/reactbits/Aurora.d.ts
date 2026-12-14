// Derivado de React Bits (https://github.com/DavidHDev/react-bits), Copyright (c) 2026 David Haz, MIT + Commons Clause; ver LICENSE-react-bits.md
import type { CSSProperties, JSX } from 'react'

/* Tipos do Aurora.jsx (React Bits), que é JavaScript. */
export type AuroraProps = {
  colorStops?: string[]
  amplitude?: number
  blend?: number
  speed?: number
  time?: number
  height?: number
  scale?: number
  glow?: number
  brightness?: number
  layers?: number
  direction?: 'top' | 'bottom'
  mouseInteraction?: boolean
  intro?: boolean
  opacity?: number
  lightMode?: boolean
  paused?: boolean
  /** limite de quadros por segundo (adaptação local; o original desenha a cada quadro) */
  fps?: number
  dpr?: number
  className?: string
  style?: CSSProperties
}

declare function Aurora(props: AuroraProps): JSX.Element
export default Aurora
