import { useState } from 'react'
import { Erro } from '../../../components/Erro'
import { Modal } from '../../../components/Modal'
import { dataBR, moeda } from '../../../lib/format'
import { encerrarParcelamento, excluirParcelamento, listarParcelamentos, listarTodasParcelas, useCadastros, useCarregar } from '../api'
import { LancamentoForm } from '../components/LancamentoForm'
import { ListaLancamentos } from '../components/ListaLancamentos'
import type { Parcelamento } from '../types'

export function Parcelamentos() {
  const cad = useCadastros()
  const dados = useCarregar(async () => {
    const [ps, parcelas] = await Promise.all([listarParcelamentos(), listarTodasParcelas()])
    return { ps, parcelas }
  }, [])
  const [novo, setNovo] = useState<'parcelado' | 'recorrente' | null>(null)
  const [aberto, setAberto] = useState<Parcelamento | null>(null)
  const [mostrarFinalizados, setMostrarFinalizados] = useState(false)
  const [erroAcao, setErroAcao] = useState<string | null>(null)

  const erro = cad.erro ?? dados.erro ?? erroAcao
  if (cad.erro || dados.erro) return <Erro msg={erro} />
  if (!cad.dados || !dados.dados) return <div className="text-slate-500">Carregando…</div>
  const { contas, categorias } = cad.dados
  const contaMap = Object.fromEntries(contas.map((c) => [c.id, c]))

  const linhas = dados.dados.ps.map((p) => {
    const parcelas = dados.dados!.parcelas.filter((l) => l.parcelamento_id === p.id)
    const pagas = parcelas.filter((l) => l.data_pagamento)
    const restantes = parcelas.filter((l) => !l.data_pagamento)
    return {
      p,
      parcelas,
      pagas: pagas.length,
      total: parcelas.length,
      falta: restantes.reduce((a, l) => a + l.valor, 0),
      proxima: restantes[0],
    }
  })
  const ativos = linhas.filter((l) => l.proxima)
  const finalizados = linhas.filter((l) => !l.proxima)
  const totalMensal = ativos.reduce((a, l) => a + (l.proxima?.valor ?? 0), 0)

  async function acao(f: () => Promise<void>) {
    try {
      setErroAcao(null)
      await f()
      setAberto(null)
      dados.recarregar()
    } catch (e) {
      setErroAcao((e as Error).message)
    }
  }

  const linha = (l: (typeof linhas)[number]) => (
    <button key={l.p.id} onClick={() => setAberto(l.p)} className="card w-full text-left transition hover:border-indigo-300">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-medium">{l.p.descricao}</div>
          <div className="text-xs text-slate-500">
            {l.p.modo === 'parcelado' ? `Parcelado em ${l.p.num_parcelas}x · total ${moeda(l.p.valor_total)}` : `Todo mês por ${l.p.num_parcelas} meses`}
            {l.p.conta_id && contaMap[l.p.conta_id] && ` · ${contaMap[l.p.conta_id].nome}`}
          </div>
        </div>
        <div className="text-right">
          <div className={`font-semibold ${l.p.tipo === 'entrada' ? 'text-emerald-600' : ''}`}>{l.proxima ? moeda(l.proxima.valor) : '✓ quitado'}</div>
          {l.proxima && <div className="text-xs text-slate-500">próx. {dataBR(l.proxima.data_vencimento)}</div>}
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <div className="h-2 flex-1 rounded bg-slate-100">
          <div className="h-2 rounded bg-indigo-500" style={{ width: `${l.total ? (l.pagas / l.total) * 100 : 0}%` }} />
        </div>
        <span className="text-xs text-slate-500">{l.pagas}/{l.total}</span>
      </div>
      {l.proxima && <div className="mt-1 text-xs text-slate-500">Falta {moeda(l.falta)}</div>}
    </button>
  )

  const abertoLinha = aberto && linhas.find((l) => l.p.id === aberto.id)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">Parcelamentos e recorrentes</h1>
        <div className="ml-auto flex gap-2">
          <button className="btn-ghost border border-slate-200" onClick={() => setNovo('recorrente')}>+ Conta mensal</button>
          <button className="btn-primary" onClick={() => setNovo('parcelado')}>+ Compra parcelada</button>
        </div>
      </div>
      <Erro msg={erroAcao} />
      <div className="card flex items-baseline justify-between">
        <span className="text-sm text-slate-500">Comprometido no próximo mês ({ativos.length} ativos)</span>
        <span className="text-2xl font-semibold">{moeda(totalMensal)}</span>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {ativos.map((l) => linha(l))}
      </div>
      {ativos.length === 0 && <div className="card text-center text-sm text-slate-500">Nenhum parcelamento ativo.</div>}
      {finalizados.length > 0 && (
        <div>
          <button className="text-sm text-indigo-600 hover:underline" onClick={() => setMostrarFinalizados(!mostrarFinalizados)}>
            {mostrarFinalizados ? 'Ocultar' : 'Mostrar'} quitados ({finalizados.length})
          </button>
          {mostrarFinalizados && <div className="mt-3 grid gap-3 opacity-70 md:grid-cols-2">{finalizados.map((l) => linha(l))}</div>}
        </div>
      )}

      {novo && (
        <Modal titulo={novo === 'parcelado' ? 'Nova compra parcelada' : 'Nova conta mensal'} onClose={() => setNovo(null)}>
          <LancamentoForm repetirInicial={novo} contas={contas} categorias={categorias} onSalvo={() => (setNovo(null), dados.recarregar())} />
        </Modal>
      )}
      {abertoLinha && (
        <Modal titulo={abertoLinha.p.descricao} onClose={() => setAberto(null)}>
          <ListaLancamentos itens={abertoLinha.parcelas} contas={contas} categorias={categorias} onMudou={dados.recarregar} />
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            {abertoLinha.proxima && (
              <button
                className="btn-ghost border border-slate-200"
                onClick={() => confirm('Apagar as parcelas ainda não pagas? As pagas ficam no histórico.') && acao(() => encerrarParcelamento(abertoLinha.p.id))}
              >
                Encerrar (apagar pendentes)
              </button>
            )}
            <button
              className="btn-danger"
              onClick={() => confirm('Excluir o parcelamento e TODAS as parcelas, inclusive as pagas?') && acao(() => excluirParcelamento(abertoLinha.p.id))}
            >
              Excluir tudo
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
