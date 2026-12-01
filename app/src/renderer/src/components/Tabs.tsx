/**
 * Varios diagramas da mesma conversa, em abas. Com uma aba so, aparece so o botao "+ Diagrama"
 * no fim da barra de modos (abre uma janela pra escolher o tipo); com duas ou mais, aparece a
 * faixa de abas em cima do desenho.
 */
import { Plus, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AUTO, type ModeInfo, type Tab } from '@shared/types'
import { api } from '../hooks'
import { cx, ModeIcon } from './ui'

export function tabTitle(tab: Tab, modes: ModeInfo[]): string {
  const id = tab.activeMode || tab.mode
  if (id === AUTO || !id) return 'Automático'
  return modes.find((m) => m.id === id)?.name ?? id
}

/** "+ Diagrama": abre a janela pra escolher o tipo do diagrama novo. */
export function NewTabButton({ modes, compact = false }: { modes: ModeInfo[]; compact?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        title="Abre outro diagrama da mesma conversa, numa aba nova"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={cx(
          'flex shrink-0 items-center gap-1 rounded-lg text-[13px] font-medium text-zinc-500 transition-colors hover:bg-zinc-900/5 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/6 dark:hover:text-zinc-100',
          compact ? 'size-7 justify-center' : 'px-2.5 py-1.5',
        )}
      >
        <Plus className="size-3.5" />
        {!compact && 'Diagrama'}
      </button>
      <NewDiagramDialog open={open} modes={modes} onClose={() => setOpen(false)} />
    </>
  )
}

function NewDiagramDialog({ open, modes, onClose }: { open: boolean; modes: ModeInfo[]; onClose: () => void }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const pick = (id: string) => {
    onClose()
    void api.addTab(id)
  }
  const all = [{ id: AUTO, name: 'Automático', description: 'A IA escolhe o tipo pelo assunto da conversa e troca quando ele mudar.' }, ...modes]

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 grid place-items-center bg-black/30 px-6 pb-6 pt-16 backdrop-blur-sm dark:bg-black/50"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            role="dialog"
            aria-modal
            aria-labelledby="new-diagram-title"
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={{ type: 'spring', stiffness: 500, damping: 36 }}
            className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-50 shadow-2xl dark:border-white/10 dark:bg-ink-850"
          >
            <header className="flex items-start justify-between gap-4 border-b border-zinc-200 px-5 py-3.5 dark:border-white/8">
              <div>
                <h2 id="new-diagram-title" className="text-[15px] font-semibold tracking-tight">
                  Novo diagrama
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Abre numa aba nova, desenhado a partir da mesma conversa.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar"
                className="grid size-7 shrink-0 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-900/5 dark:hover:bg-white/8"
              >
                <X className="size-4" />
              </button>
            </header>
            <div className="grid grid-cols-1 gap-2 overflow-y-auto p-4 sm:grid-cols-2">
              {all.map((m, i) => (
                <motion.button
                  key={m.id}
                  type="button"
                  onClick={() => pick(m.id)}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.02 * i, duration: 0.18 }}
                  className={cx(
                    'group flex items-start gap-3 rounded-xl border p-3 text-left transition-colors',
                    m.id === AUTO
                      ? 'border-accent-500/40 bg-accent-500/8 hover:bg-accent-500/14 sm:col-span-2'
                      : 'border-zinc-200 bg-white hover:border-accent-400/60 hover:bg-accent-500/5 dark:border-white/8 dark:bg-ink-900 dark:hover:border-accent-400/40',
                  )}
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-500/12 text-accent-600 transition-transform group-hover:scale-105 dark:text-accent-300">
                    <ModeIcon id={m.id} className="size-4.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold">{m.name}</span>
                    <span className="mt-0.5 block text-[12px] leading-snug text-zinc-500 first-letter:uppercase dark:text-zinc-400">{m.description}</span>
                  </span>
                </motion.button>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/** Faixa de abas (so aparece com duas ou mais). */
export function TabStrip({ tabs, active, modes }: { tabs: Tab[]; active: string; modes: ModeInfo[] }) {
  if (tabs.length < 2) return null
  return (
    <div
      role="tablist"
      aria-label="Diagramas"
      className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-zinc-200/80 px-3 py-1.5 dark:border-white/6"
    >
      <AnimatePresence initial={false}>
        {tabs.map((t) => {
          const selected = t.id === active
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className={cx(
                'group relative flex shrink-0 items-center rounded-lg text-[12px] font-medium',
                selected
                  ? 'bg-white text-zinc-900 shadow-sm ring-1 ring-zinc-200 dark:bg-ink-800 dark:text-white dark:ring-white/10'
                  : 'text-zinc-500 hover:bg-zinc-900/5 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/6 dark:hover:text-zinc-100',
              )}
            >
              <button
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => void api.selectTab(t.id)}
                className="flex items-center gap-1.5 py-1 pl-2.5 pr-1.5"
              >
                <ModeIcon id={t.activeMode || t.mode} className="size-3.5" />
                {tabTitle(t, modes)}
                {!t.mermaid && <span className="text-zinc-400">· vazio</span>}
              </button>
              <button
                type="button"
                aria-label={`Fechar ${tabTitle(t, modes)}`}
                title="Fechar este diagrama"
                onClick={() => void api.closeTab(t.id)}
                className="mr-1 grid size-5 place-items-center rounded-md text-zinc-400 opacity-60 hover:bg-zinc-900/8 hover:text-zinc-700 group-hover:opacity-100 dark:hover:bg-white/10 dark:hover:text-zinc-200"
              >
                <X className="size-3" />
              </button>
            </motion.div>
          )
        })}
      </AnimatePresence>
      <NewTabButton modes={modes} compact />
    </div>
  )
}
