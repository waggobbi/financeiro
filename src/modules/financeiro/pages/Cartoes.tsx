import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Erro } from '../../../components/Erro'
import { Icone } from '../../../components/Icone'
import { Modal } from '../../../components/Modal'
import { Carregando, Corpo, Numero, Topo } from '../../../components/Pagina'
import { dataBR, deslocaMes, hoje, moeda, nomeMes } from '../../../lib/format'
import { excluirConta, excluirLancamento, excluirParcelamento, listarParcelamentos, salvarConta, useCadastros, useCarregar } from '../api'
import { cancelarAssinatura, desfazerPagamento, listarComprasCartao, listarFechamentos, listarAssinaturas, listarPagamentos, marcarConferida } from '../cartoes'
import { AssinaturaForm } from '../components/AssinaturaForm'
import { CartaoForm } from '../components/CartaoForm'
import { CompraForm } from '../components/CompraForm'
import { ComprasRecorrentes } from '../components/ComprasRecorrentes'
import { Marcas } from '../components/Marcas'
import { DividaCartao } from '../components/DividaCartao'
import { FechamentoForm, PagarForm } from '../components/FaturaModais'
import { contarImportacoes } from '../importar'
import { aCobrar, cartaoConfigurado, dividaCom, ehCartao, faturaAberta, fechamentoDa, fechamentoNormal, semDataDeCompra, somaFatura, somaFalta, recorrente as ehRecorrente, statusFatura, valorCheio, vencimentoDa, type Cartao, type StatusFatura } from '../faturas'
import { AvisoSoma, CompartilharCartao, CompraDoOutro, LigarCartao } from '../../nos/components/CartaoNos'
import { carregarCartoesNos, type CartaoDosDois, type NosDoCartao } from '../../nos/nos'
import { ehGrupo, juntarRepetidas } from '../repetidas'
import type { Assinatura, Categoria, Conta, FechamentoAlterado, Lancamento, PagamentoCartao } from '../types'

const CARTAO_NOVO: Partial<Conta> = { tipo: 'cartao_credito', cor: '#7c3aed', ativo: true }
const diaMes = (data: string) => dataBR(data).slice(0, 5)
const nomeCurto = (mes: string) => nomeMes(mes).split(' ')[0]
const daFatura = (ls: Lancamento[], cartaoId: string, mes: string) => ls.filter((l) => l.conta_id === cartaoId && l.fatura!.startsWith(mes))

