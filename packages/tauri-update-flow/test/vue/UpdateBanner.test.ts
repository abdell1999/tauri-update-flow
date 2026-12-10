import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { UpdateInfo, UpdateState } from '../../src/core/types'
import { UPDATE_FLOW_KEY, UpdateBanner, type UseUpdateFlow } from '../../src/vue'

const withRelease: UpdateInfo = { version: '1.10.0', currentVersion: '1.9.0', releaseUrl: 'https://example.com/r' }
const noRelease: UpdateInfo = { version: '1.10.0', currentVersion: '1.9.0' }

function fakeFlow(initial: UpdateState) {
  const bannerState = ref(initial)
  const flow = {
    bannerState,
    state: bannerState,
    confirm: ref(null),
    download: vi.fn(async () => {}),
    later: vi.fn(),
    skip: vi.fn(),
    restart: vi.fn(async () => {}),
    restartLater: vi.fn(),
    openRelease: vi.fn(async () => {}),
  }
  return { flow, bannerState }
}

function mountBanner(state: UpdateState, options: { props?: Record<string, unknown>; slots?: Record<string, unknown> } = {}) {
  const fake = fakeFlow(state)
  const wrapper = mount(UpdateBanner, {
    props: options.props,
    slots: options.slots as never,
    global: { provide: { [UPDATE_FLOW_KEY as symbol]: fake.flow as unknown as UseUpdateFlow } },
  })
  return { wrapper, ...fake }
}

const actionsOf = (wrapper: ReturnType<typeof mountBanner>['wrapper']) =>
  wrapper.findAll('button').map((button) => button.attributes('data-action'))

