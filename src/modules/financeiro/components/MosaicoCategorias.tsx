import { moeda } from '../../../lib/format'
import type { Categoria, Lancamento } from '../types'

const TONS = ['bg-cobalto text-white', 'bg-[#34425a] text-white', 'bg-[#55657d] text-white', 'bg-ceu', 'bg-[#c9d3de]', 'bg-claro']

/** Saídas por categoria, da maior para a menor. O que passa de seis blocos é somado no último. */
export function MosaicoCategorias({ itens, categorias }: { itens: Lancamento[]; categorias: Categoria[] }) {
  const nomes = Object.fromEntries(categorias.map((c) => [c.id, c.nome]))
  const soma = new Map<string, number>()
  for (const l of itens) {
    if (l.tipo !== 'saida') continue
    const nome = (l.categoria_id && nomes[l.categoria_id]) || 'Sem categoria'
    soma.set(nome, (soma.get(nome) ?? 0) + l.valor)
  }
  const ordenadas = [...soma.entries()].sort((a, b) => b[1] - a[1])
  if (ordenadas.length === 0) return <div className="vazio">Nenhuma saída neste mês.</div>

  const blocos = ordenadas.length > TONS.length
    ? [...ordenadas.slice(0, TONS.length - 1), ['Demais categorias', ordenadas.slice(TONS.length - 1).reduce((a, [, v]) => a + v, 0)] as [string, number]]
    : ordenadas
  const total = blocos.reduce((a, [, v]) => a + v, 0)
  const linhas = Array.from({ length: Math.ceil(blocos.length / 2) }, (_, i) => blocos.slice(i * 2, i * 2 + 2))

  return (
    <div className="flex flex-col gap-[3px]">
      {linhas.map((linha, i) => (
        <div key={i} className="flex gap-[3px]" style={{ minHeight: Math.min(130, Math.max(76, (linha.reduce((a, [, v]) => a + v, 0) / total) * 230)) }}>
          {linha.map(([nome, v], j) => (
            <div key={nome} className={`min-w-[34%] rounded p-3 leading-tight ${TONS[i * 2 + j]}`} style={{ flex: `${v} 1 0` }}>
              <div className="font-semibold break-words">{nome}</div>
              <div className="text-[17px] font-bold">{moeda(v)}</div>
              <div className="text-sm">{Math.round((v / total) * 100)}%</div>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
