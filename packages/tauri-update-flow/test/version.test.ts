import { describe, expect, it } from 'vitest'
import { isStrictSemver, releaseUrlFrom, shouldNotify } from '../src/core/version'

describe('isStrictSemver', () => {
  it.each(['1.10.0', '2.0.0-rc.1', '0.0.1-beta.2.x'])('acepta %s', (v) => expect(isStrictSemver(v)).toBe(true))
  it.each(['', '1.2', '1.2.3.4', 'v1.2.3', '1.2.x', '1.2.3-', '1.2.3-a..b', '1.2.3 & calc',
           '1.2.3-rc/../x', '1.2.3?x=1', '1.2.3+build.5'])('rechaza %j', (v) => expect(isStrictSemver(v)).toBe(false))
})
describe('releaseUrlFrom', () => {
  const t = 'https://github.com/o/r/releases/tag/v{version}'
  it('rellena la plantilla', () => expect(releaseUrlFrom(t, '1.10.0')).toBe('https://github.com/o/r/releases/tag/v1.10.0'))
  it('acepta una función', () => expect(releaseUrlFrom((v) => `x/${v}`, '1.0.0')).toBe('x/1.0.0'))
  it('reemplaza todas las apariciones de {version}', () =>
    expect(releaseUrlFrom('x/{version}/notes-{version}', '1.2.3')).toBe('x/1.2.3/notes-1.2.3'))
  it('sin plantilla no hay URL', () => expect(releaseUrlFrom(undefined, '1.0.0')).toBeUndefined())
  it('con versión no estricta no hay URL', () => expect(releaseUrlFrom(t, 'v1.0.0')).toBeUndefined())
})
describe('shouldNotify', () => {
  it('oculta solo la versión saltada exacta', () => {
    expect(shouldNotify({ version: '1.2.0', skippedVersion: '1.2.0', manual: false })).toBe(false)
    expect(shouldNotify({ version: '1.3.0', skippedVersion: '1.2.0', manual: false })).toBe(true)
  })
  it('una búsqueda manual siempre avisa', () =>
    expect(shouldNotify({ version: '1.2.0', skippedVersion: '1.2.0', manual: true })).toBe(true))
})
