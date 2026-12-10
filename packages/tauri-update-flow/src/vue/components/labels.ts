import { computed, type PropType } from 'vue'
import { en, type Labels } from '../../locales'

/** The `labels` prop shared by every component: partial, merged over English; `undefined` keys keep the English text. */
export const labelsProp = {
  type: Object as PropType<Partial<Labels>>,
  default: undefined,
}

export function useLabels(props: { labels?: Partial<Labels> }) {
  return computed<Labels>(() => {
    const merged = { ...en }
    for (const [key, value] of Object.entries(props.labels ?? {})) {
      if (value !== undefined) merged[key as keyof Labels] = value
    }
    return merged
  })
}
