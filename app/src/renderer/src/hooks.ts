import { useEffect, useState, useSyncExternalStore } from 'react'
import type { AppState, Cursor, ModeInfo } from '@shared/types'

export const api = window.api

/** macOS: botoes da janela a esquerda e atalhos com Cmd. */
export const IS_MAC = /Mac/i.test(navigator.userAgent)

/** Estado vindo do processo principal (atualizado por push). */
export function useAppState(): AppState | null {
  const [state, setState] = useState<AppState | null>(null)
  useEffect(() => {
    let alive = true
    void api.getState().then((s) => alive && setState(s))
    const off = api.onState(setState)
    return () => {
      alive = false
      off()
    }
  }, [])
  return state
}

/** Cursores de quem assiste a sessao que este app compartilha. */
export function useCursors(): Cursor[] {
  const [cursors, setCursors] = useState<Cursor[]>([])
  useEffect(() => api.onCursors(setCursors), [])
  return cursors
}

export function useModes(): ModeInfo[] {
  const [modes, setModes] = useState<ModeInfo[]>([])
  useEffect(() => {
    void api.getModes().then(setModes)
  }, [])
  return modes
}

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')

export function useDark(): boolean {
  return useSyncExternalStore(
    (cb) => {
      darkQuery.addEventListener('change', cb)
      return () => darkQuery.removeEventListener('change', cb)
    },
    () => darkQuery.matches,
  )
}
