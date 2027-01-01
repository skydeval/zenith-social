import {createRoot, createSignal} from 'solid-js'

/*
 * The phone layout (screens/Phone.tsx): under 800px wide. The same width as
 * phone.css's
 * `@media (max-width: 799px)`.
 */
export const PHONE_QUERY = '(max-width: 799px)'

export const phone = createRoot(() => {
  const q = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(PHONE_QUERY) : undefined
  const [on, setOn] = createSignal(!!q?.matches)
  q?.addEventListener?.('change', (e) => setOn(e.matches))
  return on
})

/*
 * A phone or tablet, at any size and either way up: the app, or a device
 * whose main pointer is a finger. Anything else (a computer, even in a
 * narrow window) is not. Theme, backdrop and text follow this rather than
 * the layout, so mobile and computers each keep their own.
 */
export const PHONE_DEVICE_QUERY = '(pointer: coarse)'

const inApp = () => typeof window !== 'undefined' && !!(window as {Capacitor?: {isNativePlatform?: () => boolean}}).Capacitor?.isNativePlatform?.()

export const phoneDevice = createRoot(() => {
  const q = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(PHONE_DEVICE_QUERY) : undefined
  const [on, setOn] = createSignal(inApp() || !!q?.matches)
  q?.addEventListener?.('change', (e) => setOn(inApp() || e.matches))
  return on
})
