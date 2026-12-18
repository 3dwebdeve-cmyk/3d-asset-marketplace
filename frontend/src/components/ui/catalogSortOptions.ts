// The catalog's sort choices (CatalogSort.tsx). Plain data, so the Worker draws the same control
// (worker/modelsBrowse.ts).
export const CATALOG_SORT_OPTIONS = [
  { value: '-created_at', label: 'Newest First', icon: 'M4 13V3m-2 2 2-2 2 2m6-2v10m-2-2 2 2 2-2' },
  { value: '-total_downloads', label: 'Top Selling', icon: 'M8 2c0 3-4 4-4 8a4 4 0 0 0 8 0c0-2-1-4-2-5 0 2-1 3-2 3 1-2 1-4 0-6Z' },
  { value: '-review_count', label: 'Trending', icon: 'm2 12 4-4 3 2 5-6m-4 0h4v4' },
  { value: '-average_rating', label: 'Top Rated', icon: 'm8 2 1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.3l-3.7 2 .8-4.1L2 6.3l4.2-.5Z' },
  { value: 'price', label: 'Price: Low to High', icon: 'M13 5c0 1-2 2-5 2S3 6 3 5s2-2 5-2 5 1 5 2ZM3 5v6c0 1 2 2 5 2s5-1 5-2V5M3 8c0 1 2 2 5 2s5-1 5-2' },
  { value: '-price', label: 'Price: High to Low', icon: 'M13 5c0 1-2 2-5 2S3 6 3 5s2-2 5-2 5 1 5 2ZM3 5v6c0 1 2 2 5 2s5-1 5-2V5M3 8c0 1 2 2 5 2s5-1 5-2' },
  { value: 'name', label: 'Name: A to Z', icon: 'm2 8 2-5 2 5M3 6h2m-3 4h4l-4 4h4m5-11v10m-2-2 2 2 2-2' },
  { value: '-name', label: 'Name: Z to A', icon: 'm2 8 2-5 2 5M3 6h2m-3 4h4l-4 4h4m5-1V3m-2 2 2-2 2 2' },
] as const
