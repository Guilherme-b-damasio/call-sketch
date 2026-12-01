import { describe, expect, it } from 'vitest'
import { cleanPeople, clock, detectTurnCommand, findPerson, type Round, roundTimes } from './round'

const people = ['Ana Souza', 'Bruno', 'Cláudia']

describe('rodada', () => {
  it('entende as frases curtas de passar a vez', () => {
    expect(detectTurnCommand('Próximo!', people)).toBe('next')
    expect(detectTurnCommand('bom, passo a vez', people)).toBe('next')
    expect(detectTurnCommand('passo pra Ana', people)).toBe(0)
    expect(detectTurnCommand('Vez da Claudia.', people)).toBe(2)
    expect(detectTurnCommand('agora o Bruno', people)).toBe(1)
    expect(detectTurnCommand('passo pro Zé', people)).toBeNull()
  })

  it('nao confunde com fala normal', () => {
    expect(detectTurnCommand('o próximo passo é subir o redis', people)).toBeNull()
    expect(detectTurnCommand('ontem eu fiz o deploy e hoje vou pro próximo ticket', people)).toBeNull()
    expect(detectTurnCommand('', people)).toBeNull()
  })

  it('acha pessoa pelo primeiro nome e limpa a lista', () => {
    expect(findPerson(people, 'ana')).toBe(0)
    expect(findPerson(people, 'claudia')).toBe(2)
    expect(cleanPeople(['  Ana ', 'ana', '', 'Bruno  Lima'])).toEqual(['Ana', 'Bruno Lima'])
  })

  it('conta o tempo da vez em andamento', () => {
    const r: Round = { people: ['A', 'B'], current: 1, done: false, startedAt: 0, turnStartedAt: 10_000, spent: [65_000, 5_000] }
    expect(roundTimes(r, 40_000)).toEqual([65_000, 35_000])
    expect(roundTimes({ ...r, done: true }, 40_000)).toEqual([65_000, 5_000])
    expect(clock(65_000)).toBe('1:05')
  })
})
