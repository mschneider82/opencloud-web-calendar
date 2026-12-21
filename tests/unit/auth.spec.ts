import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref } from 'vue'
import { CalDAVError } from '../../src/caldav/errors'

const mockUseAuthStore = vi.fn()
const mockUseUserStore = vi.fn()

vi.mock('@opencloud-eu/web-pkg', () => ({
  useAuthStore: () => mockUseAuthStore(),
  useUserStore: () => mockUseUserStore()
}))

import {
  initAuthStore,
  getAccessToken,
  getAuthHeaders,
  getUserId,
  authenticatedFetch
} from '../../src/caldav/auth'

type MockAuthStore = Parameters<typeof initAuthStore>[0]

describe('src/caldav/auth.ts', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    initAuthStore(null)
    mockUseAuthStore.mockImplementation(() => {
      throw new Error('Pinia not active')
    })
    mockUseUserStore.mockImplementation(() => {
      throw new Error('Pinia not active')
    })
    fetchMock.mockResolvedValue(new Response('', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    initAuthStore(null)
    vi.unstubAllGlobals()
  })

  describe('typed store token & user extraction', () => {
    it('extracts accessToken from initialized auth store and builds auth headers', () => {
      initAuthStore({ accessToken: 'secret-token-123' } as unknown as MockAuthStore)

      expect(getAccessToken()).toBe('secret-token-123')
      expect(getAuthHeaders()).toEqual({ Authorization: 'Bearer secret-token-123' })
    })

    it('unwraps ref accessToken and returns null for empty tokens', () => {
      initAuthStore({ accessToken: ref('ref-token-456') } as unknown as MockAuthStore)
      expect(getAccessToken()).toBe('ref-token-456')

      initAuthStore({ accessToken: '' } as unknown as MockAuthStore)
      expect(getAccessToken()).toBeNull()
      expect(getAuthHeaders()).toEqual({})
    })

    it('falls back to useAuthStore() when initAuthStore was not called', () => {
      mockUseAuthStore.mockReturnValue({ accessToken: 'fallback-token' })

      expect(getAccessToken()).toBe('fallback-token')
    })

    it('returns null safely when Pinia is inactive', () => {
      expect(getAccessToken()).toBeNull()
      expect(getUserId()).toBeNull()
    })

    it('extracts user id with fallback order id -> onPremisesSamAccountName -> mail', () => {
      mockUseUserStore.mockReturnValue({
        user: {
          id: 'user-uuid-1',
          onPremisesSamAccountName: 'alice',
          mail: 'alice@example.com'
        }
      })
      expect(getUserId()).toBe('user-uuid-1')

      mockUseUserStore.mockReturnValue({
        user: {
          id: '',
          onPremisesSamAccountName: 'alice',
          mail: 'alice@example.com'
        }
      })
      expect(getUserId()).toBe('alice')

      mockUseUserStore.mockReturnValue({
        user: {
          onPremisesSamAccountName: '',
          mail: 'alice@example.com'
        }
      })
      expect(getUserId()).toBe('alice@example.com')

      mockUseUserStore.mockReturnValue({ user: null })
      expect(getUserId()).toBeNull()
    })
  })

  describe('URL allowlist / SSRF guard', () => {
    beforeEach(() => {
      initAuthStore({ accessToken: 'valid-token' } as unknown as MockAuthStore)
      mockUseUserStore.mockReturnValue({ user: { id: 'alice' } })
    })

    it.each([
      ['/caldav', '/caldav'],
      ['/caldav/alice/personal/', '/caldav/alice/personal/'],
      ['/carddav', '/carddav'],
      ['/carddav/alice/contacts/', '/carddav/alice/contacts/'],
      ['/.sharing/v1/all/list', '/.sharing/v1/all/list'],
      ['/.token/abc123/?foo=bar', '/.token/abc123/?foo=bar']
    ])('allows valid endpoint %s', async (inputUrl, expectedNormalized) => {
      await authenticatedFetch(inputUrl, { method: 'PROPFIND' })

      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [calledUrl, init] = fetchMock.mock.calls[0]
      expect(calledUrl).toBe(expectedNormalized)
      expect(init.credentials).toBe('include')
      const headers = init.headers as Headers
      expect(headers.get('X-Remote-User')).toBe('alice')
      expect(headers.get('Authorization')).toBe('Bearer valid-token')
    })

    it('normalizes same-origin absolute CalDAV URLs to relative paths', async () => {
      const origin = window.location.origin
      await authenticatedFetch(`${origin}/caldav/alice/work/?sync=1#top`)

      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(fetchMock.mock.calls[0][0]).toBe('/caldav/alice/work/?sync=1#top')
    })

    it('rejects empty or whitespace URLs', () => {
      expect(() => authenticatedFetch('')).toThrow(CalDAVError)
      expect(() => authenticatedFetch('   ')).toThrow(CalDAVError)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('rejects cross-origin URLs (SSRF protection)', () => {
      expect(() => authenticatedFetch('https://evil.example/caldav/alice/')).toThrow(
        'Refusing cross-origin CalDAV request'
      )
      expect(() => authenticatedFetch('//evil.example/caldav/alice/')).toThrow(
        'Refusing cross-origin CalDAV request'
      )
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('rejects non-http(s) URL protocols', () => {
      expect(() => authenticatedFetch('javascript:alert(1)')).toThrow(
        'Unsupported CalDAV URL protocol'
      )
      expect(() => authenticatedFetch('file:///caldav/alice/')).toThrow(
        'Unsupported CalDAV URL protocol'
      )
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('rejects same-origin paths outside CalDAV/CardDAV allowlist', () => {
      expect(() => authenticatedFetch('/graph/v1.0/users')).toThrow(
        'Refusing request outside CalDAV/CardDAV endpoint'
      )
      expect(() => authenticatedFetch('/caldav-evil/secret')).toThrow(
        'Refusing request outside CalDAV/CardDAV endpoint'
      )
      expect(() => authenticatedFetch('/caldav/../graph/v1.0/users')).toThrow(
        'Refusing request outside CalDAV/CardDAV endpoint'
      )
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe('header injection guard', () => {
    it('rejects CR/LF characters in X-Remote-User header', () => {
      initAuthStore({ accessToken: 'valid-token' } as unknown as MockAuthStore)
      mockUseUserStore.mockReturnValue({ user: { id: 'alice\r\nX-Injected: evil' } })

      expect(() => authenticatedFetch('/caldav/alice/')).toThrow(
        'Invalid X-Remote-User header value'
      )
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('rejects CR/LF characters in Authorization token', () => {
      initAuthStore({ accessToken: 'bad\ntoken' } as unknown as MockAuthStore)
      mockUseUserStore.mockReturnValue({ user: { id: 'alice' } })

      expect(() => authenticatedFetch('/caldav/alice/')).toThrow(
        'Invalid Authorization header value'
      )
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })
})
