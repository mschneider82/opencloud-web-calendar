import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { computed, reactive } from 'vue'

const mockUseUserStore = vi.fn()

vi.mock('@opencloud-eu/web-pkg', () => ({
  useUserStore: () => mockUseUserStore()
}))

function setNavigatorLanguage(lang: string): void {
  Object.defineProperty(navigator, 'language', {
    configurable: true,
    get: () => lang
  })
}

async function loadFreshUseLanguage() {
  vi.resetModules()
  return await import('../../src/composables/useLanguage')
}

describe('src/composables/useLanguage.ts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setNavigatorLanguage('en-US')
  })

  afterEach(() => {
    setNavigatorLanguage('en-US')
  })

  it('reactively updates translations and locale when userStore.user.preferredLanguage changes', async () => {
    const store = reactive<{ user: { preferredLanguage?: string } | null }>({
      user: { preferredLanguage: 'en-US' }
    })
    mockUseUserStore.mockReturnValue(store)

    const { useLanguage, getLanguage, getFullCalendarLocale, t } = await loadFreshUseLanguage()
    const { language } = useLanguage()

    const reactiveLabel = computed(() => t('Today'))
    const reactiveLocale = computed(() => getLanguage())

    expect(language.value).toBe('en')
    expect(reactiveLocale.value).toBe('en')
    expect(getFullCalendarLocale()).toBe('en')
    expect(reactiveLabel.value).toBe('Today')

    // Change user preferredLanguage to German
    store.user = { preferredLanguage: 'de-DE' }

    expect(language.value).toBe('de')
    expect(reactiveLocale.value).toBe('de')
    expect(getFullCalendarLocale()).toBe('de')
    expect(reactiveLabel.value).toBe('Heute')

    // Mutate property in place back to English
    store.user.preferredLanguage = 'en'

    expect(language.value).toBe('en')
    expect(reactiveLabel.value).toBe('Today')
  })

  it('interpolates parameters in translated strings', async () => {
    const store = reactive({ user: { preferredLanguage: 'de' } })
    mockUseUserStore.mockReturnValue(store)

    const { initLanguage, t } = await loadFreshUseLanguage()
    initLanguage()

    expect(t('Reminder: %{title}', { title: 'Team Sync' })).toBe('Erinnerung: Team Sync')
  })

  it('falls back safely when Pinia / useUserStore is unavailable', async () => {
    mockUseUserStore.mockImplementation(() => {
      throw new Error('getActivePinia() was called but there was no active Pinia')
    })
    setNavigatorLanguage('de-AT')

    const { initLanguage, useLanguage, getLanguage, t } = await loadFreshUseLanguage()

    expect(initLanguage()).toBe('de')
    expect(getLanguage()).toBe('de')
    expect(t('Today')).toBe('Heute')

    const { language } = useLanguage()
    expect(language.value).toBe('de')
  })

  it('falls back to defaultLanguage (en) for unsupported user and browser languages', async () => {
    const store = reactive({ user: { preferredLanguage: 'fr-FR' } })
    mockUseUserStore.mockReturnValue(store)
    setNavigatorLanguage('ja-JP')

    const { useLanguage, getLanguage } = await loadFreshUseLanguage()
    const { language } = useLanguage()

    expect(language.value).toBe('en')
    expect(getLanguage()).toBe('en')
  })
})
