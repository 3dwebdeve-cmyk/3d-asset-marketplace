import { describe, expect, it } from 'vitest'

import { suggestEmail } from './emailSuggestion'

describe('suggestEmail', () => {
  it.each([
    ['asha@gmial.com', 'asha@gmail.com'],
    ['asha@gamil.com', 'asha@gmail.com'],
    ['asha@gmail.con', 'asha@gmail.com'],
    ['asha@gmailcom', 'asha@gmail.com'],
    ['asha@hotmial.com', 'asha@hotmail.com'],
    ['asha@yaho.co.in', 'asha@yahoo.co.in'],
    ['asha@outlok.con', 'asha@outlook.com'],
    ['asha@redifmail.com', 'asha@rediffmail.com'],
    ['Asha.K@GMIAL.COM', 'Asha.K@gmail.com'],
    ['asha@studio.con', 'asha@studio.com'],
    ['asha@studio.co.ni', 'asha@studio.co.in'],
  ])('offers a fix for %s', (typed, expected) => {
    expect(suggestEmail(typed)).toBe(expected)
  })

  it.each([
    'asha@gmail.com',
    'asha@yahoo.fr',
    'asha@hotmail.co.uk',
    'asha@mail.com',
    'asha@studio.in',
    'asha@assethive3d.com',
    'asha@company.co',
    'not-an-email',
    'asha@',
    '@gmail.com',
    '',
  ])('leaves %s alone', (typed) => {
    expect(suggestEmail(typed)).toBeNull()
  })
})
