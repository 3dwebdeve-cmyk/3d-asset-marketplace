import { useEffect, useRef, useState } from 'react'
import '../../styles/catalog-sort.css'

export const CATALOG_SORT_OPTIONS = [
  { value: '-created_at', label: 'Newest First', icon: 'M4 13V3m-2 2 2-2 2 2m6-2v10m-2-2 2 2 2-2' },
  { value: '-total_downloads', label: 'Top Selling', icon: 'M8 2c0 3-4 4-4 8a4 4 0 0 0 8 0c0-2-1-4-2-5 0 2-1 3-2 3 1-2 1-4 0-6Z' },
  { value: '-review_count', label: 'Trending', icon: 'm2 12 4-4 3 2 5-6m-4 0h4v4' },
  { value: 'price', label: 'Price: Low to High', icon: 'M13 5c0 1-2 2-5 2S3 6 3 5s2-2 5-2 5 1 5 2ZM3 5v6c0 1 2 2 5 2s5-1 5-2V5M3 8c0 1 2 2 5 2s5-1 5-2' },
  { value: '-price', label: 'Price: High to Low', icon: 'M13 5c0 1-2 2-5 2S3 6 3 5s2-2 5-2 5 1 5 2ZM3 5v6c0 1 2 2 5 2s5-1 5-2V5M3 8c0 1 2 2 5 2s5-1 5-2' },
  { value: 'name', label: 'Name: A to Z', icon: 'm2 8 2-5 2 5M3 6h2m-3 4h4l-4 4h4m5-11v10m-2-2 2 2 2-2' },
  { value: '-name', label: 'Name: Z to A', icon: 'm2 8 2-5 2 5M3 6h2m-3 4h4l-4 4h4m5-1V3m-2 2 2-2 2 2' },
] as const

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
