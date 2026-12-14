import { useState } from 'react'
import { Link } from 'react-router'
import { Erro } from '../../../components/Erro'
import { Modal } from '../../../components/Modal'
import { hoje, limitesMes, mesAtual, moeda, nomeMes, somaMeses } from '../../../lib/format'
import { listarLancamentos, listarSaldos, useCadastros, useCarregar } from '../api'
import { LancamentoForm } from '../components/LancamentoForm'
import { ListaLancamentos } from '../components/ListaLancamentos'

export function ResumoFinanceiro({ compacto = false }: { compacto?: boolean }) {
  const mes = mesAtual()
  const { inicio, fim } = limitesMes(mes)
  const h = hoje()
  const cad = useCadastros()
  const dados = useCarregar(async () => {
    const [doMes, pendentes, saldos] = await Promise.all([
      listarLancamentos({ de: inicio, ate: fim }),
      listarLancamentos({ pendentes: true, ate: somaMeses(h, 1) }),
      listarSaldos(),
    ])
    return { doMes, pendentes, saldos }
  }, [mes])
  const [novo, setNovo] = useState(false)

  const erro = cad.erro ?? dados.erro
  if (erro) return <Erro msg={erro} />
  if (!cad.dados || !dados.dados) return <div className="text-slate-500">Carregando…</div>

  const { contas, categorias } = cad.dados
  const { doMes, pendentes, saldos } = dados.dados
  const soma = (f: (l: (typeof doMes)[number]) => boolean) => doMes.filter(f).reduce((a, l) => a + l.valor, 0)
  const entradas = soma((l) => l.tipo === 'entrada')
  const saidas = soma((l) => l.tipo === 'saida')
  const saidasPagas = soma((l) => l.tipo === 'saida' && l.data_pagamento != null)
  const saldoTotal = contas.filter((c) => c.ativo && c.tipo !== 'cartao_credito').reduce((a, c) => a + (saldos[c.id] ?? 0), 0)
  const atrasados = pendentes.filter((l) => l.data_vencimento < h)
  const proximos = pendentes.filter((l) => l.data_vencimento >= h)
  const recarregar = () => (dados.recarregar(), cad.recarregar())

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-lg font-semibold sm:text-xl">{compacto ? '💰 Financeiro' : 'Resumo'} · {nomeMes(mes)}</h1>
        <button className="btn-primary whitespace-nowrap" onClick={() => setNovo(true)}>+ Lançamento</button>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card titulo="Saldo em contas" valor={saldoTotal} cor={saldoTotal < 0 ? 'text-red-600' : ''} sub="sem cartões de crédito" />
        <Card titulo="Entradas do mês" valor={entradas} cor="text-emerald-600" />
        <Card titulo="Saídas do mês" valor={saidas} cor="text-red-600" sub={`${moeda(saidasPagas)} já pagos`} />
        <Card titulo="Resultado do mês" valor={entradas - saidas} cor={entradas - saidas < 0 ? 'text-red-600' : 'text-emerald-600'} />
      </div>

      {atrasados.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold text-red-600">⚠ Atrasados ({atrasados.length})</h2>
          <ListaLancamentos itens={atrasados} contas={contas} categorias={categorias} onMudou={recarregar} />
        </section>
      )}
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold">Próximos 30 dias</h2>
          <Link to="/financeiro/a-pagar" className="text-sm text-indigo-600 hover:underline">ver tudo</Link>
        </div>
        <ListaLancamentos
          itens={compacto ? proximos.slice(0, 6) : proximos}
          contas={contas}
          categorias={categorias}
          onMudou={recarregar}
          vazio="Nada pendente nos próximos 30 dias. 🎉"
        />
      </section>

      {!compacto && contas.length === 0 && (
        <div className="card text-sm">
          Dica: cadastre suas contas e cartões em <Link className="text-indigo-600 underline" to="/financeiro/contas">Contas</Link> para acompanhar saldos.
        </div>
      )}

      {novo && (
        <Modal titulo="Novo lançamento" onClose={() => setNovo(false)}>
          <LancamentoForm contas={contas} categorias={categorias} onSalvo={() => (setNovo(false), recarregar())} />
        </Modal>
      )}
    </div>
  )
}

function Card({ titulo, valor, cor, sub }: { titulo: string; valor: number; cor?: string; sub?: string }) {
  return (
    <div className="card">
      <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{titulo}</div>
      <div className={`mt-1 text-lg font-semibold sm:text-2xl ${cor ?? ''}`}>{moeda(valor)}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  )
}