export function Cartoes() {
  const [sp, setSp] = useSearchParams()
  const cad = useCadastros()
  const dados = useCarregar(async () => {
    const [compras, alterados, parcelamentos, pagamentos, assinaturas, nos, importacoes] = await Promise.all([listarComprasCartao(), listarFechamentos(), listarParcelamentos(), listarPagamentos(), listarAssinaturas(), carregarCartoesNos(), contarImportacoes()])
    return { importacoes, compras, alterados, pagamentos, assinaturas, nos, totalParcelas: Object.fromEntries(parcelamentos.map((p) => [p.id, p.num_parcelas])) }
  }, [])
  const [editando, setEditando] = useState<Partial<Conta> | null>(null)
  const [compartilhando, setCompartilhando] = useState<Conta | null>(null)
  const [ligando, setLigando] = useState<CartaoDosDois | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  if (cad.erro || dados.erro) return <Corpo><Erro msg={cad.erro ?? dados.erro} /></Corpo>
  if (!cad.dados || !dados.dados) return <Carregando />

  const { importacoes, compras, alterados, pagamentos, assinaturas, nos, totalParcelas } = dados.dados
  const cartoes = cad.dados.contas.filter(ehCartao).sort((a, b) => Number(b.ativo) - Number(a.ativo))
  const cartao = cartoes.find((c) => c.id === sp.get('cartao')) ?? cartoes[0]
  const h = hoje()
  const recarregar = () => (cad.recarregar(), dados.recarregar())

  const prontos = cartoes.filter(cartaoConfigurado)
  const meus = prontos.filter((c) => !c.de_terceiro)
  const terceiros = prontos.filter((c) => c.de_terceiro && !c.nos_cartao_id)
  const cartaoNosDe = (c: Conta) => nos.cartoes.find((x) => x.id === c.nos_cartao_id)
  const aLigar = nos.cartoes.filter((c) => c.dono === nos.grupo?.outro.id && c.ativo && !c.ligado)
  const devo = terceiros.reduce((a, c) => a + Math.max(0, dividaCom(c, faturaAberta(c, h, alterados), compras, pagamentos).agora), 0)
  const abertas = meus.reduce((a, c) => a + somaFatura(daFatura(compras, c.id, faturaAberta(c, h, alterados)).filter((l) => !l.data_pagamento), true), 0)
  const fechadas = meus.reduce((a, c) => a + somaFatura(aPagar(c, compras, alterados, h), true), 0)

  async function excluir(c: Conta) {
    if (!confirm(`Excluir o cartão ${c.nome}? As compras ficam nos lançamentos, mas sem cartão. Para só parar de usar, desmarque "Em uso".`)) return
    try {
      setErro(null)
      await excluirConta(c.id)
      setSp({})
      recarregar()
    } catch (e) {
      setErro((e as Error).message)
    }
    setEditando(null)
  }

  return (
    <>
      <Topo titulo="Cartões" acoes={<>
        <button className="btn-topo" onClick={() => setEditando(CARTAO_NOVO)}>Adicionar cartão</button>
        <Link className="btn-topo" to={cartao ? `/financeiro/importar?cartao=${cartao.id}` : '/financeiro/importar'}>Importar fatura</Link>
      </>}>
        {meus.length > 0 && (
          <>
            <Numero rotulo="Faturas abertas" valor={moeda(abertas)} />
            <Numero rotulo="Fechadas, a pagar" valor={moeda(fechadas)} destaque />
          </>
        )}
        {terceiros.length > 0 && <Numero rotulo="Devo em cartão de outra pessoa" valor={moeda(devo)} destaque />}
      </Topo>
      <Corpo>
        <Erro msg={erro} />
        {aLigar.map((c) => (
          <div key={c.id} className="mb-6 flex flex-wrap items-center gap-3 rounded bg-manga p-4">
            <p className="min-w-0 flex-1 basis-60 break-words">{nos.grupo!.outro.nome} compartilhou o cartão <strong>{c.nome}</strong> com você. Ligue ao seu hub para ver e lançar compras nele.</p>
            <button className="btn-escuro" onClick={() => setLigando(c)}>Ligar cartão</button>
          </div>
        ))}
        {importacoes > 0 && (
          <div className="mb-6 flex flex-wrap items-center gap-3 rounded bg-manga p-4">
            <p className="min-w-0 flex-1 basis-60">{importacoes === 1 ? 'Há 1 fatura importada' : `Há ${importacoes} faturas importadas`} para conferir e lançar.</p>
            <Link className="btn-escuro" to="/financeiro/importar">Conferir</Link>
          </div>
        )}
        {!cartao ? (
          <div className="vazio">Nenhum cartão cadastrado. Adicione o primeiro com o dia do fechamento e o do vencimento, ou importe uma fatura: o hub preenche os dados do cartão.</div>
        ) : (
          <>
            <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
              {cartoes.map((c) => (
                <BlocoCartao key={c.id} c={c} nos={nos.grupo && cartaoNosDe(c) ? { grupo: nos.grupo, cartao: cartaoNosDe(c)! } : null} atual={c.id === cartao.id} compras={compras} pagamentos={pagamentos} alterados={alterados} hoje={h} onAbrir={() => setSp({ cartao: c.id })} />
              ))}
            </div>
            {cartaoConfigurado(cartao) ? (
              <Fatura
                key={cartao.id}
                cartao={cartao}
                mes={sp.get('fatura') ?? faturaAberta(cartao, h, alterados)}
                onMes={(m) => setSp({ cartao: cartao.id, fatura: m })}
                compras={compras}
                pagamentos={pagamentos.filter((p) => p.conta_id === cartao.id)}
                assinaturas={assinaturas.filter((a) => a.conta_id === cartao.id)}
                alterados={alterados}
                totalParcelas={totalParcelas}
                contas={cad.dados.contas}
                categorias={cad.dados.categorias}
                nos={nos.grupo && cartaoNosDe(cartao) ? { grupo: nos.grupo, cartao: cartaoNosDe(cartao)! } : null}
                correcoes={nos.correcoes}
                compraInicial={sp.get('compra')}
                onCompartilhar={nos.grupo && !cartao.de_terceiro ? () => setCompartilhando(cartao) : undefined}
                onConfigurar={() => setEditando(cartao)}
                onMudou={recarregar}
              />
            ) : (
              <div className="vazio mt-8">
                <p className="mb-4">Para lançar a fatura do <strong>{cartao.nome}</strong>, falta informar o dia do fechamento e o do vencimento.</p>
                <button className="btn-primary" onClick={() => setEditando(cartao)}>Configurar cartão</button>
              </div>
            )}
          </>
        )}
      </Corpo>
      {editando && (
        <Modal titulo={editando.id ? 'Configurar cartão' : 'Novo cartão'} onClose={() => setEditando(null)}>
          <CartaoForm
            inicial={editando}
            onSalvar={async (c) => {
              await salvarConta(c)
              setEditando(null)
              recarregar()
            }}
            onExcluir={editando.id && !editando.nos_cartao_id ? () => void excluir(editando as Conta) : undefined}
          />
        </Modal>
      )}
      {compartilhando && nos.grupo && (
        <Modal titulo={`Compartilhar o ${compartilhando.nome}`} onClose={() => setCompartilhando(null)}>
          <CompartilharCartao conta={compartilhando} grupo={nos.grupo} cartao={cartaoNosDe(compartilhando)} onPronto={() => (setCompartilhando(null), recarregar())} />
        </Modal>
      )}
      {ligando && nos.grupo && (
        <Modal titulo={`Ligar o ${ligando.nome}`} onClose={() => setLigando(null)}>
          <LigarCartao cartao={ligando} grupo={nos.grupo} contas={cartoes} compras={compras} onPronto={() => (setLigando(null), recarregar())} />
        </Modal>
      )}
    </>
  )
}

