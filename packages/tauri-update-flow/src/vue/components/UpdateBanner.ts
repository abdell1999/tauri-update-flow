import { Fragment, computed, createCommentVNode, defineComponent, h, type VNodeChild } from 'vue'
import { formatLabel } from '../../locales'
import type { UpdateInfo, UpdateState } from '../../core/types'
import { useUpdateFlow } from '../plugin'
import { labelsProp, useLabels } from './labels'

export type UpdateBannerActions = {
  update(): void
  retry(): void
  later(): void
  skip(): void
  restart(): void
  restartLater(): void
  openRelease(): void
}

export type UpdateBannerSlotProps = {
  state: UpdateState
  info: UpdateInfo
  percent: number | null
  actions: UpdateBannerActions
}

type ButtonSpec = { action: keyof UpdateBannerActions | 'notes' | 'download'; label: string; primary?: boolean }

export const UpdateBanner = defineComponent({
  name: 'UpdateBanner',
  props: { labels: labelsProp },
  setup(props, { slots }) {
    const flow = useUpdateFlow()
    const labels = useLabels(props)

    const actions: UpdateBannerActions = {
      update: () => void flow.download(),
      retry: () => void flow.download(),
      later: () => flow.later(),
      skip: () => flow.skip(),
      restart: () => void flow.restart(),
      restartLater: () => flow.restartLater(),
      openRelease: () => void flow.openRelease(),
    }

    const state = computed(() => flow.bannerState.value)
    const info = computed(() => {
      const current = state.value
      return 'info' in current ? current.info : undefined
    })
    const percent = computed(() => {
      const current = state.value
      if (current.kind !== 'downloading' || !current.total) return null
      return Math.min(100, Math.round((current.received / current.total) * 100))
    })

    function title(current: UpdateState, offered: UpdateInfo): string {
      const l = labels.value
      switch (current.kind) {
        case 'ready':
          return l.ready
        case 'installing':
          return l.installing
        case 'error':
          return formatLabel(l.error, { message: current.message })
        case 'downloading':
          return percent.value === null ? l.downloadingUnknown : formatLabel(l.downloading, { percent: percent.value })
        default:
          return formatLabel(l.available, { version: offered.version, current: offered.currentVersion })
      }
    }

    function buttons(current: UpdateState, offered: UpdateInfo): ButtonSpec[] {
      const l = labels.value
      const hasRelease = Boolean(offered.releaseUrl)
      switch (current.kind) {
        case 'available': {
          const list: ButtonSpec[] = []
          if (hasRelease) list.push({ action: 'notes', label: l.notes })
          list.push({ action: 'later', label: l.later }, { action: 'skip', label: l.skip })
          if (current.installKind === 'self') list.push({ action: 'update', label: l.install, primary: true })
          else if (hasRelease) list.push({ action: 'download', label: l.download, primary: true })
          return list
        }
        case 'ready':
          return [
            { action: 'restartLater', label: l.restartLater },
            { action: 'restart', label: l.restartNow, primary: true },
          ]
        case 'error':
          return [
            { action: 'later', label: l.later },
            { action: 'retry', label: l.retry, primary: true },
          ]
        default:
          return []
      }
    }

    function run(action: ButtonSpec['action']) {
      if (action === 'notes' || action === 'download') actions.openRelease()
      else actions[action]()
    }

    return () => {
      const current = state.value
      const offered = info.value
      // Always one VNode: Nuxt's client-only wrapper (`mode: 'client'`) calls `h()` on what render returns.
      if (!offered) return createCommentVNode('')
      const slotProps: UpdateBannerSlotProps = { state: current, info: offered, percent: percent.value, actions }

      if (slots.default) return h(Fragment, null, slots.default(slotProps))

      const text = title(current, offered)
      const content: VNodeChild[] = []
      const custom = (slots as Record<string, ((p: UpdateBannerSlotProps) => VNodeChild) | undefined>)[current.kind]
      if (custom) {
        content.push(custom(slotProps))
      } else {
        content.push(h('p', { class: 'tuf-banner__title' }, text))
        if (current.kind === 'downloading') {
          const indeterminate = percent.value === null
          content.push(
            h(
              'div',
              {
                class: 'tuf-banner__progress',
                role: 'progressbar',
                'aria-valuemin': 0,
                'aria-valuemax': 100,
                'aria-valuenow': percent.value ?? undefined,
                'aria-label': text,
              },
              [
                h('div', {
                  class: ['tuf-banner__bar', { 'tuf-banner__bar--indeterminate': indeterminate }],
                  style: indeterminate ? undefined : { width: `${percent.value}%` },
                }),
              ],
            ),
          )
        }
        const list = buttons(current, offered)
        if (list.length) {
          content.push(
            h(
              'div',
              { class: 'tuf-banner__actions' },
              list.map((button) =>
                h(
                  'button',
                  {
                    type: 'button',
                    'data-action': button.action,
                    class: ['tuf-button', { 'tuf-button--primary': button.primary }],
                    onClick: () => run(button.action),
                  },
                  button.label,
                ),
              ),
            ),
          )
        }
      }

      const isError = current.kind === 'error'
      return h(
        'div',
        {
          class: 'tuf-banner',
          'data-update-banner': '',
          'data-state': current.kind,
          role: isError ? 'alert' : 'status',
          'aria-live': isError ? undefined : 'polite',
        },
        content,
      )
    }
  },
})
