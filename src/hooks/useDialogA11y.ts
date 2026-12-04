import { useEffect, useRef } from 'react'

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'

type DialogA11yOptions = {
  /** Cierra al pulsar fuera del elemento con la ref. */
  closeOnOutsideClick?: boolean
  /** Bloquea el scroll del fondo mientras el diálogo está abierto. */
  lockScroll?: boolean
}

/**
 * Comportamiento común de diálogos: foco inicial, devolución del foco,
 * Escape, clic fuera y trampa de Tab/Shift+Tab.
 */

/**
 * Contrato `data-portal-layer`: cualquier capa montada por `createPortal` que
 * se abra ENCIMA de un `AltheaOverlay` (pickers anidados) debe llevar
 * `data-portal-layer` en su elemento raíz. AltheaOverlay ignora Escape y
 * clics sobre esa capa para que la capa haga el cierre primero.
 */
export function useDialogA11y<T extends HTMLElement>(
  open: boolean,
  onClose: () => void,
  { closeOnOutsideClick = true, lockScroll = false }: DialogA11yOptions = {},
) {
  const ref = useRef<T>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) { return }
    const node = ref.current
    const previousFocus = document.activeElement as HTMLElement | null

    if (node && !node.contains(document.activeElement)) {
      const first = node.querySelector<HTMLElement>(FOCUSABLE)
      ;(first ?? node).focus()
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab' || !node) { return }
      const focusable = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (!focusable.length) { return }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement
      if (active === node || !node.contains(active)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
      } else if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }

    // Cierra solo si el clic completo (down+click) ocurrió fuera: un clic de
    // apertura no es un clic de cierre y se evita el "click-through" al fondo.
    let downOutside = false
    const onDocDown = (event: MouseEvent) => {
      downOutside = Boolean(node && !node.contains(event.target as Node))
    }
    const onDocClick = (event: MouseEvent) => {
      const outside = Boolean(node && !node.contains(event.target as Node))
      if (downOutside && outside) { onCloseRef.current() }
      downOutside = false
    }

    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDocDown)
    if (closeOnOutsideClick) { document.addEventListener('click', onDocClick) }
    const previousOverflow = document.body.style.overflow
    if (lockScroll) { document.body.style.overflow = 'hidden' }

    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDocDown)
      document.removeEventListener('click', onDocClick)
      if (lockScroll) { document.body.style.overflow = previousOverflow }
      if (previousFocus && document.contains(previousFocus)) { previousFocus.focus() }
    }
  }, [open, closeOnOutsideClick, lockScroll])

  return ref
}
