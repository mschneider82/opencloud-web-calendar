import {
  computed,
  getCurrentInstance,
  onMounted,
  onUnmounted,
  ref,
  type ComputedRef,
  type Ref
} from 'vue'
import { useThemeStore } from '@opencloud-eu/web-pkg'

export type CalendarTheme = 'dark' | 'light'
export type TextDirection = 'ltr' | 'rtl'

function getThemeStore(): ReturnType<typeof useThemeStore> | null {
  try {
    return useThemeStore()
  } catch {
    return null
  }
}

function detectFallbackDark(): boolean {
  if (typeof document !== 'undefined') {
    const colorScheme = document.documentElement.getAttribute('data-color-scheme')
    if (colorScheme === 'dark') return true
    if (colorScheme === 'light') return false
  }

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  }

  return false
}

function detectDirection(): TextDirection {
  if (typeof document !== 'undefined') {
    const dir = (document.documentElement.getAttribute('dir') || document.documentElement.dir || '')
      .trim()
      .toLowerCase()
    if (dir === 'rtl') return 'rtl'
  }

  return 'ltr'
}

export function useTheme(): {
  isDark: ComputedRef<boolean>
  theme: ComputedRef<CalendarTheme>
  direction: Ref<TextDirection>
} {
  const themeStore = getThemeStore()
  const fallbackIsDark = ref(detectFallbackDark())
  const direction = ref<TextDirection>(detectDirection())

  const isDark = computed<boolean>(() => {
    const storeIsDark = themeStore?.currentTheme?.isDark
    if (typeof storeIsDark === 'boolean') {
      return storeIsDark
    }
    return fallbackIsDark.value
  })

  const theme = computed<CalendarTheme>(() => (isDark.value ? 'dark' : 'light'))

  let observer: MutationObserver | null = null
  let mediaQuery: MediaQueryList | null = null

  function syncFromDom() {
    fallbackIsDark.value = detectFallbackDark()
    direction.value = detectDirection()
  }

  function handleMediaChange() {
    fallbackIsDark.value = detectFallbackDark()
  }

  if (getCurrentInstance()) {
    onMounted(() => {
      syncFromDom()

      if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
        observer = new MutationObserver(() => syncFromDom())
        observer.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-color-scheme', 'dir']
        })
      }

      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
        mediaQuery.addEventListener?.('change', handleMediaChange)
      }
    })

    onUnmounted(() => {
      observer?.disconnect()
      observer = null
      mediaQuery?.removeEventListener?.('change', handleMediaChange)
      mediaQuery = null
    })
  }

  return {
    isDark,
    theme,
    direction
  }
}
