import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import * as z from 'zod/mini'

export type AuthMethod = 'apiKey' | 'userPass'

interface ApiState {
  serverAddress: string
  apiKey: string | undefined
  serverVersion: string
  validConnection: boolean
  validAuth: boolean
  authMethod: AuthMethod
  userId: string | undefined
  username: string | undefined
}

interface ApiActions {
  setServerAddress: (address: string) => void
  setApiKey: (key: string | undefined) => void
  setServerVersion: (version: string) => void
  setConnectionStatus: (valid: boolean, auth: boolean) => void
  setAuthMethod: (method: AuthMethod) => void
  setUserInfo: (
    userId: string | undefined,
    username: string | undefined,
  ) => void
  clearAuth: () => void
}

type ApiStore = ApiState & ApiActions

const initialState: ApiState = {
  serverAddress: '',
  apiKey: undefined,
  serverVersion: '',
  validConnection: false,
  validAuth: false,
  authMethod: 'apiKey',
  userId: undefined,
  username: undefined,
}

/**
 * The persisted connection slice, decoded on rehydrate. Fields written by an
 * older build fall back to their defaults rather than entering the store raw.
 */
const PersistedApiSchema = z.object({
  serverAddress: z.catch(z.string(), ''),
  apiKey: z.catch(z.optional(z.string()), undefined),
  authMethod: z.catch(z.enum(['apiKey', 'userPass']), 'apiKey'),
  userId: z.catch(z.optional(z.string()), undefined),
  username: z.catch(z.optional(z.string()), undefined),
})

/** Sanitizes API key by trimming whitespace */
const sanitizeKey = (val: string | undefined): string | undefined =>
  val?.trim() || undefined

export const useApiStore = create<ApiStore>()(
  persist(
    (set) => ({
      ...initialState,
      setServerAddress: (serverAddress) =>
        set({ serverAddress: serverAddress.trim() }),
      setApiKey: (apiKey) => set({ apiKey: sanitizeKey(apiKey) }),
      setServerVersion: (serverVersion) => set({ serverVersion }),
      setConnectionStatus: (validConnection, validAuth) =>
        set({ validConnection, validAuth }),
      setAuthMethod: (authMethod) => set({ authMethod }),
      setUserInfo: (userId, username) => set({ userId, username }),
      // Keeps serverAddress and userId: signing out is not a switch of query
      // identity, so the shown pages keep their data; the next sign-in sets both.
      clearAuth: () =>
        set({
          apiKey: undefined,
          username: undefined,
          validConnection: false,
          validAuth: false,
          serverVersion: '',
        }),
    }),
    {
      name: 'segment-editor-api',
      partialize: ({
        serverAddress,
        apiKey,
        authMethod,
        userId,
        username,
      }) => ({
        serverAddress,
        apiKey,
        authMethod,
        userId,
        username,
      }),
      merge: (persisted, current) => {
        const decoded = PersistedApiSchema.safeParse(persisted)
        if (!decoded.success) return current

        const p = decoded.data
        return {
          ...current,
          serverAddress: p.serverAddress.trim(),
          apiKey: sanitizeKey(p.apiKey),
          authMethod: p.authMethod,
          userId: p.userId,
          username: p.username,
        }
      },
    },
  ),
)
