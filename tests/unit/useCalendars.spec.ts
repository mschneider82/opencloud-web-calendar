import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent } from 'vue'
import { mount } from '@vue/test-utils'
import type { Calendar } from '../../src/types/calendar'

const mockDiscoverCalendars = vi.fn()
const mockRefreshCalendars = vi.fn()
const mockListShares = vi.fn()
const mockDeleteCalendar = vi.fn()
const mockDiscoverUserPrincipal = vi.fn()
const mockDiscoverCalendarHome = vi.fn()
const mockWaitForUserId = vi.fn()
const mockLoadUserProfile = vi.fn()

vi.mock('../../src/caldav/client', () => ({
  getCalDAVClient: () => ({
    discoverCalendars: mockDiscoverCalendars,
    refreshCalendars: mockRefreshCalendars,
    listShares: mockListShares,
    deleteCalendar: mockDeleteCalendar,
    createShare: vi.fn(),
    updateShare: vi.fn()
  })
}))

vi.mock('../../src/caldav/discovery', () => ({
  discoverUserPrincipal: (...args: unknown[]) => mockDiscoverUserPrincipal(...args),
  discoverCalendarHome: (...args: unknown[]) => mockDiscoverCalendarHome(...args)
}))

vi.mock('../../src/caldav/auth', () => ({
  waitForUserId: (...args: unknown[]) => mockWaitForUserId(...args)
}))

vi.mock('../../src/composables/useUserProfiles', () => ({
  useUserProfiles: () => ({
    userProfiles: {},
    loadUserProfile: mockLoadUserProfile,
    cleanUserId: (id: string) => id
  })
}))

function makeCalendars(): Calendar[] {
  return [
    {
      href: '/caldav/alice/personal/',
      displayName: 'Personal',
      color: '#3788d8',
      ctag: 'ctag-1',
      visible: true
    },
    {
      href: '/caldav/alice/work/',
      displayName: 'Work',
      color: '#ff0000',
      ctag: 'ctag-2',
      visible: true
    }
  ]
}

function setDocumentHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden
  })
}

async function loadFreshComposable() {
  vi.resetModules()
  const mod = await import('../../src/composables/useCalendars')
  return mod.useCalendars
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) as string) : null
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      store.set(key, String(value))
    }
  }
}

