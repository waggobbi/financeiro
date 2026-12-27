import { useState } from 'react'
import { Erro } from '../../../components/Erro'
import { Carregando, Corpo, Numero, Topo } from '../../../components/Pagina'
import { hoje, moeda, somaMeses } from '../../../lib/format'
import { listarLancamentos, useCadastros, useCarregar } from '../api'
import { ListaLancamentos } from '../components/ListaLancamentos'
import { agruparFaturas } from '../faturas'
import type { Lancamento, Tipo } from '../types'

export function APagar() {
  const [tipo, setTipo] = useState<Tipo>('saida')
  const [horizonte, setHorizonte] = useState(3)
  const h = hoje()
  const cad = useCadastros()
  const lanc = useCarregar(() => listarLancamentos({ pendentes: true, ate: somaMeses(h, horizonte) }), [horizonte])

  const erro = cad.erro ?? lanc.erro
  if (erro) return <Corpo><Erro msg={erro} /></Corpo>
  if (!cad.dados || !lanc.dados) return <Carregando />
  const { contas, categorias } = cad.dados
  const itens = agruparFaturas(lanc.dados, contas, true).filter((l) => l.tipo === tipo)

  const grupos: [string, Lancamento[], string][] = [
    ['Atrasados', itens.filter((l) => l.data_vencimento < h), 'bg-rosa'],
    ['Próximos 7 dias', itens.filter((l) => l.data_vencimento >= h && l.data_vencimento <= somaDias(h, 7)), 'bg-manga'],
    ['Depois', itens.filter((l) => l.data_vencimento > somaDias(h, 7)), 'bg-claro'],
  ]
  const total = (ls: Lancamento[]) => ls.reduce((a, l) => a + l.valor, 0)

  return (
    <>
      <Topo
        titulo={tipo === 'saida' ? 'A pagar' : 'A receber'}
        acoes={
          <>
            <select aria-label="Mostrar" className="input w-auto" value={tipo} onChange={(e) => setTipo(e.target.value as Tipo)}>
              <option value="saida">A pagar</option>
              <option value="entrada">A receber</option>
            </select>
            <select aria-label="Período" className="input w-auto" value={horizonte} onChange={(e) => setHorizonte(Number(e.target.value))}>
              <option value={1}>Até 1 mês</option>
              <option value={3}>Até 3 meses</option>
              <option value={12}>Até 12 meses</option>
              <option value={120}>Tudo</option>
            </select>
          </>
        }
      >
        <Numero rotulo="Total pendente no período" valor={moeda(total(itens))} destaque />
      </Topo>
      <Corpo>
        <div className="space-y-9">
          {grupos.map(([titulo, itens, cor]) =>
            itens.length === 0 ? null : (
              <section key={titulo}>
                <h2 className={`flex flex-wrap items-baseline justify-between gap-x-4 rounded px-4 py-3 text-xl font-bold ${cor}`}>
                  <span>{titulo} ({itens.length})</span>
                  <span>{moeda(total(itens))}</span>
                </h2>
                <ListaLancamentos itens={itens} contas={contas} categorias={categorias} onMudou={lanc.recarregar} />
              </section>
            ),
          )}
        </div>
        {itens.length === 0 && <div className="vazio">{tipo === 'saida' ? 'Nada a pagar neste período.' : 'Nada a receber neste período.'}</div>}
      </Corpo>
    </>
  )
}

function somaDias(data: string, n: number) {
  const [y, m, d] = data.split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}
