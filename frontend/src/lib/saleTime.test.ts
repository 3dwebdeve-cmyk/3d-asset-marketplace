import { describe, expect, it } from 'vitest'

import { formatIst, istInputToIso, isoToIstInput, wholeDollarSalePrice } from './saleTime'

describe('sale times in IST', () => {
  it('sends a picked IST time with its +05:30 offset', () => {
    expect(istInputToIso('2026-12-20T00:00')).toBe('2026-12-20T00:00:00+05:30')
    expect(istInputToIso('')).toBeNull()
    expect(istInputToIso('2026-12-20')).toBeNull()
  })

  it('shows a UTC time as its IST box value and text', () => {
    expect(isoToIstInput('2026-12-19T18:30:00Z')).toBe('2026-12-20T00:00')
    expect(isoToIstInput(istInputToIso('2026-12-31T23:59')!)).toBe('2026-12-31T23:59')
    expect(formatIst('2026-12-19T18:30:00Z')).toBe('20 Dec 2026, 00:00 IST')
  })
})

describe('wholeDollarSalePrice', () => {
  it('rounds to whole dollars, half up, like the server', () => {
    expect(wholeDollarSalePrice(18, 20)).toBe(14) // 14.40
    expect(wholeDollarSalePrice(45, 25)).toBe(34) // 33.75
    expect(wholeDollarSalePrice(45, 30)).toBe(32) // 31.50
    expect(wholeDollarSalePrice(10, 90)).toBe(1)
  })

  it('gives no sale price when the discount rounds away', () => {
    expect(wholeDollarSalePrice(5, 5)).toBeNull() // 4.75 -> 5
    expect(wholeDollarSalePrice(1, 50)).toBeNull() // 0.50 -> 1
  })
})
