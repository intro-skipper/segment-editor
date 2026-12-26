import { afterEach, describe, expect, it, vi } from 'vitest'

import { testConnectionWithCredentials } from '@/services/jellyfin/connection'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('testConnectionWithCredentials', () => {
  it.each([
    ['refuses the credentials with 401', 401, true],
    // Jellyfin answers it for a user who is disabled or outside their hours.
    ['refuses the user with 403', 403, true],
    ['fails', 500, false],
  ])(
    'tells whether a server that %s was reached',
    async (_name, status, valid) => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(
        async () => new Response('', { status }),
      )

      const result = await testConnectionWithCredentials({
        serverAddress: 'https://jellyfin.example',
        accessToken: 'token',
      })

      expect(result).toMatchObject({ valid, authenticated: false })
    },
  )
})
