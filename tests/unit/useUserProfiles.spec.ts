import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockGetAccessToken = vi.fn()

vi.mock('../../src/caldav/auth', () => ({
  getAccessToken: () => mockGetAccessToken()
}))

async function loadFreshUseUserProfiles() {
  vi.resetModules()
  const mod = await import('../../src/composables/useUserProfiles')
  return mod.useUserProfiles
}

describe('src/composables/useUserProfiles.ts', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    mockGetAccessToken.mockReturnValue('test-token')
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('URL-encodes user IDs containing special characters in direct Graph API lookups', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ displayName: 'Alice Work' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    )

    const useUserProfiles = await loadFreshUseUserProfiles()
    const { loadUserProfile } = useUserProfiles()

    const specialUserId = 'alice+work?admin=true#frag'
    const name = await loadUserProfile(specialUserId)

    expect(name).toBe('Alice Work')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [requestedUrl] = fetchMock.mock.calls[0]
    expect(requestedUrl).toBe(
      `${window.location.origin}/graph/v1.0/users/${encodeURIComponent(specialUserId)}`
    )
    expect(requestedUrl).not.toContain('?admin=true')
    expect(requestedUrl).not.toContain('#frag')
  })

  it('cleans principal URLs and encodes the extracted user ID segment', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ displayName: 'Bob Smith' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    )

    const useUserProfiles = await loadFreshUseUserProfiles()
    const { loadUserProfile } = useUserProfiles()

    const name = await loadUserProfile('/caldav/bob+team@example.com/calendar/')

    expect(name).toBe('Bob Smith')
    expect(fetchMock).toHaveBeenCalledWith(
      `${window.location.origin}/graph/v1.0/users/bob%2Bteam%40example.com`,
      expect.objectContaining({
        headers: {
          Authorization: 'Bearer test-token',
          Accept: 'application/json'
        }
      })
    )
  })

  it('falls back to Graph $search when direct user lookup fails', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 404 })).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          value: [
            { id: 'other-id', displayName: 'Other User', mail: 'other@example.com' },
            {
              id: 'uuid-alice',
              displayName: 'Alice Example',
              onPremisesSamAccountName: 'alice@example.com'
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )

    const useUserProfiles = await loadFreshUseUserProfiles()
    const { loadUserProfile } = useUserProfiles()

    const name = await loadUserProfile('alice@example.com')

    expect(name).toBe('Alice Example')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[0][0]).toBe(
      `${window.location.origin}/graph/v1.0/users/alice%40example.com`
    )
  })

  it('resolves exact user match via Graph $search and caches display name', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          value: [
            { id: 'uuid-1', displayName: 'Wrong Match', mail: 'other@example.com' },
            { id: 'uuid-2', displayName: 'Exact Match', mail: 'target@example.com' }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )

    const useUserProfiles = await loadFreshUseUserProfiles()
    const { resolveUser, userProfiles } = useUserProfiles()

    const resolvedId = await resolveUser('target@example.com')

    expect(resolvedId).toBe('uuid-2')
    expect(userProfiles['uuid-2']).toBe('Exact Match')
  })
})
