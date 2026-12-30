import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Erro } from '../../../components/Erro'
import { LigarContas } from '../../../components/LigarContas'
import { Modal } from '../../../components/Modal'
import { Carregando, Corpo, Numero, Topo } from '../../../components/Pagina'
import { moeda } from '../../../lib/format'
import { useCarregar } from '../../financeiro/api'
import { ContaAPagar } from '../components/ContaAPagar'
import { ContaCasaForm } from '../components/ContaCasaForm'
import { carregarNos, parte, quandoVence, type ContaCasa } from '../nos'

export function ContasCasa() {
  const nos = useCarregar(carregarNos, [])
  const navigate = useNavigate()
  const [editando, setEditando] = useState<ContaCasa | 'nova' | null>(null)
  if (nos.erro) return <Corpo><Erro msg={nos.erro} /></Corpo>
  if (!nos.dados) return <Carregando />
  const { grupo, contas, gastos } = nos.dados
  if (!grupo)
    return (
      <>
        <Topo titulo="Contas da casa" />
        <Corpo><LigarContas /></Corpo>
      </>
    )
  const { eu, outro } = grupo
  // a anual entra dividida por 12, para a média do mês
  const soma = (f: (c: ContaCasa) => number) => contas.reduce((a, c) => a + f(c) / c.intervalo, 0)
  const chegaram = gastos.filter((g) => (g.codigo_barras || g.pix) && !g.data_pagamento && !g.apagado_em).sort((a, b) => a.data_vencimento.localeCompare(b.data_vencimento))
  return (
    <>
      <Topo titulo="Contas da casa" acoes={<button className="btn-topo" onClick={() => setEditando('nova')}>Adicionar conta</button>}>
        <Numero rotulo={contas.some((c) => c.intervalo > 1) ? 'Média por mês' : 'Por mês'} valor={moeda(soma((c) => c.valor))} />
        <Numero rotulo="Sua parte" valor={moeda(soma((c) => parte(c, eu.id)))} destaque />
      </Topo>
      <Corpo>
        {chegaram.length > 0 && (
          <>
            <section className="mb-9">
              <h2 className="titulo mb-3">Chegaram por e-mail</h2>
              <div className="divide-y divide-claro border-y border-claro">
                {chegaram.map((g) => <ContaAPagar key={g.id} g={g} grupo={grupo} onPagar={() => navigate(`/nos?gasto=${g.id}`)} />)}
              </div>
            </section>
            <h2 className="titulo mb-3">Que se repetem</h2>
          </>
        )}
        {contas.length === 0 ? (
          <div className="vazio">Cadastre internet, seguro, IPTU. Cada conta aparece em “A pagar”, no Nós, e entra na soma quando alguém marca como paga.</div>
        ) : (
          <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {contas.map((c) => {
              const minha = c.criado_por === eu.id
              const texto = (
                <>
                  <span className="block truncate text-[17px] font-bold">{c.descricao}</span>
                  <span className="mt-3 block text-[28px] font-extrabold leading-none tracking-tight">{moeda(c.valor)}</span>
                  <span className="mt-2 block">{quandoVence(c)}, {c.pago_por === eu.id ? 'você paga' : `${outro.nome} paga`}</span>
                  <span className="block">{!c.responsavel ? 'Meio a meio' : c.responsavel === eu.id ? 'Só sua' : `Só de ${outro.nome}`}{!minha && `, cadastrada por ${outro.nome}`}</span>
                </>
              )
              return minha ? (
                <button key={c.id} className="cursor-pointer rounded bg-claro p-5 text-left transition hover:bg-ceu" onClick={() => setEditando(c)}>{texto}</button>
              ) : (
                <div key={c.id} className="rounded bg-nevoa p-5">{texto}</div>
              )
            })}
          </div>
        )}
      </Corpo>
      {editando && (
        <Modal titulo={editando === 'nova' ? 'Nova conta da casa' : 'Mudar conta da casa'} onClose={() => setEditando(null)}>
          <ContaCasaForm grupo={grupo} conta={editando === 'nova' ? undefined : editando} onPronto={() => (setEditando(null), nos.recarregar())} />
        </Modal>
      )}
    </>
  )
}
