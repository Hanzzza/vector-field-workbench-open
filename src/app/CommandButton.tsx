import type { ComponentPropsWithRef, ReactNode } from 'react'

/** Keep each half of the caption legible while the shutter crosses the button. */
export function CommandButton({
  children,
  icon,
  primary = true,
  className = '',
  ...props
}: Omit<ComponentPropsWithRef<'button'>, 'children'> & {
  children: string
  icon?: ReactNode
  primary?: boolean
}) {
  return (
    <button {...props} className={className + (primary ? ' cta command' : '')}>
      {icon}
      {children}
      {primary && (
        <span className="shutter-mask" aria-hidden="true">
          <span className="shutter-caption" data-caption={children}>
            {icon}
          </span>
        </span>
      )}
    </button>
  )
}
