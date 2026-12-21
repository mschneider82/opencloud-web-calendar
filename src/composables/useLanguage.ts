import { computed, effectScope, ref, unref, watch, type EffectScope } from 'vue'
import { useUserStore } from '@opencloud-eu/web-pkg'
import {
  translations,
  supportedLanguages,
  defaultLanguage,
  type SupportedLanguage
} from '../i18n/translations'

type UserStore = ReturnType<typeof useUserStore>

interface LegacyNavigator extends Navigator {
  userLanguage?: string
}

// Reactive singleton state for language
const currentLanguage = ref<SupportedLanguage>(defaultLanguage)
let languageSyncScope: EffectScope | null = null
let syncedUserStore: UserStore | null = null

/**
 * Detects the user's preferred language from multiple sources:
 * 1. OpenCloud user profile (preferredLanguage)
 * 2. Browser language setting
 * 3. Falls back to English
 */
function detectLanguage(userPreferredLanguage?: string): SupportedLanguage {
  // 1. Check OpenCloud user profile language
  if (userPreferredLanguage) {
    const shortLang = userPreferredLanguage.split('-')[0].toLowerCase()
    if (supportedLanguages.includes(shortLang as SupportedLanguage)) {
      return shortLang as SupportedLanguage
    }
  }

  // 2. Check browser language
  const nav = typeof navigator !== 'undefined' ? (navigator as LegacyNavigator) : null
  const browserLang = nav?.language || nav?.userLanguage || ''
  if (browserLang) {
    const shortLang = browserLang.split('-')[0].toLowerCase()
    if (supportedLanguages.includes(shortLang as SupportedLanguage)) {
      return shortLang as SupportedLanguage
    }
  }

  // 3. Default to English
  return defaultLanguage
}

function getUserStoreSafe(): UserStore | null {
  try {
    return useUserStore()
  } catch {
    return null
  }
}

function syncWithUserStore(userStore: UserStore | null): void {
  if (!userStore) {
    if (languageSyncScope) {
      languageSyncScope.stop()
      languageSyncScope = null
      syncedUserStore = null
    }
    currentLanguage.value = detectLanguage()
    return
  }

  if (syncedUserStore === userStore && languageSyncScope) {
    currentLanguage.value = detectLanguage(unref(userStore.user)?.preferredLanguage)
    return
  }

  if (languageSyncScope) {
    languageSyncScope.stop()
  }

  syncedUserStore = userStore
  languageSyncScope = effectScope(true)
  languageSyncScope.run(() => {
    watch(
      () => unref(userStore.user)?.preferredLanguage,
      (preferredLanguage) => {
        currentLanguage.value = detectLanguage(preferredLanguage)
      },
      { immediate: true, flush: 'sync' }
    )
  })
}

/**
 * Initialize language from OpenCloud user profile
 * Call this early in the app lifecycle
 */
export function initLanguage(): SupportedLanguage {
  syncWithUserStore(getUserStoreSafe())
  return currentLanguage.value
}

/**
 * Get current language
 */
export function getLanguage(): SupportedLanguage {
  return currentLanguage.value
}

/**
 * Translate a string to the current language
 */
export function t(key: string, params?: Record<string, string>): string {
  const langStrings = translations[currentLanguage.value] || translations[defaultLanguage]
  let translated = (langStrings as Record<string, string>)[key] || key

  // Replace parameters like %{name}
  if (params) {
    for (const [paramKey, value] of Object.entries(params)) {
      translated = translated.replace(new RegExp(`%\\{${paramKey}\\}`, 'g'), value)
    }
  }

  return translated
}

/**
 * Composable for using translations in Vue components
 */
export function useLanguage() {
  const userStore = getUserStoreSafe()
  syncWithUserStore(userStore)

  const language = computed<SupportedLanguage>(() => {
    if (userStore) {
      return detectLanguage(unref(userStore.user)?.preferredLanguage)
    }
    return currentLanguage.value
  })

  // Update singleton when language changes
  const updateLanguage = () => {
    currentLanguage.value = language.value
  }

  return {
    language,
    t,
    updateLanguage
  }
}

/**
 * Get FullCalendar locale string
 */
export function getFullCalendarLocale(): string {
  return currentLanguage.value
}
