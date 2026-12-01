import { expect, it } from 'vitest'

import { referenceFilesProblem } from './referenceFiles'

const file = (name: string, bytes = 1) => new File([new Uint8Array(bytes)], name)

it('accepts the file types and limits the backend accepts', () => {
  expect(referenceFilesProblem([file('photo.JPG'), file('model.glb'), file('part.step'), file('refs.zip')])).toBe('')
  expect(referenceFilesProblem(Array.from({ length: 10 }, (_, i) => file(`${i}.png`)))).toBe('')
})

it('refuses too many, too large and unsupported files', () => {
  expect(referenceFilesProblem(Array.from({ length: 11 }, (_, i) => file(`${i}.png`)))).toMatch(/up to 10 files/)
  expect(referenceFilesProblem([file('a.png', 6 * 1024 * 1024), file('b.png', 5 * 1024 * 1024)])).toMatch(/10 MB/)
  expect(referenceFilesProblem([file('logo.svg')])).toBe('“logo.svg” can\'t be sent. Choose images, PDF, 3D, CAD or ZIP files.')
  expect(referenceFilesProblem([file('noextension')])).toMatch(/noextension/)
})
