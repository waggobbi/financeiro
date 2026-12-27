import { useState } from 'react'
import { Erro } from '../../../components/Erro'
import { Modal } from '../../../components/Modal'
import { Carregando, Corpo, Numero, Topo } from '../../../components/Pagina'
import { dataBR, moeda } from '../../../lib/format'
import { encerrarParcelamento, excluirParcelamento, listarParcelamentos, listarTodasParcelas, useCadastros, useCarregar } from '../api'
import { BarraParcelas } from '../components/BarraParcelas'
import { LancamentoForm } from '../components/LancamentoForm'
import { ListaLancamentos } from '../components/ListaLancamentos'
import { resumirParcelamentos, type ResumoParcelamento } from '../parcelas'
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

  if (cad.erro || dados.erro) return <Corpo><Erro msg={cad.erro ?? dados.erro} /></Corpo>
  if (!cad.dados || !dados.dados) return <Carregando />
  const { contas, categorias } = cad.dados
  const contaMap = Object.fromEntries(contas.map((c) => [c.id, c]))

  // compra toda do outro, no meu cartão, não é parcelamento meu
  const linhas = resumirParcelamentos(dados.dados.ps, dados.dados.parcelas).filter((l) => l.parcelas.length === 0 || l.parcelas.some((p) => p.valor > 0))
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

  const linha = (l: ResumoParcelamento) => (
    <button key={l.p.id} onClick={() => setAberto(l.p)} className="cursor-pointer rounded bg-nevoa p-5 text-left transition hover:brightness-95">
      <div className="flex items-start justify-between gap-4 text-[19px] font-bold leading-tight">
        <span className="min-w-0 break-words">{l.p.descricao}</span>
        <span className={`whitespace-nowrap ${l.p.tipo === 'entrada' ? 'text-cobalto' : ''}`}>{l.proxima ? moeda(l.proxima.valor) : 'Quitado'}</span>
      </div>
      <div className="mt-1 flex justify-between gap-4 text-suave">
        <span>
          {l.p.modo === 'parcelado' ? `${l.p.num_parcelas} parcelas, total de ${moeda(l.p.valor_total)}` : `Todo mês, por ${l.p.num_parcelas} meses`}
          {l.p.conta_id && contaMap[l.p.conta_id] && `, ${contaMap[l.p.conta_id].nome}`}
        </span>
        {l.proxima && <span className="whitespace-nowrap">vence {dataBR(l.proxima.data_vencimento)}</span>}
      </div>
      <div className="mb-2 mt-4"><BarraParcelas pagas={l.pagas} total={l.total} /></div>
      <div className="flex justify-between gap-4">
        <span>{l.pagas} de {l.total} pagas</span>
        {l.proxima && <span>Faltam {moeda(l.falta)}</span>}
      </div>
    </button>
  )

  const abertoLinha = aberto && linhas.find((l) => l.p.id === aberto.id)

  return (
    <>
      <Topo
        titulo="Parcelamentos"
        acoes={
          <>
            <button className="btn-topo" onClick={() => setNovo('parcelado')}>Compra parcelada</button>
            <button className="btn-topo" onClick={() => setNovo('recorrente')}>Conta mensal</button>
          </>
        }
      >
        <Numero rotulo={`Próximas parcelas (${ativos.length} ${ativos.length === 1 ? 'ativo' : 'ativos'})`} valor={moeda(totalMensal)} destaque />
      </Topo>
      <Corpo>
        <Erro msg={erroAcao} />
        {ativos.length === 0 && <div className="vazio">Nenhum parcelamento ativo. Registre uma compra parcelada ou uma conta que se repete todo mês.</div>}
        <div className="grid gap-1 md:grid-cols-2">{ativos.map((l) => linha(l))}</div>
        {finalizados.length > 0 && (
          <div className="mt-6">
            <button className="btn-ghost" onClick={() => setMostrarFinalizados(!mostrarFinalizados)}>
              {mostrarFinalizados ? 'Ocultar' : 'Mostrar'} quitados ({finalizados.length})
            </button>
            {mostrarFinalizados && <div className="mt-3 grid gap-1 md:grid-cols-2">{finalizados.map((l) => linha(l))}</div>}
          </div>
        )}
      </Corpo>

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
                className="btn-ghost"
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
    </>
  )
}
