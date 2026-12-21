import { useAuthStore, useUserStore } from '@opencloud-eu/web-pkg'
import { unref } from 'vue'
import { CalDAVError } from './errors'

type AuthStore = ReturnType<typeof useAuthStore>

let authStore: AuthStore | null = null

export function initAuthStore(store: AuthStore | null): void {
  authStore = store
}

function resolveAuthStore(): AuthStore | null {
  if (authStore) return authStore
  try {
    return useAuthStore()
  } catch {
    return null
  }
}

export function getAccessToken(): string | null {
  const store = resolveAuthStore()
  if (!store) return null
  const token = unref(store.accessToken)
  return typeof token === 'string' && token.length > 0 ? token : null
}

export function getAuthHeaders(): Record<string, string> {
  const token = getAccessToken()
  if (token) {
    return { Authorization: `Bearer ${token}` }
  }
  return {}
}

export function getUserId(): string | null {
  try {
    const userStore = useUserStore()
    const user = unref(userStore.user)
    if (!user) return null
    return user.id || user.onPremisesSamAccountName || user.mail || null
  } catch {
    return null
  }
}

export async function waitForUserId(timeoutMs = 5000): Promise<string | null> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const id = getUserId()
    if (id) return id
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return null
}

export function authenticatedFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const normalizedUrl = normalizeCalDAVUrl(url)
  const headers = new Headers(options.headers)

  // For CalDAV through OpenCloud proxy, we need X-Remote-User instead of Bearer token
  const userId = getUserId()
  if (userId) {
    assertSafeHeaderValue('X-Remote-User', userId)
    headers.set('X-Remote-User', userId)
  }

  // Also include Bearer token for OpenCloud proxy authentication
  const token = getAccessToken()
  if (token) {
    assertSafeHeaderValue('Authorization', token)
    headers.set('Authorization', `Bearer ${token}`)
  }

  return fetch(normalizedUrl, {
    ...options,
    headers,
    credentials: 'include'
  })
}

function normalizeCalDAVUrl(url: string): string {
  if (!url || !url.trim()) {
    throw new CalDAVError('Invalid CalDAV URL')
  }

  const origin = getCurrentOrigin()
  const parsed = new URL(url, origin)

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new CalDAVError('Unsupported CalDAV URL protocol')
  }

  if (parsed.origin !== origin) {
    throw new CalDAVError('Refusing cross-origin CalDAV request')
  }

  if (!(
    parsed.pathname === '/caldav' ||
    parsed.pathname.startsWith('/caldav/') ||
    parsed.pathname === '/carddav' ||
    parsed.pathname.startsWith('/carddav/') ||
    parsed.pathname.startsWith('/.sharing/') ||
    parsed.pathname.startsWith('/.token/')
  )) {
    throw new CalDAVError('Refusing request outside CalDAV/CardDAV endpoint')
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`
}

function getCurrentOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin
  }
  return 'http://localhost'
}

function assertSafeHeaderValue(headerName: string, value: string): void {
  if (/[\r\n]/.test(value)) {
    throw new CalDAVError(`Invalid ${headerName} header value`)
  }
}
