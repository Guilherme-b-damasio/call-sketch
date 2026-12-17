import type { Cursor } from '@shared/types'

/** Cor estavel por pessoa (o id de quem assiste e aleatorio, mas dura a sessao toda). */
function hue(id: string): number {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

/**
 * Cursores de quem assiste, na posicao do desenho. Fica dentro da area que o zoom move;
 * `zoom` desfaz a escala pra seta e o nome ficarem sempre do mesmo tamanho.
 */
export function Cursors({ cursors, zoom }: { cursors: Cursor[]; zoom: number }) {
  return (
    <>
      {cursors.map((c) => {
        const color = `hsl(${hue(c.id)} 80% 52%)`
        return (
          <div
            key={c.id}
            className="pointer-events-none absolute left-0 top-0 z-50 transition-transform duration-100 ease-linear"
            style={{ transform: `translate(${c.x}px, ${c.y}px) scale(${1 / zoom})`, transformOrigin: '0 0' }}
          >
            <svg width="18" height="20" viewBox="0 0 18 20" className="drop-shadow" aria-hidden>
              <path d="M1 1 L1 15 L5 11.5 L8 18.5 L10.6 17.4 L7.6 10.6 L13 10.6 Z" fill={color} stroke="white" strokeWidth="1.3" strokeLinejoin="round" />
            </svg>
            <span
              className="absolute left-4 top-4 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium text-white shadow"
              style={{ background: color }}
            >
              {c.name}
            </span>
          </div>
        )
      })}
    </>
  )
}
