type AuthListener = (token: string | null) => void

const tikoraOrigin = import.meta.env.VITE_TIKORA_ORIGIN || ''
let accessToken: string | null = null
let expiresAt = 0
const listeners = new Set<AuthListener>()

function trustedOrigin(): string | null {
  if (!tikoraOrigin) return null
  try {
    const url = new URL(tikoraOrigin)
    if (url.protocol !== 'https:' && url.hostname !== 'localhost') return null
    return url.origin
  } catch {
    return null
  }
}

function tokenExpiry(token: string): number {
  try {
    const payload = token.split('.')[1]
    if (!payload) return 0
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/')
    const parsed = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')))
    return typeof parsed.exp === 'number' ? parsed.exp * 1000 : 0
  } catch {
    return 0
  }
}

function publish(token: string | null) {
  accessToken = token
  expiresAt = token ? tokenExpiry(token) : 0
  for (const listener of listeners) listener(getTikoraAccessToken())
}

function receiveAuth(event: MessageEvent) {
  const origin = trustedOrigin()
  if (!origin || event.origin !== origin) return
  const fromOpener = Boolean(window.opener && event.source === window.opener)
  const fromParent = window.parent !== window && event.source === window.parent
  if (!fromOpener && !fromParent) return
  const message = event.data
  if (!message || message.type !== 'TIKORA_MEETWAVE_AUTH' || typeof message.accessToken !== 'string') return
  const token = message.accessToken.trim()
  if (token.length < 40 || token.length > 8192) return
  const expiry = tokenExpiry(token)
  if (!expiry || expiry <= Date.now() + 30_000) return
  publish(token)
}

if (typeof window !== 'undefined') {
  window.addEventListener('message', receiveAuth)
}

export function getTikoraAccessToken(): string | null {
  if (!accessToken) return null
  if (!expiresAt || expiresAt <= Date.now() + 30_000) {
    publish(null)
    return null
  }
  return accessToken
}

export function subscribeToTikoraAuth(listener: AuthListener): () => void {
  listeners.add(listener)
  listener(getTikoraAccessToken())
  return () => listeners.delete(listener)
}

export function requestTikoraAuth(): boolean {
  const origin = trustedOrigin()
  if (!origin || typeof window === 'undefined') return false
  const target = window.opener && !window.opener.closed
    ? window.opener
    : window.parent !== window
      ? window.parent
      : null
  if (!target) return false
  target.postMessage({ type: 'MEETWAVE_AUTH_REQUEST' }, origin)
  return true
}

export function clearTikoraAuth() {
  publish(null)
}
