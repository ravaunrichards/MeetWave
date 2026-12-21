import type { SupabaseClient } from '@supabase/supabase-js'

type SessionMessage = { type: 'TIKORA_AUTH_SESSION'; accessToken: string; refreshToken: string }
type BridgeStatus = 'waiting' | 'authenticated' | 'error'

const allowedOrigins = new Set(
  (import.meta.env.VITE_TIKORA_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((value: string) => value.trim())
    .filter(Boolean),
)

/** Accept a session only from the exact trusted embedding parent origin. */
export function connectTikoraSession(
  client: SupabaseClient,
  onStatus: (status: BridgeStatus, message?: string) => void,
): () => void {
  let active = true
  const notifyParent = (origin: string, payload: Record<string, string>) => {
    if (window.parent !== window) window.parent.postMessage(payload, origin)
  }

  const onMessage = async (event: MessageEvent<unknown>) => {
    if (window.parent === window || event.source !== window.parent) return
    if (!allowedOrigins.has(event.origin)) return
    const message = event.data as Partial<SessionMessage> | null
    if (!message || message.type !== 'TIKORA_AUTH_SESSION') return
    if (typeof message.accessToken !== 'string' || message.accessToken.length < 20 ||
        typeof message.refreshToken !== 'string' || message.refreshToken.length < 20) {
      notifyParent(event.origin, { type: 'MEETWAVE_AUTH_ERROR', message: 'Invalid session payload.' })
      onStatus('error', 'Tikora sent an invalid session payload.')
      return
    }

    const { error } = await client.auth.setSession({
      access_token: message.accessToken,
      refresh_token: message.refreshToken,
    })
    if (!active) return
    if (error) {
      notifyParent(event.origin, { type: 'MEETWAVE_AUTH_ERROR', message: 'Session exchange failed.' })
      onStatus('error', 'Tikora session could not be established.')
      return
    }
    notifyParent(event.origin, { type: 'MEETWAVE_AUTHENTICATED' })
    onStatus('authenticated')
  }

  window.addEventListener('message', onMessage)
  if (window.parent !== window) {
    for (const origin of allowedOrigins) notifyParent(origin, { type: 'MEETWAVE_READY' })
  }
  return () => {
    active = false
    window.removeEventListener('message', onMessage)
  }
}
