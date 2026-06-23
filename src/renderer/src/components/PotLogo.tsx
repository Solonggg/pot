import { useId } from 'react'

type PotLogoMarkProps = {
  className?: string
  title?: string
}

export function PotLogoMark({ className, title = 'Pot' }: PotLogoMarkProps): JSX.Element {
  const uid = useId().replace(/:/g, '')

  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      role="img"
      aria-labelledby={`${uid}-title`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <title id={`${uid}-title`}>{title}</title>
      <path data-logo-part="hex-shell" d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z" />
      <path data-logo-part="relic-core" d="m8 10 4-2 4 2-4 2zM12 12v5" />
    </svg>
  )
}
