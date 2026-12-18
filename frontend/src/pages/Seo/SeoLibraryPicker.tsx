import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { listSeoImages } from '../../api/seoApi'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import type { SeoLibraryImage } from '../../types/seo'

/** "Choose from the library": a small searchable grid of library pictures. */
export function SeoLibraryPicker({ onPick }: { onPick: (image: SeoLibraryImage) => void }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const debounced = useDebouncedValue(search)
  const imagesQuery = useQuery({
    queryKey: ['seo', 'images', { search: debounced, page: 1, picker: true }],
    queryFn: () => listSeoImages({ search: debounced || undefined, page_size: 24 }),
    placeholderData: keepPreviousData,
    enabled: open,
  })
  if (!open) {
    return <Button variant="secondary" onClick={() => setOpen(true)}>Choose from the image library</Button>
  }
  const results = imagesQuery.data?.results ?? []
  return (
    <div className="seo-picker" role="group" aria-label="Image library">
      <div className="seo-picker__head">
        <Input type="search" aria-label="Search the image library" placeholder="Search pictures..." value={search}
          onChange={(event) => setSearch(event.target.value)} />
        <Button variant="secondary" onClick={() => setOpen(false)}>Close</Button>
      </div>
      {imagesQuery.isLoading ? <p className="seo-field__hint">Loading pictures…</p> : null}
      {imagesQuery.isError ? <p className="form-field__error">Could not load the library.</p> : null}
      {imagesQuery.isSuccess && results.length === 0 ? (
        <p className="seo-field__hint">{debounced ? 'No pictures match.' : 'The library is empty. Upload pictures under Images.'}</p>
      ) : null}
      <ul className="seo-library seo-library--compact">
        {results.map((image) => (
          <li key={image.id}>
            <button type="button" className="seo-library__card" onClick={() => { onPick(image); setOpen(false) }}
              aria-label={`Use ${image.title || image.original_name || 'this picture'}`}>
              <img src={image.file_url} alt="" loading="lazy" />
              <span className="seo-library__name">{image.title || image.original_name || 'Untitled'}</span>
              <span className="seo-library__alt">{image.width} × {image.height}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
