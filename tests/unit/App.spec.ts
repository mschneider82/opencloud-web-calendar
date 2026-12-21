import { describe, it, expect, vi, beforeEach } from 'vitest'
import { isRef } from 'vue'
import type { ApplicationSetupOptions, AppMenuItemExtension } from '@opencloud-eu/web-pkg'

const mockUserStore = {
  user: {
    preferredLanguage: 'en'
  }
}

vi.mock('@opencloud-eu/web-pkg', () => ({
  defineWebApplication: <T>(config: T) => config,
  useUserStore: () => mockUserStore
}))

vi.mock('@opencloud-eu/web-client', () => ({
  urlJoin: (...parts: string[]) => parts.join('/')
}))

vi.mock('@opencloud-eu/extension-sdk/tailwind.css', () => ({}))

import webCalendarApp from '../../src/index'

describe('web-calendar extension registration (src/index.ts)', () => {
  beforeEach(() => {
    mockUserStore.user = { preferredLanguage: 'en' }
  })

  it('registers appInfo with id, name, icon, and color', () => {
    const result = webCalendarApp.setup({} as ApplicationSetupOptions)

    expect(result.appInfo).toEqual({
      id: 'web-calendar',
      name: 'Web Calendar',
      icon: 'calendar',
      color: '#3788d8'
    })
  })

  it('registers the root user-authenticated route', () => {
    const result = webCalendarApp.setup({} as ApplicationSetupOptions)

    expect(Array.isArray(result.routes)).toBe(true)
    const routes = Array.isArray(result.routes) ? result.routes : []
    expect(routes).toHaveLength(1)
    const [rootRoute] = routes
    expect(rootRoute.path).toBe('/')
    expect(rootRoute.name).toBe('web-calendar')
    expect(rootRoute.meta).toEqual({
      authContext: 'user',
      title: 'Web Calendar'
    })
    expect(typeof rootRoute.component).toBe('function')
  })

  it('registers an appMenuItem extension pointing to web-calendar', () => {
    const result = webCalendarApp.setup({} as ApplicationSetupOptions)

    expect(isRef(result.extensions)).toBe(true)
    const extensions = isRef(result.extensions)
      ? result.extensions.value
      : (result.extensions ?? [])
    expect(extensions).toHaveLength(1)

    const menuItem = extensions[0] as AppMenuItemExtension
    expect(menuItem.id).toBe('app.web-calendar.menuItem')
    expect(menuItem.type).toBe('appMenuItem')
    expect(menuItem.icon).toBe('calendar')
    expect(menuItem.color).toBe('#3788d8')
    expect(menuItem.path).toBe('web-calendar')
    expect(typeof menuItem.label === 'function' ? menuItem.label() : menuItem.label).toBe(
      'Web Calendar'
    )
  })

  it('localizes appInfo and route title using the user preferred language', () => {
    mockUserStore.user = { preferredLanguage: 'de-DE' }

    const result = webCalendarApp.setup({} as ApplicationSetupOptions)

    expect(result.appInfo.name).toBe('Web-Kalender')
    const routes = Array.isArray(result.routes) ? result.routes : []
    expect(routes[0]?.meta?.title).toBe('Web-Kalender')
  })
})
