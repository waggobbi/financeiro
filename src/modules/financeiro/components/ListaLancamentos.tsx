import { useState } from 'react'
import { Modal } from '../../../components/Modal'
import { dataBR, hoje, moeda } from '../../../lib/format'
import { excluirLancamento, marcarPago } from '../api'
import type { Categoria, Conta, Lancamento } from '../types'
import { LancamentoForm } from './LancamentoForm'

export function ListaLancamentos({
  itens,
  contas,
  categorias,
  onMudou,
  vazio = 'Nenhum lançamento.',
}: {
  itens: Lancamento[]
  contas: Conta[]
  categorias: Categoria[]
  onMudou: () => void
  vazio?: string
}) {
  const [editando, setEditando] = useState<Lancamento | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const contaMap = Object.fromEntries(contas.map((c) => [c.id, c]))
  const catMap = Object.fromEntries(categorias.map((c) => [c.id, c]))
  const h = hoje()

  async function acao(f: () => Promise<void>) {
    try {
      setErro(null)
      await f()
      onMudou()
    } catch (e) {
      setErro((e as Error).message)
    }
  }

  if (itens.length === 0) return <div className="card text-center text-sm text-slate-500">{vazio}</div>

  return (
    <>
      {erro && <div className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</div>}
      <div className="card divide-y divide-slate-100 p-0">
        {itens.map((l) => {
          const cat = l.categoria_id ? catMap[l.categoria_id] : null
          const conta = l.conta_id ? contaMap[l.conta_id] : null
          const pendente = !l.data_pagamento
          const atrasado = pendente && l.data_vencimento < h
          return (
            <div key={l.id} className="flex items-center gap-3 px-4 py-3">
              <button
                title={pendente ? 'Marcar como pago' : 'Desmarcar pagamento'}
                onClick={() => acao(() => marcarPago(l.id, pendente ? h : null))}
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs ${pendente ? 'border-slate-300 hover:border-emerald-500' : 'border-emerald-500 bg-emerald-500 text-white'}`}
              >
                {pendente ? '' : '✓'}
              </button>
              <button className="min-w-0 flex-1 text-left" onClick={() => setEditando(l)}>
                <div className="truncate font-medium">
                  {l.descricao}
                  {l.parcela_num != null && <span className="ml-1 text-xs text-slate-400">#{l.parcela_num}</span>}
                </div>
                <div className="flex flex-wrap gap-x-2 text-xs text-slate-500">
                  <span className={atrasado ? 'font-medium text-red-600' : ''}>
                    {atrasado ? 'Venceu ' : 'Vence '}{dataBR(l.data_vencimento)}
                  </span>
                  {!pendente && <span className="text-emerald-600">pago {dataBR(l.data_pagamento)}</span>}
                  {cat && <span style={{ color: cat.cor }}>● {cat.nome}</span>}
                  {conta && <span>{conta.nome}</span>}
                </div>
              </button>
              <div className={`whitespace-nowrap text-right font-semibold ${l.tipo === 'entrada' ? 'text-emerald-600' : 'text-slate-800'}`}>
                {l.tipo === 'entrada' ? '+' : '−'} {moeda(l.valor)}
              </div>
              <button
                className="btn-danger px-2 text-xs"
                title="Excluir"
                onClick={() => confirm(`Excluir "${l.descricao}"?`) && acao(() => excluirLancamento(l.id))}
              >
                🗑
              </button>
            </div>
          )
        })}
      </div>
      {editando && (
        <Modal titulo="Editar lançamento" onClose={() => setEditando(null)}>
          <LancamentoForm inicial={editando} contas={contas} categorias={categorias} onSalvo={() => (setEditando(null), onMudou())} />
        </Modal>
      )}
    </>
  )
}
