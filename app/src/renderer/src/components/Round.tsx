/**
 * Rodada (daily): cada pessoa tem a sua vez. O botao "Rodada" abre a janela pra montar a lista;
 * durante a rodada, a barra em cima do desenho mostra de quem e a vez e o tempo de cada um.
 */
import { ArrowDown, ArrowUp, Check, ChevronRight, Plus, Shuffle, Users, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cleanPeople, clock, MAX_PEOPLE, MAX_PERSON_NAME, type Round, roundTimes } from '@shared/round'
import { api } from '../hooks'
import { cx } from './ui'

/** "Rodada": abre a janela pra comecar (some enquanto tem rodada em andamento). */
export function RoundButton({ speakers }: { speakers: Record<string, string> }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        title="Daily: cada pessoa fala na sua vez e ganha um bloco no desenho"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-zinc-500 transition-colors hover:bg-zinc-900/5 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/6 dark:hover:text-zinc-100"
      >
        <Users className="size-3.5" />
        Rodada
      </button>
      <StartRoundDialog open={open} speakers={speakers} onClose={() => setOpen(false)} />
    </>
  )
}

function StartRoundDialog({ open, speakers, onClose }: { open: boolean; speakers: Record<string, string>; onClose: () => void }) {
  const [people, setPeople] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [daily, setDaily] = useState(true)

  // so preenche ao abrir: a lista de quem fala muda a cada fala e nao pode apagar o que foi montado
  const speakersRef = useRef(speakers)
  speakersRef.current = speakers
  useEffect(() => {
    if (!open) return
    setPeople(cleanPeople(Object.values(speakersRef.current)))
    setDraft('')
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const add = () => {
    const next = cleanPeople([...people, ...draft.split(',')])
    setPeople(next)
    setDraft('')
  }
  const move = (i: number, d: number) =>
    setPeople((p) => {
      const j = i + d
      if (j < 0 || j >= p.length) return p
      const out = [...p]
      ;[out[i], out[j]] = [out[j], out[i]]
      return out
    })
  const shuffle = () =>
    setPeople((p) => {
      const out = [...p]
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[out[i], out[j]] = [out[j], out[i]]
      }
      return out
    })
  const start = () => {
    const list = cleanPeople([...people, ...draft.split(',')])
    if (!list.length) return
    onClose()
    void api.startRound(list, daily)
  }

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
            aria-labelledby="round-title"
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={{ type: 'spring', stiffness: 500, damping: 36 }}
            className="flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-50 shadow-2xl dark:border-white/10 dark:bg-ink-850"
          >
            <header className="flex items-start justify-between gap-4 border-b border-zinc-200 px-5 py-3.5 dark:border-white/8">
              <div>
                <h2 id="round-title" className="text-[15px] font-semibold tracking-tight">
                  Rodada
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Cada pessoa fala na sua vez e ganha um bloco no desenho. Passe a vez pelo botão, por Ctrl+Shift+N ou falando "próximo".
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

            <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Ordem ({people.length}/{MAX_PEOPLE})
                </span>
                <button
                  type="button"
                  onClick={shuffle}
                  disabled={people.length < 2}
                  className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-900/5 disabled:opacity-40 dark:hover:bg-white/8"
                >
                  <Shuffle className="size-3.5" /> Embaralhar
                </button>
              </div>

              <ol className="flex flex-col gap-1">
                {people.map((p, i) => (
                  <li
                    key={p}
                    className="group flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 dark:border-white/8 dark:bg-ink-900"
                  >
                    <span className="w-5 text-right text-xs tabular-nums text-zinc-400">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-[13px]">{p}</span>
                    <IconBtn label={`Subir ${p}`} onClick={() => move(i, -1)} disabled={i === 0}>
                      <ArrowUp className="size-3.5" />
                    </IconBtn>
                    <IconBtn label={`Descer ${p}`} onClick={() => move(i, 1)} disabled={i === people.length - 1}>
                      <ArrowDown className="size-3.5" />
                    </IconBtn>
                    <IconBtn label={`Tirar ${p}`} onClick={() => setPeople((l) => l.filter((_, j) => j !== i))}>
                      <X className="size-3.5" />
                    </IconBtn>
                  </li>
                ))}
                {!people.length && (
                  <li className="rounded-lg border border-dashed border-zinc-300 px-3 py-4 text-center text-xs text-zinc-500 dark:border-white/10">
                    Adicione quem vai falar (dá pra colar vários separados por vírgula).
                  </li>
                )}
              </ol>

              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  add()
                }}
              >
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Nome da pessoa"
                  maxLength={MAX_PERSON_NAME * 4}
                  aria-label="Nome da pessoa"
                  className="min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-[13px] outline-none focus:border-accent-400 dark:border-white/10 dark:bg-ink-900"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || people.length >= MAX_PEOPLE}
                  className="flex items-center gap-1 rounded-lg border border-zinc-200 px-3 text-[13px] hover:bg-zinc-900/5 disabled:opacity-40 dark:border-white/10 dark:hover:bg-white/6"
                >
                  <Plus className="size-3.5" /> Adicionar
                </button>
              </form>

              <label className="flex items-center gap-2 text-[13px]">
                <input type="checkbox" checked={daily} onChange={(e) => setDaily(e.target.checked)} className="accent-accent-500" />
                Desenhar como Daily (ontem, hoje, bloqueios)
              </label>
            </div>

            <footer className="flex justify-end gap-2 border-t border-zinc-200 px-5 py-3 dark:border-white/8">
              <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-[13px] text-zinc-500 hover:bg-zinc-900/5 dark:hover:bg-white/6">
                Cancelar
              </button>
              <button
                type="button"
                onClick={start}
                disabled={!people.length && !draft.trim()}
                className="rounded-lg bg-accent-600 px-4 py-1.5 text-[13px] font-medium text-white hover:bg-accent-500 disabled:opacity-40"
              >
                Começar
              </button>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="grid size-6 place-items-center rounded-md text-zinc-400 hover:bg-zinc-900/5 hover:text-zinc-700 disabled:opacity-30 dark:hover:bg-white/8 dark:hover:text-zinc-200"
    >
      {children}
    </button>
  )
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [active])
  return active ? now : Date.now()
}

