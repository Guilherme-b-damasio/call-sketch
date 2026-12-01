/**
 * Rodada (daily): cada pessoa tem a sua vez de falar. O que for dito na vez de alguem vai pro
 * bloco dessa pessoa no desenho, e o app conta quanto tempo cada um falou.
 */

export interface Round {
  people: string[]
  current: number // indice de quem esta com a vez
  done: boolean // passou por todo mundo
  startedAt: number // ms
  turnStartedAt: number // ms, inicio da vez atual
  spent: number[] // ms ja falados por pessoa (sem contar a vez atual em andamento)
}

export const MAX_PEOPLE = 20
export const MAX_PERSON_NAME = 30

/** Tempo de cada pessoa ate `now` (inclui a vez em andamento). */
export function roundTimes(r: Round, now: number): number[] {
  return r.people.map((_, i) => r.spent[i] + (!r.done && i === r.current ? Math.max(0, now - r.turnStartedAt) : 0))
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function cleanPeople(names: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of names) {
    const name = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_PERSON_NAME)
    const key = norm(name)
    if (!name || seen.has(key)) continue
    seen.add(key)
    out.push(name)
    if (out.length >= MAX_PEOPLE) break
  }
  return out
}

/** Minusculas, sem acento e sem pontuacao: pra comparar nomes e frases faladas. */
export function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Acha a pessoa pelo nome (inteiro ou so o primeiro nome). */
export function findPerson(people: string[], name: string): number {
  const n = norm(name)
  if (!n) return -1
  const exact = people.findIndex((p) => norm(p) === n)
  if (exact >= 0) return exact
  return people.findIndex((p) => norm(p).split(' ')[0] === n.split(' ')[0])
}

const NEXT = /^(?:(?:entao|bom|beleza|ok|pronto|e isso)\s+)?(?:proximo|proxima|passo a vez|passa a vez|pode ir|proxima pessoa)$/
const TO = /^(?:(?:entao|bom|beleza|ok|pronto|e isso)\s+)?(?:passo (?:a vez )?(?:pr[oa]|para (?:o |a )?)|passa (?:a vez )?(?:pr[oa]|para (?:o |a )?)|vez d[oa]|agora (?:e )?(?:o |a )?|sua vez )(.+)$/

/**
 * Frase curta que passa a vez: "próximo", "passo a vez", "passo pra Ana", "vez do Bruno".
 * So frase curta e inteira, pra nao confundir com "o proximo passo e..." no meio da fala.
 * -> 'next', o indice da pessoa, ou null.
 */
export function detectTurnCommand(text: string, people: string[]): 'next' | number | null {
  const t = norm(text)
  if (!t || t.split(' ').length > 6) return null
  if (NEXT.test(t)) return 'next'
  const m = TO.exec(t)
  if (!m) return null
  const who = findPerson(people, m[1])
  return who >= 0 ? who : null
}