/** Compras não pagas de faturas que já fecharam. */
function aPagar(c: Cartao, compras: Lancamento[], alterados: FechamentoAlterado[], h: string) {
  const aberta = faturaAberta(c, h, alterados)
  return compras.filter((l) => l.conta_id === c.id && !l.data_pagamento && l.fatura!.slice(0, 7) < aberta)
}

function BlocoCartao({ c, nos, atual, compras, pagamentos, alterados, hoje: h, onAbrir }: { c: Conta; nos: NosDoCartao | null; atual: boolean; compras: Lancamento[]; pagamentos: PagamentoCartao[]; alterados: FechamentoAlterado[]; hoje: string; onAbrir: () => void }) {
  // num cartão do outro, só há limite se ele abriu o cartão inteiro, e aí todas as compras estão aqui
  const usado = somaFatura(compras.filter((l) => l.conta_id === c.id && !l.data_pagamento && !aCobrar(l, h)), true)
  const pronto = cartaoConfigurado(c) ? c : null
  const mes = pronto && faturaAberta(pronto, h, alterados)
  const divida = pronto?.de_terceiro && mes && !nos ? dividaCom(c, mes, compras, pagamentos) : null
  const fechado = pronto && !(nos && c.de_terceiro) ? aPagar(pronto, compras, alterados, h) : []
  const vencida = fechado.some((l) => l.data_vencimento < h)
  return (
    <button
      onClick={onAbrir}
      aria-pressed={atual}
      className={`flex cursor-pointer flex-col rounded p-5 text-left transition ${atual ? 'bg-tinta text-white' : c.ativo ? 'bg-claro hover:bg-ceu' : 'bg-nevoa text-suave hover:bg-claro'}`}
    >
      <span className="flex w-full items-center gap-2 text-[17px] font-bold">
        <span className={`h-4 w-6 shrink-0 rounded-[3px] ${atual ? 'ring-1 ring-white/50' : ''}`} style={{ background: c.cor }} />
        <span className="min-w-0 truncate">{c.nome}</span>
        {!c.ativo && <span className="font-normal">fora de uso</span>}
      </span>
      {pronto && mes && divida ? (
        <>
          <span className="mt-4 text-[28px] font-extrabold leading-none tracking-tight">{moeda(Math.abs(divida.agora))}</span>
          <span className="mt-1.5">{divida.agora > 0 ? 'Você deve agora' : divida.agora < 0 ? 'Você pagou a mais' : 'Nada a pagar agora'}, cartão de outra pessoa</span>
          <span className="mt-1.5">Fecha {diaMes(fechamentoDa(pronto, mes, alterados))}</span>
        </>
      ) : pronto && mes ? (
        <>
          <span className="mt-4 text-[28px] font-extrabold leading-none tracking-tight">{moeda(somaFatura(daFatura(compras, c.id, mes), !c.de_terceiro))}</span>
          <span className="mt-1.5">Fecha {diaMes(fechamentoDa(pronto, mes, alterados))}, vence {diaMes(vencimentoDa(pronto, mes))}</span>
          {nos && <span className="mt-1.5">{c.de_terceiro ? `Sua parte, cartão de ${nos.grupo.outro.nome}` : `Compartilhado com ${nos.grupo.outro.nome}`}</span>}
          {fechado.length > 0 && (
            <span className={`mt-3 rounded px-2 py-1 text-sm font-bold text-tinta ${vencida ? 'bg-rosa' : 'bg-manga'}`}>
              {vencida ? 'Fatura vencida' : 'Fatura fechada'}: {moeda(somaFatura(fechado, true))}
            </span>
          )}
          {c.limite != null && c.limite > 0 && (
            <span className="mt-4 block w-full text-sm">
              <span className={`mb-1.5 block h-2 overflow-hidden rounded-sm ${atual ? 'bg-white/20' : 'bg-white'}`}>
                <span className={`block h-full ${usado > c.limite ? 'bg-alerta' : atual ? 'bg-manga' : 'bg-cobalto'}`} style={{ width: `${Math.max(0, Math.min(100, (usado / c.limite) * 100))}%` }} />
              </span>
              {usado > c.limite ? `Passou ${moeda(usado - c.limite)} do limite` : `${moeda(c.limite - usado)} livres de ${moeda(c.limite)}`}
            </span>
          )}
        </>
      ) : (
        <span className="mt-4">Falta configurar fechamento e vencimento</span>
      )}
    </button>
  )
}