/** Barra em cima do desenho durante a rodada: quem ja falou, de quem e a vez, e quanto tempo. */
export function RoundBar({ round }: { round: Round }) {
  const now = useNow(!round.done)
  const times = roundTimes(round, now)
  const total = times.reduce((a, b) => a + b, 0)
  const last = round.current >= round.people.length - 1

  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      className="pointer-events-auto absolute inset-x-3 top-3 z-10 flex items-center gap-2 rounded-xl border border-zinc-200 bg-white/90 px-2 py-1.5 shadow-sm backdrop-blur dark:border-white/10 dark:bg-ink-900/85"
      aria-label="Rodada"
    >
      <Users className="ml-1 size-3.5 shrink-0 text-accent-500" />
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
        {round.people.map((p, i) => {
          const current = !round.done && i === round.current
          const spoke = round.done || i < round.current || times[i] > 0
          return (
            <button
              key={p}
              type="button"
              onClick={() => void api.setTurn(i)}
              title={current ? `Vez de ${p}` : `Passar a vez para ${p}`}
              aria-current={current ? 'step' : undefined}
              className={cx(
                'relative flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] transition-colors',
                current
                  ? 'font-semibold text-accent-700 dark:text-white'
                  : 'text-zinc-500 hover:bg-zinc-900/5 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/6 dark:hover:text-zinc-100',
              )}
            >
              {current && (
                <motion.span
                  layoutId="turn-pill"
                  className="absolute inset-0 rounded-lg bg-accent-500/12 ring-1 ring-accent-500/30 dark:bg-accent-500/20"
                />
              )}
              {current && <span className="relative size-1.5 animate-pulse rounded-full bg-accent-500" />}
              {!current && (round.done || i < round.current) && <Check className="relative size-3 text-emerald-500" />}
              <span className="relative">{p}</span>
              {(current || spoke) && <span className="relative tabular-nums opacity-70">{clock(times[i])}</span>}
            </button>
          )
        })}
      </div>
      {round.done ? (
        <>
          <span className="shrink-0 text-[12px] text-zinc-500 dark:text-zinc-400">
            Concluída · <span className="tabular-nums">{clock(total)}</span>
          </span>
          <BarBtn onClick={() => void api.endRound()}>Fechar</BarBtn>
        </>
      ) : (
        <>
          <span className="shrink-0 text-[12px] tabular-nums text-zinc-400" title="Tempo total da rodada">
            {clock(total)}
          </span>
          <BarBtn primary onClick={() => void api.nextTurn()} title="Ctrl+Shift+N ou fale “próximo”">
            {last ? 'Concluir' : 'Próxima'} <ChevronRight className="size-3.5" />
          </BarBtn>
          <BarBtn onClick={() => void api.endRound()}>Encerrar</BarBtn>
        </>
      )}
    </motion.div>
  )
}

function BarBtn({ primary, onClick, title, children }: { primary?: boolean; onClick: () => void; title?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={cx(
        'flex shrink-0 items-center gap-0.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors',
        primary ? 'bg-accent-600 text-white hover:bg-accent-500' : 'text-zinc-500 hover:bg-zinc-900/5 dark:text-zinc-400 dark:hover:bg-white/6',
      )}
    >
      {children}
    </button>
  )
}
