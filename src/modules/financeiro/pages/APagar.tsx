import { useState } from 'react'
import { Erro } from '../../../components/Erro'
import { Modal } from '../../../components/Modal'
import { hoje, moeda, somaMeses } from '../../../lib/format'
import { listarLancamentos, useCadastros, useCarregar } from '../api'
import { LancamentoForm } from '../components/LancamentoForm'
import { ListaLancamentos } from '../components/ListaLancamentos'
import type { Lancamento, Tipo } from '../types'

export function APagar() {
  const [tipo, setTipo] = useState<Tipo>('saida')
  const [horizonte, setHorizonte] = useState(3)
  const [novo, setNovo] = useState(false)
  const h = hoje()
  const cad = useCadastros()
  const lanc = useCarregar(() => listarLancamentos({ pendentes: true, tipo, ate: somaMeses(h, horizonte) }), [tipo, horizonte])

  const erro = cad.erro ?? lanc.erro
  if (erro) return <Erro msg={erro} />
  if (!cad.dados || !lanc.dados) return <div className="text-slate-500">Carregando…</div>
  const { contas, categorias } = cad.dados

  const grupos: [string, Lancamento[], string][] = [
    ['Atrasados', lanc.dados.filter((l) => l.data_vencimento < h), 'text-red-600'],
    ['Próximos 7 dias', lanc.dados.filter((l) => l.data_vencimento >= h && l.data_vencimento <= somaDias(h, 7)), 'text-amber-600'],
    ['Depois', lanc.dados.filter((l) => l.data_vencimento > somaDias(h, 7)), 'text-slate-700'],
  ]
  const total = (ls: Lancamento[]) => ls.reduce((a, l) => a + l.valor, 0)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">{tipo === 'saida' ? 'Contas a pagar' : 'Valores a receber'}</h1>
        <select className="input ml-auto w-auto" value={tipo} onChange={(e) => setTipo(e.target.value as Tipo)}>
          <option value="saida">A pagar</option>
          <option value="entrada">A receber</option>
        </select>
        <select className="input w-auto" value={horizonte} onChange={(e) => setHorizonte(Number(e.target.value))}>
          <option value={1}>até 1 mês</option>
          <option value={3}>até 3 meses</option>
          <option value={12}>até 12 meses</option>
          <option value={120}>tudo</option>
        </select>
        <button className="btn-primary" onClick={() => setNovo(true)}>+ Nova conta</button>
      </div>
      <div className="card flex items-baseline justify-between">
        <span className="text-sm text-slate-500">Total pendente no período</span>
        <span className="text-2xl font-semibold">{moeda(total(lanc.dados))}</span>
      </div>
      {grupos.map(([titulo, itens, cor]) =>
        itens.length === 0 ? null : (
          <section key={titulo}>
            <h2 className={`mb-2 flex justify-between font-semibold ${cor}`}>
              <span>{titulo} ({itens.length})</span>
              <span>{moeda(total(itens))}</span>
            </h2>
            <ListaLancamentos itens={itens} contas={contas} categorias={categorias} onMudou={lanc.recarregar} />
          </section>
        ),
      )}
      {lanc.dados.length === 0 && <div className="card text-center text-sm text-slate-500">Nada pendente. 🎉</div>}
      {novo && (
        <Modal titulo="Nova conta" onClose={() => setNovo(false)}>
          <LancamentoForm tipoInicial={tipo} contas={contas} categorias={categorias} onSalvo={() => (setNovo(false), lanc.recarregar())} />
        </Modal>
      )}
    </div>
  )
}

function somaDias(data: string, n: number) {
  const [y, m, d] = data.split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}
