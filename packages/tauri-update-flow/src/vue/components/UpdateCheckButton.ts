import { Fragment, defineComponent, h, ref } from 'vue'
import type { SettingsCheckResult } from '../../core/flow'
import { formatLabel } from '../../locales'
import { useUpdateFlow } from '../plugin'
import { labelsProp, useLabels } from './labels'

export const UpdateCheckButton = defineComponent({
  name: 'UpdateCheckButton',
  inheritAttrs: false,
  props: { labels: labelsProp },
  emits: { result: (_result: SettingsCheckResult) => true },
  setup(props, { emit, attrs }) {
    const flow = useUpdateFlow()
    const labels = useLabels(props)
    const checking = ref(false)
    const result = ref<SettingsCheckResult | null>(null)

    async function check() {
      if (checking.value) return
      checking.value = true
      result.value = null
      try {
        const outcome = await flow.checkFromSettings()
        result.value = outcome
        emit('result', outcome)
      } finally {
        checking.value = false
      }
    }

    return () => {
      const l = labels.value
      const outcome = result.value
      const message =
        checking.value || !outcome || outcome.kind === 'found'
          ? ''
          : outcome.kind === 'upToDate'
            ? l.upToDate
            : !flow.supported
              ? l.unsupported
              : formatLabel(l.checkFailed, { message: outcome.message })
      // One Fragment, not an array: Nuxt's client-only wrapper calls `h()` on what render returns.
      return h(Fragment, null, [
        h(
          'button',
          { ...attrs, type: 'button', class: ['tuf-check', attrs.class], disabled: checking.value, onClick: check },
          checking.value ? l.checking : l.checkNow,
        ),
        h('span', { class: 'tuf-check__result', role: 'status' }, message),
      ])
    }
  },
})
