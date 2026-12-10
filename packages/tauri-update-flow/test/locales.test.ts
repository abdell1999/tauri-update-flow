import { describe, expect, it } from 'vitest'
import { en, es, formatLabel, type Labels } from '../src/locales'

const keys: (keyof Labels)[] = [
  'available', 'notes', 'later', 'skip', 'install', 'download', 'downloading', 'downloadingUnknown',
  'ready', 'restartNow', 'restartLater', 'installing', 'error', 'retry', 'checkNow', 'checking',
  'upToDate', 'checkFailed', 'confirmRestartTitle', 'confirmQuitTitle', 'confirmBody',
  'confirmContinue', 'confirmCancel', 'unsupported',
]

describe('locales', () => {
  it('en y es tienen exactamente las mismas claves', () => {
    expect(Object.keys(en).sort()).toEqual(keys.slice().sort())
    expect(Object.keys(es).sort()).toEqual(keys.slice().sort())
  })

  it.each([['en', en], ['es', es]] as const)('%s no tiene textos vacíos', (_, labels) => {
    for (const key of keys) expect(labels[key].trim(), key).not.toBe('')
  })

  it('formatLabel sustituye las variables', () => {
    expect(formatLabel('Version {version} available (you have {current})', { version: '1.3.0', current: '1.2.0' }))
      .toBe('Version 1.3.0 available (you have 1.2.0)')
  })

  it('formatLabel acepta números', () => {
    expect(formatLabel('{percent} %', { percent: 42 })).toBe('42 %')
  })

  it('formatLabel deja intactos los marcadores sin variable', () => {
    expect(formatLabel('{a} y {b}', { a: 'x' })).toBe('x y {b}')
    expect(formatLabel('{constructor}', {})).toBe('{constructor}')
  })
})
