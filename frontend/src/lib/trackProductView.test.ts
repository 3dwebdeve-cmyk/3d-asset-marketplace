import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as analyticsApi from '../api/analyticsApi'
import { resetTrackedProductViews, trackProductView } from './trackProductView'

beforeEach(() => {
  vi.restoreAllMocks()
  resetTrackedProductViews()
})

describe('trackProductView', () => {
  it('counts an item once within the window, then again later', () => {
    const record = vi.spyOn(analyticsApi, 'recordProductView').mockResolvedValue()

    trackProductView('item-1', 0)
    trackProductView('item-1', 1_000)
    trackProductView('item-2', 1_000)
    trackProductView('item-1', 31 * 60 * 1000)

    expect(record).toHaveBeenCalledTimes(3)
  })

  it('ignores a blank id and swallows a failed request', async () => {
    const record = vi
      .spyOn(analyticsApi, 'recordProductView')
      .mockRejectedValue(new Error('offline'))

    trackProductView('   ')
    trackProductView('item-3')
    await Promise.resolve()

    expect(record).toHaveBeenCalledTimes(1)
  })
})