describe('UpdateBanner', () => {
  it.each<UpdateState>([{ kind: 'idle' }, { kind: 'checking' }, { kind: 'upToDate' }])('no pinta nada en $kind', (state) => {
    const { wrapper } = mountBanner(state)
    expect(wrapper.find('[data-update-banner]').exists()).toBe(false)
  })

  it('available con installKind self ofrece notes, later, skip y update', () => {
    const { wrapper } = mountBanner({ kind: 'available', info: withRelease, installKind: 'self' })
    expect(actionsOf(wrapper)).toEqual(['notes', 'later', 'skip', 'update'])
    const root = wrapper.get('[data-update-banner]')
    expect(root.classes()).toContain('tuf-banner')
    expect(root.attributes('data-state')).toBe('available')
    expect(root.attributes('role')).toBe('status')
    expect(root.attributes('aria-live')).toBe('polite')
    expect(wrapper.get('.tuf-banner__title').text()).toBe('Version 1.10.0 available (you have 1.9.0)')
    expect(wrapper.get('[data-action=update]').classes()).toContain('tuf-button--primary')
  })

  it('available con installKind manual ofrece download en lugar de update', () => {
    const { wrapper } = mountBanner({ kind: 'available', info: withRelease, installKind: 'manual' })
    expect(actionsOf(wrapper)).toEqual(['notes', 'later', 'skip', 'download'])
  })

  it('sin releaseUrl no hay notes ni download', () => {
    const manual = mountBanner({ kind: 'available', info: noRelease, installKind: 'manual' })
    expect(actionsOf(manual.wrapper)).toEqual(['later', 'skip'])
    const self = mountBanner({ kind: 'available', info: noRelease, installKind: 'self' })
    expect(actionsOf(self.wrapper)).toEqual(['later', 'skip', 'update'])
  })

  it('downloading con total muestra 50 % y aria-valuenow=50', () => {
    const { wrapper } = mountBanner({ kind: 'downloading', info: withRelease, received: 50, total: 100 })
    expect(wrapper.get('.tuf-banner__title').text()).toBe('Downloading the update… 50%')
    const bar = wrapper.get('[role=progressbar]')
    expect(bar.attributes('aria-valuenow')).toBe('50')
    expect(bar.attributes('aria-valuemin')).toBe('0')
    expect(bar.attributes('aria-valuemax')).toBe('100')
    expect(wrapper.get('.tuf-banner__bar').classes()).not.toContain('tuf-banner__bar--indeterminate')
    expect(wrapper.find('.tuf-banner__actions').exists()).toBe(false)
  })

  it('downloading sin total usa downloadingUnknown, barra indeterminada y sin aria-valuenow', () => {
    const { wrapper } = mountBanner({ kind: 'downloading', info: withRelease, received: 10, total: null })
    expect(wrapper.get('.tuf-banner__title').text()).toBe('Downloading the update…')
    expect(wrapper.get('[role=progressbar]').attributes('aria-valuenow')).toBeUndefined()
    expect(wrapper.get('.tuf-banner__bar').classes()).toContain('tuf-banner__bar--indeterminate')
  })

  it('ready ofrece restartLater y restart', () => {
    const { wrapper } = mountBanner({ kind: 'ready', info: withRelease })
    expect(actionsOf(wrapper)).toEqual(['restartLater', 'restart'])
    expect(wrapper.get('.tuf-banner__title').text()).toBe('Update downloaded. Restart to install it.')
  })

  it('installing muestra el texto y ningún botón', () => {
    const { wrapper } = mountBanner({ kind: 'installing', info: withRelease })
    expect(wrapper.get('.tuf-banner__title').text()).toBe('Installing the update…')
    expect(wrapper.findAll('button')).toHaveLength(0)
  })

  it('error usa role=alert y ofrece later y retry', () => {
    const { wrapper } = mountBanner({ kind: 'error', message: 'boom', info: withRelease })
    const root = wrapper.get('[data-update-banner]')
    expect(root.attributes('role')).toBe('alert')
    expect(root.attributes('aria-live')).toBeUndefined()
    expect(actionsOf(wrapper)).toEqual(['later', 'retry'])
    expect(wrapper.get('.tuf-banner__title').text()).toBe('Could not update: boom')
  })

  it('un error sin info no pinta nada', () => {
    const { wrapper } = mountBanner({ kind: 'error', message: 'offline' })
    expect(wrapper.find('[data-update-banner]').exists()).toBe(false)
  })

  it('cada botón llama a su acción', async () => {
    const table: Array<[UpdateState, string, 'download' | 'later' | 'skip' | 'restart' | 'restartLater' | 'openRelease']> = [
      [{ kind: 'available', info: withRelease, installKind: 'self' }, 'update', 'download'],
      [{ kind: 'available', info: withRelease, installKind: 'self' }, 'later', 'later'],
      [{ kind: 'available', info: withRelease, installKind: 'self' }, 'skip', 'skip'],
      [{ kind: 'available', info: withRelease, installKind: 'self' }, 'notes', 'openRelease'],
      [{ kind: 'available', info: withRelease, installKind: 'manual' }, 'download', 'openRelease'],
      [{ kind: 'ready', info: withRelease }, 'restart', 'restart'],
      [{ kind: 'ready', info: withRelease }, 'restartLater', 'restartLater'],
      [{ kind: 'error', message: 'x', info: withRelease }, 'retry', 'download'],
      [{ kind: 'error', message: 'x', info: withRelease }, 'later', 'later'],
    ]
    for (const [state, action, method] of table) {
      const { wrapper, flow } = mountBanner(state)
      await wrapper.get(`[data-action=${action}]`).trigger('click')
      expect(flow[method], `${state.kind}/${action}`).toHaveBeenCalledTimes(1)
    }
  })

  it('labels parciales sustituyen solo esas claves', () => {
    const { wrapper } = mountBanner(
      { kind: 'available', info: withRelease, installKind: 'self' },
      { props: { labels: { install: 'Actualizar' } } },
    )
    expect(wrapper.get('[data-action=update]').text()).toBe('Actualizar')
    expect(wrapper.get('[data-action=later]').text()).toBe('Later')
  })

  it('el slot del estado sustituye el contenido', () => {
    const { wrapper } = mountBanner(
      { kind: 'ready', info: withRelease },
      { slots: { ready: '<p class="mine">custom</p>' } },
    )
    expect(wrapper.get('[data-update-banner]').attributes('data-state')).toBe('ready')
    expect(wrapper.get('.mine').text()).toBe('custom')
    expect(wrapper.find('.tuf-banner__title').exists()).toBe(false)
    expect(wrapper.findAll('button')).toHaveLength(0)
  })

  it('el slot por defecto sustituye todo el banner y recibe state, info, percent y actions', () => {
    const seen: unknown[] = []
    const { wrapper } = mountBanner(
      { kind: 'downloading', info: withRelease, received: 1, total: 4 },
      {
        slots: {
          default: (props: unknown) => {
            seen.push(props)
            return 'all mine'
          },
        },
      },
    )
    expect(wrapper.find('[data-update-banner]').exists()).toBe(false)
    expect(wrapper.text()).toBe('all mine')
    const props = seen[0] as { percent: number; info: UpdateInfo; actions: Record<string, unknown> }
    expect(props.percent).toBe(25)
    expect(props.info).toEqual(withRelease)
    expect(Object.keys(props.actions)).toEqual(expect.arrayContaining(['update', 'retry', 'later', 'skip', 'restart', 'restartLater', 'openRelease']))
  })

  it('reacciona al cambio de estado', async () => {
    const { wrapper, bannerState } = mountBanner({ kind: 'idle' })
    expect(wrapper.find('[data-update-banner]').exists()).toBe(false)
    bannerState.value = { kind: 'ready', info: withRelease }
    await wrapper.vm.$nextTick()
    expect(wrapper.get('[data-update-banner]').attributes('data-state')).toBe('ready')
  })
})