function Conferencia({ itens, conferindo }: { itens: Lancamento[]; conferindo: boolean }) {
  const feitas = itens.filter((l) => l.conferido)
  const soma = (ls: Lancamento[]) => somaFatura(ls, true)
  const tudo = feitas.length === itens.length
  return (
    <div className={`mb-3 rounded p-4 ${tudo ? 'bg-claro' : 'bg-nevoa'}`} role="status">
      <div className="flex flex-wrap justify-between gap-x-4 font-bold">
        <span>{tudo ? 'Fatura conferida' : `${feitas.length} de ${itens.length} conferidas`}</span>
        <span className="tabular-nums">{moeda(soma(feitas))}{!tudo && ` de ${moeda(soma(itens))}`}</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-sm bg-white"><div className="h-full bg-cobalto" style={{ width: `${(feitas.length / itens.length) * 100}%` }} /></div>
      {conferindo && (
        <p className="mt-2 text-sm">
          Marque cada compra que bate com a fatura do banco. Os valores são os cheios, como aparecem lá. Se estiver errada, toque nela para corrigir; se faltar, use “Lançar compra”.
        </p>
      )}
    </div>
  )
}

const STATUS: Record<StatusFatura, [string, string]> = {
  aberta: ['Aberta', 'bg-claro'],
  futura: ['Futura', 'bg-nevoa'],
  fechada: ['Fechada, a pagar', 'bg-manga'],
  vencida: ['Vencida', 'bg-rosa text-alerta'],
  paga: ['Paga', 'bg-cobalto text-white'],
  vazia: ['Sem compras', 'bg-nevoa'],
}

