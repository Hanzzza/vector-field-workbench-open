import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

type RailArea = 'view' | 'display' | 'slice' | 'analysis' | 'bounds' | 'output'
export const RailContext = createContext<Partial<Record<RailArea, HTMLElement | null>>>({})

export function RailTools({ area, children }: { area: RailArea; children: ReactNode }) {
  const slot = useContext(RailContext)[area]
  return slot ? createPortal(children, slot) : null
}
