import { createContext, useContext, type ComponentType } from 'react'

export type PointProps = { field: string; label: string; className?: string }
export const Editing = createContext<ComponentType<PointProps> | null>(null)

/** The public route never supplies an editor. */
export function EditPoint(props: PointProps) {
  const Point = useContext(Editing)
  return Point ? <Point {...props}/> : null
}
