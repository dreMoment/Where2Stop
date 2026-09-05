import type { ButtonHTMLAttributes, ReactNode } from 'react'

type Tone = 'plain' | 'dark' | 'water' | 'grocery' | 'warn'

const tones: Record<Tone, string> = {
  plain: 'bg-white text-black border-black',
  dark: 'bg-black text-white border-black',
  water: 'bg-[#1d4ed8] text-white border-black',
  grocery: 'bg-[#15803d] text-white border-black',
  warn: 'bg-[#b45309] text-white border-black',
}

export function BigButton({
  tone = 'plain',
  className = '',
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: Tone
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className={`w-full min-h-16 px-4 py-4 text-left text-xl font-bold border-4 rounded-none disabled:opacity-40 ${tones[tone]} ${className}`}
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
  children,
}: {
  accept: string
  multiple?: boolean
  onFiles: (files: File[]) => void | Promise<void>
  tone?: Tone
  children: ReactNode
}) {
  return (
    <label className={`block w-full min-h-16 px-4 py-4 text-left text-xl font-bold border-4 cursor-pointer ${tones[tone]}`}>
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