function Fatura({
  cartao,
  mes,
  onMes,
  compras,
  pagamentos,
  assinaturas,
  alterados,
  totalParcelas,
  contas,
  categorias,
  nos,
  correcoes,
  compraInicial,
  onCompartilhar,
  onConfigurar,
  onMudou,
}: {
  cartao: Cartao
  mes: string
  onMes: (mes: string) => void
  compras: Lancamento[]
  pagamentos: PagamentoCartao[]
  assinaturas: Assinatura[]
  alterados: FechamentoAlterado[]
  totalParcelas: Record<string, number>
  contas: Conta[]
  categorias: Categoria[]
  nos: NosDoCartao | null
  correcoes: Record<string, string>
  /** gasto do Nós a abrir, quando se vem de um pedido de correção */
  compraInicial: string | null
  onCompartilhar?: () => void
  onConfigurar: () => void
  onMudou: () => void
}) {
  const [tela, setTela] = useState<'nova' | 'pagar' | 'fechar' | null>(null)
  const [editando, setEditando] = useState<Lancamento | null>(() => compras.find((l) => compraInicial && l.nos_gasto_id === compraInicial) ?? null)
  const [excluindo, setExcluindo] = useState<Lancamento | null>(null)
  // ao tocar numa cobrança recorrente: muda só ela ou também as próximas
  const [proximasTambem, setProximasTambem] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [conferindo, setConferindo] = useState(false)
  // grupos de compras repetidas que estão abertos
  const [abertos, setAbertos] = useState<string[]>([])
  // marcações feitas agora, para a tela responder antes de o banco confirmar
  const [marcadas, setMarcadas] = useState<Record<string, boolean>>({})
  const h = hoje()
  const itens = daFatura(compras, cartao.id, mes).map((l) => (l.id in marcadas ? { ...l, conferido: marcadas[l.id] } : l))
  const terceiro = cartao.de_terceiro
  const doOutro = nos != null && terceiro
  const linhas = juntarRepetidas(itens, (l) => l.tipo === 'saida' && l.parcela_num == null && !ehRecorrente(l))
    .flatMap((x) => (ehGrupo(x) && abertos.includes(x.chave) ? [x, ...x.itens] : [x]))
  const emAberto = itens.filter((l) => !l.data_pagamento)
  const total = somaFatura(itens, !terceiro)
  const falta = somaFatura(emAberto, !terceiro)
  const minhaParte = somaFatura(itens)
  const status = statusFatura(cartao, mes, itens, alterados, h)
  const fecha = fechamentoDa(cartao, mes, alterados)
  const mudou = fecha !== fechamentoNormal(cartao, mes)
  const [rotulo, corStatus] = doOutro && (status === 'vencida' || status === 'fechada') ? ['Fechada', 'bg-manga'] : terceiro && status === 'vencida' ? STATUS.fechada : STATUS[status]
  const catMap = Object.fromEntries(categorias.map((c) => [c.id, c]))
  const recorrente = somaFatura(itens.filter(ehRecorrente), !terceiro)
  const parcelado = somaFatura(itens.filter((l) => l.parcela_num), !terceiro)
  const assinaturaDe = (l: Lancamento | null) => assinaturas.find((a) => a.id === l?.assinatura_id)
  const editandoRec = assinaturaDe(editando)
  const excluindoRec = assinaturaDe(excluindo)
  const proximas = Array.from({ length: 6 }, (_, i) => deslocaMes(mes, i + 1)).map((m) => ({ m, valor: somaFatura(daFatura(compras, cartao.id, m), !terceiro) }))
  const maior = Math.max(1, ...proximas.map((p) => p.valor))

  const mudouAlgo = () => (setMarcadas({}), onMudou())
  const pronto = () => (setTela(null), setEditando(null), setExcluindo(null), mudouAlgo())
  async function conferir(l: Lancamento) {
    setMarcadas((m) => ({ ...m, [l.id]: !l.conferido }))
    try {
      setErro(null)
      await marcarConferida(l.id, !l.conferido)
      onMudou()
    } catch (e) {
      setMarcadas((m) => ({ ...m, [l.id]: l.conferido }))
      setErro((e as Error).message)
    }
  }
  async function acao(f: () => Promise<void>) {
    try {
      setErro(null)
      await f()
      pronto()
    } catch (e) {
      setExcluindo(null)
      setErro((e as Error).message)
    }
  }

  return (
    <div className="mt-9">
      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex items-center gap-1">
          <button className="btn-ghost w-11 px-0" aria-label={`Ver fatura de ${nomeMes(deslocaMes(mes, -1))}`} onClick={() => onMes(deslocaMes(mes, -1))}><Icone nome="anterior" /></button>
          <button className="btn-ghost w-11 px-0" aria-label={`Ver fatura de ${nomeMes(deslocaMes(mes, 1))}`} onClick={() => onMes(deslocaMes(mes, 1))}><Icone nome="proximo" /></button>
        </div>
        <h2 className="text-[28px] font-extrabold leading-tight tracking-tight">Fatura de {nomeMes(mes).toLowerCase()}</h2>
        <span className={`rounded px-2.5 py-1 font-bold ${corStatus}`}>{rotulo}</span>
        {onCompartilhar && <button className="btn-ghost sm:ml-auto" onClick={onCompartilhar}>{nos?.cartao.ativo ? `Compartilhado com ${nos.grupo.outro.nome}` : 'Compartilhar'}</button>}
        <button className={`btn-ghost ${onCompartilhar ? '' : 'sm:ml-auto'}`} onClick={onConfigurar}>Configurar {cartao.nome}</button>
      </div>
      <Erro msg={erro} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-9 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.8fr)]">
        {/* no celular: total, lançamentos e só depois as próximas faturas */}
        <div className="contents lg:block lg:space-y-8">
          {terceiro ? (
            <>
              {!doOutro && <DividaCartao cartao={cartao} divida={dividaCom(cartao, faturaAberta(cartao, h, alterados), compras, pagamentos)} pagamentos={pagamentos} contas={contas} onMudou={onMudou} />}
              <section className={doOutro ? 'rounded bg-claro p-5' : ''}>
                <h3 className="titulo mb-2">Sua parte nesta fatura</h3>
                <dl className="grid grid-cols-[1fr_auto] gap-y-1">
                  <dt>Total</dt><dd className="text-right font-bold tabular-nums">{moeda(total)}</dd>
                  {!doOutro && <><dt>Falta pagar</dt><dd className="text-right font-bold tabular-nums">{moeda(somaFalta(itens))}</dd></>}
                  {doOutro && nos.cartao.aberto && <><dt>Fatura inteira</dt><dd className="text-right font-bold tabular-nums">{moeda(somaFatura(itens, true))}</dd></>}
                  <dt>{fecha < h ? 'Fechou em' : 'Fecha em'}{mudou && ' (alterado)'}</dt><dd className="text-right font-bold tabular-nums">{dataBR(fecha)}</dd>
                  <dt>Vence em</dt><dd className="text-right font-bold tabular-nums">{dataBR(vencimentoDa(cartao, mes))}</dd>
                </dl>
                {doOutro ? <AvisoSoma nos={nos} /> : <button className="btn-ghost mt-3" onClick={() => setTela('fechar')}>Mudar fechamento</button>}
              </section>
            </>
          ) : (
          <section className={`rounded p-5 ${status === 'vencida' ? 'bg-rosa' : status === 'paga' ? 'bg-claro' : 'bg-manga'}`}>
            <div className="text-[17px] font-semibold">{status === 'paga' ? 'Total pago' : falta !== total ? 'Falta pagar' : 'Total da fatura'}</div>
            <div className="text-[44px] font-extrabold leading-tight tracking-[-0.03em]">{moeda(status === 'paga' ? total : falta)}</div>
            {falta !== total && status !== 'paga' && <div>de {moeda(total)}</div>}
            <dl className="mt-3 grid grid-cols-[1fr_auto] gap-y-1">
              <dt>{fecha < h || (fecha === h && mudou) ? 'Fechou em' : 'Fecha em'}{mudou && (fecha < fechamentoNormal(cartao, mes) ? ' (antecipado)' : ' (alterado)')}</dt><dd className="text-right font-bold tabular-nums">{dataBR(fecha)}</dd>
              <dt>Vence em</dt><dd className="text-right font-bold tabular-nums">{dataBR(vencimentoDa(cartao, mes))}</dd>
              <dt>À vista</dt><dd className="text-right font-bold tabular-nums">{moeda(total - parcelado - recorrente)}</dd>
              <dt>Parcelado</dt><dd className="text-right font-bold tabular-nums">{moeda(parcelado)}</dd>
              {recorrente > 0 && <><dt>Todo mês</dt><dd className="text-right font-bold tabular-nums">{moeda(recorrente)}</dd></>}
              {nos && minhaParte !== total && <><dt>Sua parte</dt><dd className="text-right font-bold tabular-nums">{moeda(minhaParte)}</dd></>}
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              {emAberto.length > 0 && <button className="btn-escuro" onClick={() => setTela('pagar')}>Pagar fatura</button>}
              {status !== 'paga' && (
                <button className="btn bg-white/60 hover:bg-white" onClick={() => setTela('fechar')}>{fecha >= h && !mudou ? 'Antecipar fechamento' : 'Mudar fechamento'}</button>
              )}
              {status === 'paga' && (
                <button className="btn bg-white hover:bg-ceu" onClick={() => confirm('Desfazer o pagamento desta fatura?') && acao(() => desfazerPagamento(cartao.id, mes))}>Desfazer pagamento</button>
              )}
            </div>
          </section>
          )}
          {proximas.some((p) => p.valor !== 0) && (
            <section className="order-last">
              <h3 className="titulo mb-2">Próximas faturas</h3>
              {proximas.map((p) => (
                <button key={p.m} className="grid min-h-11 w-full cursor-pointer grid-cols-[6.5rem_1fr_auto] items-center gap-3 rounded text-left hover:bg-nevoa" onClick={() => onMes(p.m)}>
                  <span>{nomeCurto(p.m)}</span>
                  <span className="h-3"><span className="block h-full rounded-sm bg-ceu" style={{ width: `${(Math.max(0, p.valor) / maior) * 100}%` }} /></span>
                  <span className="font-bold tabular-nums">{moeda(p.valor)}</span>
                </button>
              ))}
            </section>
          )}
          <ComprasRecorrentes cartao={cartao} assinaturas={assinaturas} compras={compras} categorias={categorias} nos={nos} onMudou={mudouAlgo} />
        </div>

        <section>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h3 className="titulo">Lançamentos{itens.length > 0 && ` (${itens.length})`}</h3>
            <div className="flex flex-wrap gap-2">
              {itens.length > 0 && <button className="btn-ghost" aria-pressed={conferindo} onClick={() => setConferindo(!conferindo)}>{conferindo ? 'Terminar conferência' : 'Conferir fatura'}</button>}
              {!(doOutro && !nos.cartao.ativo) && <button className="btn-primary" onClick={() => setTela('nova')}>Lançar compra</button>}
            </div>
          </div>
          {itens.length > 0 && (conferindo || itens.some((l) => l.conferido)) && <Conferencia itens={itens} conferindo={conferindo} />}
          {itens.length === 0 ? (
            <div className="vazio">Nenhuma compra nesta fatura.</div>
          ) : (
            <div className="divide-y divide-claro border-y border-claro">
              {linhas.map((l) => {
                if (ehGrupo(l)) {
                  const aberto = abertos.includes(l.chave)
                  const feitas = l.itens.filter((i) => i.conferido).length
                  return (
                    <button key={l.chave} aria-expanded={aberto} onClick={() => setAbertos(aberto ? abertos.filter((c) => c !== l.chave) : [...abertos, l.chave])} className="flex min-h-15 w-full cursor-pointer items-center gap-3 py-2 text-left hover:bg-nevoa">
                      <span className={`flex w-11 shrink-0 justify-center transition ${aberto ? 'rotate-180' : ''}`}><Icone nome="abrir" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[17px] font-semibold">{l.nome}</span>
                        <span className="text-sm text-suave">{l.itens.length} compras{(conferindo || feitas > 0) && `, ${feitas === l.itens.length ? 'conferidas' : `${feitas} conferidas`}`}</span>
                      </span>
                      <span className="mr-11 whitespace-nowrap pr-2 text-[17px] font-bold tabular-nums sm:pr-3">{moeda(somaFatura(l.itens, conferindo || !terceiro))}</span>
                    </button>
                  )
                }
                const noGrupo = linhas.some((x) => ehGrupo(x) && x.itens.includes(l))
                const cat = l.categoria_id ? catMap[l.categoria_id] : null
                const parcelada = l.parcela_num != null
                return (
                  <div key={l.id} className={`flex items-center gap-2 py-2 sm:gap-3 ${noGrupo ? 'border-l-4 border-l-ceu pl-2 sm:pl-3' : ''} ${conferindo && l.conferido ? 'bg-nevoa' : ''}`}>
                    {conferindo && (
                      <button
                        role="checkbox"
                        aria-checked={l.conferido}
                        aria-label={`Conferida: ${l.descricao}`}
                        onClick={() => conferir(l)}
                        className={`flex size-11 shrink-0 cursor-pointer items-center justify-center rounded ${l.conferido ? 'bg-cobalto text-white' : 'bg-manga hover:brightness-95'}`}
                      >
                        {l.conferido ? <Icone nome="check" /> : <span className="size-5 rounded-[3px] border-2 border-tinta" />}
                      </button>
                    )}
                    <button className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 text-left" onClick={() => (setEditando(l), setProximasTambem(false))}>
                      <span className="w-11 shrink-0 text-sm tabular-nums text-suave">{!semDataDeCompra(l, cartao, alterados) && diaMes(l.data_compra!)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[17px] font-semibold">{l.descricao}</span>
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-suave">
                          <span className={`rounded-[3px] px-1.5 font-semibold text-tinta ${parcelada ? 'bg-ceu' : ehRecorrente(l) ? 'bg-claro' : 'bg-nevoa'}`}>
                            {l.tipo === 'entrada' ? 'Estorno' : parcelada ? `Parcela ${l.parcela_num} de ${totalParcelas[l.parcelamento_id!] ?? l.nos_parcelas ?? '?'}` : ehRecorrente(l) ? 'Todo mês' : 'À vista'}
                          </span>
                          {cat && <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm" style={{ background: cat.cor }} />{cat.nome}</span>}
                          {nos && l.nos_de_quem ? (
                            <span className="rounded-[3px] bg-rosa px-1.5 font-semibold text-tinta">
                              {l.nos_de_quem === 'metade' ? `Dividida, sua parte ${moeda(l.valor)}` : l.nos_de_quem === 'eu' ? `Só sua, ${nos.grupo.outro.nome} vê` : `Só de ${nos.grupo.outro.nome}`}
                            </span>
                          ) : l.valor_compra != null ? (
                            <span>{conferindo ? `Dividida, sua parte ${moeda(l.valor)}` : `Dividida, metade de ${moeda(l.valor_compra)}`}</span>
                          ) : doOutro && <span>Só você vê, fora da soma do Nós</span>}
                          {l.nos_espelho && nos && <span>Lançada por {nos.grupo.outro.nome}</span>}
                          {l.nos_gasto_id && correcoes[l.nos_gasto_id] && <span className="font-semibold text-alerta">Correção pedida</span>}
                          <Marcas l={l} />
                          {!conferindo && l.conferido && <span className="flex items-center gap-0.5"><Icone nome="check" tamanho={14} />Conferida</span>}
                          {!l.data_pagamento && l.valor_pago > 0 && <span className="font-semibold text-cobalto">Faltam {moeda(l.valor - l.valor_pago)}</span>}
                          {l.data_pagamento && status !== 'paga' && <span className="font-semibold text-cobalto">{doOutro ? 'Fatura paga' : 'Pago'}</span>}
                        </span>
                      </span>
                      <span className={`whitespace-nowrap text-[17px] font-bold tabular-nums ${l.tipo === 'entrada' ? 'text-cobalto' : ''}`}>{l.tipo === 'entrada' && '− '}{moeda(conferindo || !terceiro || l.valor === 0 ? valorCheio(l) : l.valor)}</span>
                    </button>
                    {l.nos_espelho ? <span className="w-11 shrink-0" /> : <button className="btn-danger w-11 shrink-0 px-0" title="Excluir" aria-label={`Excluir ${l.descricao}`} onClick={() => setExcluindo(l)}><Icone nome="lixeira" /></button>}
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {editando?.nos_espelho && nos && (
        <Modal titulo={editando.descricao} onClose={() => setEditando(null)}>
          <CompraDoOutro l={editando} nos={nos} categorias={categorias} correcao={correcoes[editando.nos_gasto_id!]} onPronto={pronto} />
        </Modal>
      )}
      {(tela === 'nova' || (editando && !editando.nos_espelho)) && (
        <Modal titulo={editando ? 'Editar compra' : `Lançar no ${cartao.nome}`} onClose={() => (setTela(null), setEditando(null))}>
          {editando?.nos_gasto_id && correcoes[editando.nos_gasto_id] && nos && <p className="mb-4 rounded bg-manga p-3"><strong>{nos.grupo.outro.nome} pediu correção:</strong> {correcoes[editando.nos_gasto_id]}</p>}
          {editandoRec && (
            <div className="mb-4 grid grid-cols-2 gap-2" role="group" aria-label="O que mudar">
              {([[false, 'Só esta'], [true, 'Esta e as próximas']] as [boolean, string][]).map(([p, l]) => (
                <button key={l} type="button" aria-pressed={proximasTambem === p} onClick={() => setProximasTambem(p)} className={`btn px-2 ${proximasTambem === p ? 'bg-tinta text-white' : 'bg-nevoa hover:bg-claro'}`}>{l}</button>
              ))}
            </div>
          )}
          {editando && editandoRec && proximasTambem ? (
            <AssinaturaForm assinatura={editandoRec} cobranca={editando} cartao={cartao} categorias={categorias} nos={nos} onPronto={pronto} />
          ) : (
            <CompraForm
              cartao={cartao}
              mes={mes}
              inicial={editando ?? undefined}
              categorias={categorias}
              alterados={alterados}
              nos={nos && (nos.cartao.ativo || editando?.nos_de_quem) ? nos : null}
              onMudou={mudouAlgo}
              onFechar={() => (setTela(null), setEditando(null))}
            />
          )}
        </Modal>
      )}
      {tela === 'pagar' && (
        <Modal titulo={`Pagar fatura de ${nomeCurto(mes).toLowerCase()}`} onClose={() => setTela(null)}>
          <PagarForm cartao={cartao} mes={mes} itens={itens} contas={contas} onPronto={pronto} />
        </Modal>
      )}
      {tela === 'fechar' && (
        <Modal titulo={`Fechamento da fatura de ${nomeCurto(mes).toLowerCase()}`} onClose={() => setTela(null)}>
          <FechamentoForm cartao={cartao} mes={mes} itens={itens} alterados={alterados} onPronto={pronto} />
        </Modal>
      )}
      {excluindo && (
        <Modal titulo={`Excluir ${excluindo.descricao}?`} onClose={() => setExcluindo(null)}>
          {excluindo.parcelamento_id && <p>Esta é a parcela {excluindo.parcela_num}. Excluir a compra inteira apaga todas as parcelas, inclusive as já pagas.</p>}
          {excluindoRec && <p>Ela se repete todo mês. Cancelar apaga esta cobrança e as próximas; as anteriores ficam nas faturas.</p>}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button className="btn-danger" onClick={() => acao(() => excluirLancamento(excluindo.id))}>{excluindo.parcelamento_id ? 'Só esta parcela' : excluindoRec ? 'Só esta cobrança' : 'Excluir'}</button>
            {excluindoRec && <button className="btn-danger" onClick={() => acao(() => cancelarAssinatura(excluindoRec.id, excluindo.data_compra!))}>Esta e as próximas</button>}
            {excluindo.parcelamento_id && <button className="btn-danger" onClick={() => acao(() => excluirParcelamento(excluindo.parcelamento_id!))}>A compra inteira</button>}
            <button className="btn-ghost" onClick={() => setExcluindo(null)}>Voltar</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
