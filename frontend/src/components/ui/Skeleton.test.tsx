import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import {
  CardGridSkeleton,
  DetailSkeleton,
  FormSkeleton,
  LinesSkeleton,
  ListSkeleton,
  ProductPageSkeleton,
  StatsSkeleton,
  TableSkeleton,
} from './Skeleton'

describe('skeletons', () => {
  it.each([
    ['cards', () => <CardGridSkeleton label="Loading models..." count={3} />],
    ['table', () => <TableSkeleton label="Loading models..." rows={2} />],
    ['list', () => <ListSkeleton label="Loading models..." rows={2} />],
    ['form', () => <FormSkeleton label="Loading models..." media />],
    ['detail', () => <DetailSkeleton label="Loading models..." />],
    ['stats', () => <StatsSkeleton label="Loading models..." />],
    ['product', () => <ProductPageSkeleton label="Loading models..." />],
    ['lines', () => <LinesSkeleton label="Loading models..." />],
  ])('%s: one busy status with its label read out, the shapes hidden', (_name, make) => {
    const view = render(make())
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Loading models...')
    expect(status).toHaveAttribute('aria-busy', 'true')
    expect(view.container.querySelector('.ui-skeleton')!.closest('[aria-hidden="true"]')).not.toBeNull()
  })

  it('draws as many cards and rows as asked', () => {
    const cards = render(<CardGridSkeleton count={5} />)
    expect(cards.container.querySelectorAll('.ui-skeleton-card')).toHaveLength(5)
    cards.unmount()
    const table = render(<TableSkeleton rows={3} columns={4} />)
    // The header row and three rows, four cells each.
    expect(table.container.querySelectorAll('.ui-skeleton-table__row')).toHaveLength(4)
    expect(table.container.querySelectorAll('.ui-skeleton-table__row--head .ui-skeleton')).toHaveLength(4)
  })
})
