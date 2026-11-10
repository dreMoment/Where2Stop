import type { ButtonHTMLAttributes, ReactNode } from 'react'

export type Tone = 'plain' | 'dark' | 'water' | 'grocery' | 'warn' | 'strava' | 'danger'

const tones: Record<Tone, string> = {
  plain: 'bg-white text-black border-black',
  dark: 'bg-black text-white border-black',
  water: 'bg-[#1d4ed8] text-white border-black',
  grocery: 'bg-[#15803d] text-white border-black',
  warn: 'bg-[#b45309] text-white border-black',
  strava: 'bg-white text-black border-black border-l-[14px] border-l-[#fc4c02]',
  danger: 'bg-white text-[#991b1b] border-[#991b1b]',
}

export type Size = 'xl' | 'lg' | 'md' | 'sm'

const sizes: Record<Size, string> = {
  xl: 'min-h-20 px-4 py-3 text-2xl',
  lg: 'min-h-16 px-4 py-3 text-xl',
  md: 'min-h-14 px-3 py-2 text-lg',
  sm: 'min-h-11 px-3 py-1.5 text-base',
}

export function BigButton({
  tone = 'plain',
  size = 'lg',
  align = 'left',
  className = '',
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: Tone
  size?: Size
  align?: 'left' | 'center'
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={`w-full ${align === 'center' ? 'text-center' : 'text-left'} font-black leading-tight border-4 rounded-none cursor-pointer active:translate-y-px disabled:cursor-not-allowed disabled:opacity-40 ${sizes[size]} ${tones[tone]} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}

export function FileButton({
  accept,
  multiple,
  onFiles,
  tone = 'plain',
  className = '',
  children,
}: {
  accept: string
  multiple?: boolean
  onFiles: (files: File[]) => void | Promise<void>
  tone?: Tone
  className?: string
  children: ReactNode
}) {
  return (
    <label
      className={`flex w-full min-h-16 items-center px-4 py-3 text-left text-xl font-black leading-tight border-4 cursor-pointer focus-within:outline-4 focus-within:outline-offset-2 focus-within:outline-[#2563eb] ${tones[tone]} ${className}`}
    >
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        onChange={(e) => {
          const list = e.target.files
          if (!list || list.length === 0) return
          void Promise.resolve(onFiles(Array.from(list))).catch(() => undefined)
          e.target.value = ''
        }}
      />
      {children}
    </label>
  )
}

/** Sticky screen header: back button on the left, optional action on the right. */
export function TopBar({
  backLabel,
  onBack,
  right,
}: {
  backLabel: string
  onBack: () => void
  right?: ReactNode
}) {
  return (
    <div className="safe-x safe-top sticky top-0 z-[1100] -mx-3 -mt-3 mb-1 flex items-stretch gap-2 border-b-4 border-black bg-white pb-2">
      <button
        type="button"
        onClick={onBack}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-2 border-4 border-black bg-white px-3 text-left text-lg font-black leading-tight cursor-pointer active:translate-y-px"
      >
        <span aria-hidden className="text-2xl leading-none">
          ←
        </span>
        <span className="truncate uppercase">{backLabel}</span>
      </button>
      {right}
    </div>
  )
}

/** "46.6 km · 6 water · 5 grocery" that wraps between facts, never inside one. */
export function Facts({ items, className = '' }: { items: Array<string | null | false | undefined>; className?: string }) {
  const parts = items.filter((item): item is string => Boolean(item))
  return (
    <span className={className}>
      {parts.map((part, index) => (
        <span key={`${index}-${part}`}>
          <span className="inline-block whitespace-nowrap">
            {part}
            {index < parts.length - 1 ? <span aria-hidden>&nbsp;·</span> : null}
          </span>
          {index < parts.length - 1 ? ' ' : null}
        </span>
      ))}
    </span>
  )
}
