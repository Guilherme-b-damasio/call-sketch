import { describe, expect, it } from 'vitest'
import { buildUser } from './prompts'
import { Store } from './store'

const line = (s: Store, text: string, who: 'eu' | 'call' = 'call') =>
  s.addLine({ id: 0, who, text, t: '10:00:00', ts: 0 })

describe('rodada no app', () => {
  it('marca as falas com a vez, conta o tempo e conclui no fim', () => {
    const s = new Store()
    let redraws = 0
    s.on('redraw', () => redraws++)
    expect(s.startRound(['Ana', ' ana ', 'Bruno'], 1_000)).toBe(true)
    expect(redraws).toBe(1)
    expect(s.state.round?.people).toEqual(['Ana', 'Bruno'])

    line(s, 'ontem fechei o login')
    s.nextTurn(61_000)
    line(s, 'hoje sigo no relatorio')
    expect(s.state.lines.map((l) => l.turn)).toEqual(['Ana', 'Bruno'])
    expect(s.state.round).toMatchObject({ current: 1, done: false, spent: [60_000, 0] })

    s.setTurn(1, 70_000) // ja e a vez dele: nada muda
    expect(s.state.round?.turnStartedAt).toBe(61_000)
    s.nextTurn(91_000)
    expect(s.state.round).toMatchObject({ current: 1, done: true, spent: [60_000, 30_000] })

    line(s, 'mais alguma coisa')
    expect(s.state.lines.at(-1)?.turn).toBeUndefined()
    s.endRound()
    expect(s.state.round).toBeNull()
  })

  it('pede um bloco por pessoa e so mexe no de quem fala', () => {
    const round = { people: ['Ana', 'Bruno'], current: 1, done: false, startedAt: 0, turnStartedAt: 0, spent: [0, 0] }
    const user = buildUser({ lines: [], current: '', activeMode: 'daily', renderError: null, modeChanged: false, round })
    expect(user).toContain('AGORA E A VEZ DE Bruno')
    expect(user).toContain('Ana, Bruno')
  })
})