describe('src/composables/useCalendars.ts', () => {
  let memoryStorage: Storage

  beforeEach(() => {
    vi.clearAllMocks()
    memoryStorage = createMemoryStorage()
    vi.stubGlobal('localStorage', memoryStorage)
    setDocumentHidden(false)
    mockWaitForUserId.mockResolvedValue('alice')
    mockDiscoverUserPrincipal.mockResolvedValue('/caldav/alice/')
    mockDiscoverCalendarHome.mockResolvedValue('/caldav/alice/')
    mockRefreshCalendars.mockImplementation(() => Promise.resolve(makeCalendars()))
    mockListShares.mockResolvedValue([])
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    setDocumentHidden(false)
  })

  it('reuses refreshCalendars(home) and caches calendar home across refreshes', async () => {
    const useCalendars = await loadFreshComposable()
    const { loadCalendars, calendarHomeUrl, calendars } = useCalendars()

    await loadCalendars()
    await loadCalendars()
    await loadCalendars()

    expect(calendarHomeUrl.value).toBe('/caldav/alice/')
    expect(calendars.value).toHaveLength(2)
    expect(mockDiscoverCalendars).not.toHaveBeenCalled()
    expect(mockDiscoverUserPrincipal).toHaveBeenCalledTimes(1)
    expect(mockDiscoverCalendarHome).toHaveBeenCalledTimes(1)
    expect(mockRefreshCalendars).toHaveBeenCalledTimes(3)
    expect(mockRefreshCalendars).toHaveBeenNthCalledWith(1, '/caldav/alice/')
    expect(mockRefreshCalendars).toHaveBeenNthCalledWith(2, '/caldav/alice/')
  })

  it('preserves visibility toggles across refreshes and persists them in localStorage', async () => {
    const useCalendars = await loadFreshComposable()
    const { loadCalendars, toggleCalendarVisibility, calendars } = useCalendars()

    await loadCalendars()
    expect(calendars.value.find((c) => c.href === '/caldav/alice/work/')?.visible).toBe(true)

    toggleCalendarVisibility('/caldav/alice/work/')
    expect(calendars.value.find((c) => c.href === '/caldav/alice/work/')?.visible).toBe(false)

    // Subsequent refresh returns fresh calendars with visible: true from server
    await loadCalendars()
    expect(calendars.value.find((c) => c.href === '/caldav/alice/work/')?.visible).toBe(false)
    expect(calendars.value.find((c) => c.href === '/caldav/alice/personal/')?.visible).toBe(true)

    // Simulate page reload (fresh module instance) restoring from localStorage
    const useCalendarsReloaded = await loadFreshComposable()
    const reloaded = useCalendarsReloaded()
    await reloaded.loadCalendars()

    expect(reloaded.calendars.value.find((c) => c.href === '/caldav/alice/work/')?.visible).toBe(
      false
    )
    expect(
      reloaded.calendars.value.find((c) => c.href === '/caldav/alice/personal/')?.visible
    ).toBe(true)
  })

  it('preserves visibility toggles in memory even when localStorage is unavailable', async () => {
    vi.stubGlobal('localStorage', undefined)

    const useCalendars = await loadFreshComposable()
    const { loadCalendars, setCalendarVisibility, calendars } = useCalendars()

    await loadCalendars()
    setCalendarVisibility('/caldav/alice/personal/', false)
    await loadCalendars()

    expect(calendars.value.find((c) => c.href === '/caldav/alice/personal/')?.visible).toBe(false)
    expect(calendars.value.find((c) => c.href === '/caldav/alice/work/')?.visible).toBe(true)
  })

  it('pauses background polling when document.hidden is true and resumes when visible', async () => {
    vi.useFakeTimers()
    const useCalendars = await loadFreshComposable()

    const TestHost = defineComponent({
      setup() {
        return useCalendars()
      },
      template: '<div />'
    })

    const wrapper = mount(TestHost)

    // Visible: poll fires after 30s
    await vi.advanceTimersByTimeAsync(30000)
    expect(mockRefreshCalendars).toHaveBeenCalledTimes(1)

    // Hide document: polling pauses
    setDocumentHidden(true)
    document.dispatchEvent(new Event('visibilitychange'))

    await vi.advanceTimersByTimeAsync(90000)
    expect(mockRefreshCalendars).toHaveBeenCalledTimes(1)

    // Show document again: polling resumes
    setDocumentHidden(false)
    document.dispatchEvent(new Event('visibilitychange'))

    await vi.advanceTimersByTimeAsync(30000)
    expect(mockRefreshCalendars).toHaveBeenCalledTimes(2)

    wrapper.unmount()

    // After unmount: timer and listeners are cleaned up
    await vi.advanceTimersByTimeAsync(60000)
    expect(mockRefreshCalendars).toHaveBeenCalledTimes(2)
  })

  it('does not start overlapping polls while a previous load is still in flight', async () => {
    vi.useFakeTimers()
    let resolveFirstRefresh: ((value: Calendar[]) => void) | null = null
    mockRefreshCalendars.mockImplementationOnce(
      () =>
        new Promise<Calendar[]>((resolve) => {
          resolveFirstRefresh = resolve
        })
    )

    const useCalendars = await loadFreshComposable()

    const TestHost = defineComponent({
      setup() {
        return useCalendars()
      },
      template: '<div />'
    })

    const wrapper = mount(TestHost)

    // First poll starts and remains in flight
    await vi.advanceTimersByTimeAsync(30000)
    expect(mockRefreshCalendars).toHaveBeenCalledTimes(1)

    // Next two 30s ticks happen while first request is still pending -> skipped
    await vi.advanceTimersByTimeAsync(60000)
    expect(mockRefreshCalendars).toHaveBeenCalledTimes(1)

    // Finish first request
    resolveFirstRefresh?.(makeCalendars())
    await vi.advanceTimersByTimeAsync(0)

    // Next 30s tick runs normally
    await vi.advanceTimersByTimeAsync(30000)
    expect(mockRefreshCalendars).toHaveBeenCalledTimes(2)

    wrapper.unmount()
  })

  it('removes visibilitychange listener on unmount', async () => {
    const addSpy = vi.spyOn(document, 'addEventListener')
    const removeSpy = vi.spyOn(document, 'removeEventListener')
    const useCalendars = await loadFreshComposable()

    const TestHost = defineComponent({
      setup() {
        return useCalendars()
      },
      template: '<div />'
    })

    const wrapper = mount(TestHost)
    const addedCall = addSpy.mock.calls.find(([event]) => event === 'visibilitychange')
    expect(addedCall).toBeDefined()

    wrapper.unmount()
    const removedCall = removeSpy.mock.calls.find(([event]) => event === 'visibilitychange')
    expect(removedCall).toBeDefined()
    expect(removedCall?.[1]).toBe(addedCall?.[1])
  })
})
