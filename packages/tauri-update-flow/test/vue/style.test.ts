import { describe, expect, it } from 'vitest'
import raw from '../../src/vue/style.css?raw'

const css = raw.replace(/\/\*[\s\S]*?\*\//g, '')

describe('style.css', () => {
  it('no declara --tuf-* en los propios elementos, para que un tema desde :root o un ancestro funcione', () => {
    const ownDeclarations = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(
      ([, selector, body]) => /--tuf-[\w-]+\s*:/.test(body) && !selector.trim().startsWith(':where('),
    )
    expect(ownDeclarations.map(([, selector]) => selector.trim())).toEqual([])
  })

  it('todo uso de var(--tuf-*) lleva un valor de reserva', () => {
    expect(css).not.toMatch(/var\(--tuf-[\w-]+\)/)
  })
})
