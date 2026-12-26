import { useEffect, type RefObject } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Keyboard focus management for a dialog or overlay panel.
 * While active it moves focus inside the panel, keeps Tab / Shift+Tab within it,
 * and when it closes it returns focus to the element that was focused before.
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    if (!active) return
    const panel = ref.current
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const items = (): HTMLElement[] => {
      if (!panel) return []
      return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0)
    }
    // Leave already-focused fields (for example an autoFocus input) alone; otherwise focus the first field or control.
    const timer = window.setTimeout(() => {
      if (!panel || panel.contains(document.activeElement)) return
      const list = items()
      const field = list.find((el) => ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
      ;(field || list[0] || panel).focus()
    }, 0)

    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Tab') return
      const list = items()
      if (!list.length) {
        e.preventDefault()
        panel?.focus()
        return
      }
      const first = list[0]
      const last = list[list.length - 1]
      const current = document.activeElement
      if (e.shiftKey) {
        if (current === first || !panel?.contains(current)) {
          e.preventDefault()
          last.focus()
        }
      } else if (current === last || !panel?.contains(current)) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', onKey, true)
      if (previous && document.contains(previous)) previous.focus()
    }
  }, [active, ref])
}
