import { useEffect, useRef, useState } from 'react'
import '../../styles/catalog-sort.css'

export function CatalogSort<T extends string>({ options, value, onChange }: {
  options: readonly { value: T; label: string; icon: string }[]
  value: T
  onChange: (value: T) => void
}) {
  const [open, setOpen] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const selected = options.find((option) => option.value === value)

  useEffect(() => {
    if (!open) return
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismissOutside)
    return () => document.removeEventListener('pointerdown', dismissOutside)
  }, [open])

  if (!selected) return null

  return (
    <div
      className="plugins-browse-toolbar__sort catalog-sort"
      ref={container}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape') return
        event.stopPropagation()
        trigger.current?.focus()
        setOpen(false)
      }}
    >
      <span>Sort by:</span>
      <div className="catalog-sort__control">
        <button
          className="catalog-sort__trigger"
          type="button"
          ref={trigger}
          aria-label={`Sort by: ${selected.label}`}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <SortIcon path={selected.icon} />
          <span>{selected.label}</span>
          <SortIcon path="m4 6 4 4 4-4" />
        </button>
        {open && (
          <div className="catalog-sort__options" role="group" aria-label="Sort options">
            {options.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={option.value === value}
                onClick={() => {
                  trigger.current?.focus()
                  setOpen(false)
                  if (option.value !== value) onChange(option.value)
                }}
              >
                <SortIcon path={option.icon} />
                <span>{option.label}</span>
                {option.value === value && <SortIcon path="m3 8 3 3 7-7" />}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function SortIcon({ path }: { path: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  )
}
