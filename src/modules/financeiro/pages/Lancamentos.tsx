import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Erro } from '../../../components/Erro'
import { Modal } from '../../../components/Modal'
import { deslocaMes, limitesMes, mesAtual, moeda, nomeMes } from '../../../lib/format'
import { listarLancamentos, useCadastros, useCarregar } from '../api'
import { LancamentoForm } from '../components/LancamentoForm'
import { ListaLancamentos } from '../components/ListaLancamentos'
import type { Tipo } from '../types'

export function Lancamentos() {
  const [sp, setSp] = useSearchParams()
  const mes = sp.get('mes') ?? mesAtual()
  const [tipo, setTipo] = useState<Tipo | ''>('')
  const [status, setStatus] = useState<'' | 'pendente' | 'pago'>('')
  const [cat, setCat] = useState('')
  const [busca, setBusca] = useState('')
  const [novo, setNovo] = useState(false)
  const cad = useCadastros()
  const { inicio, fim } = limitesMes(mes)
  const lanc = useCarregar(() => listarLancamentos({ de: inicio, ate: fim }), [mes])

  const erro = cad.erro ?? lanc.erro
  if (erro) return <Erro msg={erro} />
  if (!cad.dados || !lanc.dados) return <div className="text-slate-500">Carregando…</div>
  const { contas, categorias } = cad.dados

  const itens = lanc.dados.filter(
    (l) =>
      (!tipo || l.tipo === tipo) &&
      (!status || (status === 'pago') === (l.data_pagamento != null)) &&
      (!cat || l.categoria_id === cat) &&
      (!busca || l.descricao.toLowerCase().includes(busca.toLowerCase())),
  )
  const ent = itens.filter((l) => l.tipo === 'entrada').reduce((a, l) => a + l.valor, 0)
  const sai = itens.filter((l) => l.tipo === 'saida').reduce((a, l) => a + l.valor, 0)
  const irPara = (m: string) => setSp({ mes: m })

  // Totais por categoria (saídas)
  const porCat = new Map<string, number>()
  for (const l of itens.filter((l) => l.tipo === 'saida')) porCat.set(l.categoria_id ?? '', (porCat.get(l.categoria_id ?? '') ?? 0) + l.valor)
  const catMap = Object.fromEntries(categorias.map((c) => [c.id, c]))
  const ranking = [...porCat.entries()].sort((a, b) => b[1] - a[1])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-ghost" onClick={() => irPara(deslocaMes(mes, -1))}>‹</button>
        <h1 className="min-w-44 text-center text-xl font-semibold">{nomeMes(mes)}</h1>
        <button className="btn-ghost" onClick={() => irPara(deslocaMes(mes, 1))}>›</button>
        {mes !== mesAtual() && <button className="btn-ghost text-xs" onClick={() => irPara(mesAtual())}>Hoje</button>}
        <button className="btn-primary ml-auto" onClick={() => setNovo(true)}>+ Lançamento</button>
      </div>

      <div className="flex flex-wrap gap-2">
        <input className="input w-48" placeholder="Buscar…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <select className="input w-auto" value={tipo} onChange={(e) => setTipo(e.target.value as Tipo | '')}>
          <option value="">Entradas e saídas</option>
          <option value="entrada">Só entradas</option>
          <option value="saida">Só saídas</option>
        </select>
        <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value as '' | 'pendente' | 'pago')}>
          <option value="">Todos</option>
          <option value="pendente">Pendentes</option>
          <option value="pago">Pagos</option>
        </select>
        <select className="input w-auto" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Todas categorias</option>
          {categorias.map((c) => (
            <option key={c.id} value={c.id}>{c.nome} ({c.tipo === 'entrada' ? 'E' : 'S'})</option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-3 gap-3 text-sm">
        <div className="card py-3"><div className="text-slate-500">Entradas</div><div className="font-semibold text-emerald-600">{moeda(ent)}</div></div>
        <div className="card py-3"><div className="text-slate-500">Saídas</div><div className="font-semibold text-red-600">{moeda(sai)}</div></div>
        <div className="card py-3"><div className="text-slate-500">Saldo</div><div className={`font-semibold ${ent - sai < 0 ? 'text-red-600' : ''}`}>{moeda(ent - sai)}</div></div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <ListaLancamentos itens={itens} contas={contas} categorias={categorias} onMudou={lanc.recarregar} vazio="Nenhum lançamento neste mês." />
        {ranking.length > 0 && (
          <div className="card h-fit">
            <h3 className="mb-3 text-sm font-semibold">Saídas por categoria</h3>
            <div className="space-y-2">
              {ranking.map(([id, v]) => {
                const c = catMap[id]
                return (
                  <div key={id || 'sem'}>
                    <div className="flex justify-between text-xs">
                      <span>{c?.nome ?? 'Sem categoria'}</span>
                      <span className="font-medium">{moeda(v)}</span>
                    </div>
                    <div className="mt-1 h-1.5 rounded bg-slate-100">
                      <div className="h-1.5 rounded" style={{ width: `${(v / sai) * 100}%`, background: c?.cor ?? '#94a3b8' }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {novo && (
        <Modal titulo="Novo lançamento" onClose={() => setNovo(false)}>
          <LancamentoForm contas={contas} categorias={categorias} onSalvo={() => (setNovo(false), lanc.recarregar())} />
        </Modal>
      )}
    </div>
  )
}
