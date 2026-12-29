import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Avatar } from '../../../components/Avatar'
import { Erro } from '../../../components/Erro'
import { Icone } from '../../../components/Icone'
import { LigarContas } from '../../../components/LigarContas'
import { Modal } from '../../../components/Modal'
import { Carregando, Corpo, Numero, SeletorMes, Topo } from '../../../components/Pagina'
import { encerrarGrupo, type Grupo } from '../../../lib/grupo'
import { dataBR, hoje, mesAtual, moeda, nomeMes } from '../../../lib/format'
import { useCadastros, useCarregar } from '../../financeiro/api'
import { AcertoForm, ConfirmarForm, TabelaConta } from '../components/AcertoForm'
import { AceitarPassagem } from '../components/Passagem'
import { ContaCasaForm } from '../components/ContaCasaForm'
import { GastoModal } from '../components/GastoModal'
import { aindaVem, apagarAcerto, carregarNos, contaDoMes, parte, pedirCorrecao, quando, saldoAgora, type Acerto, type Gasto, type Passagem } from '../nos'

const diaMes = (data: string) => dataBR(data).slice(0, 5)

export function Nos() {
  const [sp, setSp] = useSearchParams()
  const mes = sp.get('mes') ?? mesAtual()
  const navigate = useNavigate()
  const cad = useCadastros()
  const nos = useCarregar(carregarNos, [])
  const [tela, setTela] = useState<'fechar' | 'conta' | Acerto | null>(null)
  const [passagem, setPassagem] = useState<Passagem | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  if (cad.erro || nos.erro) return <Corpo><Erro msg={cad.erro ?? nos.erro} /></Corpo>
  if (!cad.dados || !nos.dados) return <Carregando />
  const { grupo, gastos, acertos, contas: casa, passagens } = nos.dados
  if (!grupo)
    return (
      <>
        <Topo titulo="Nós" />
        <Corpo><LigarContas /></Corpo>
      </>
    )

  const { contas, categorias } = cad.dados
  const { eu, outro } = grupo
  const h = hoje()
  const saldo = saldoAgora(gastos, acertos, grupo)
  const conta = contaDoMes(gastos, acertos, grupo, mes)
  const nome = nomeMes(mes).split(' ')[0].toLowerCase()
  const aberto = gastos.find((g) => g.id === sp.get('gasto') && !g.apagado_em)
  const abrir = (id: string | null) => setSp({ ...(sp.get('mes') ? { mes } : {}), ...(id ? { gasto: id } : {}) })

  const previstos = gastos
    .filter((g) => !g.cartao_nome && !g.data_pagamento && !g.apagado_em && (g.data_vencimento.startsWith(mes) || (mes === mesAtual() && g.data_vencimento < h)))
    .sort((a, b) => a.data_vencimento.localeCompare(b.data_vencimento))
  const feitos = [
    // compra de cartão aparece somada por cartão; só a apagada aparece aqui, para explicar a mudança
    ...gastos.filter((g) => (!g.cartao_nome || g.apagado_em) && quando(g)?.startsWith(mes)).map((g) => ({ data: quando(g)!, g, a: null })),
    ...acertos.filter((a) => a.data.startsWith(mes)).map((a) => ({ data: a.data, g: null, a })),
  ].sort((a, b) => b.data.localeCompare(a.data))
  // no mês de hoje, só o que já conta; nos próximos, o que vai entrar
  const cartoes = new Map<string, Gasto[]>()
  for (const g of gastos) {
    if (!g.cartao_nome || g.apagado_em || !g.entra_em!.startsWith(mes) || (mes === mesAtual() && g.entra_em! > h)) continue
    const k = `${g.pago_por}:${g.cartao_nome}`
    cartoes.set(k, [...(cartoes.get(k) ?? []), g])
  }
  const doCartao = [...cartoes.values()].map((gs) => gs.sort((a, b) => b.data_compra!.localeCompare(a.data_compra!))).sort((a, b) => Number(a[0].pago_por === eu.id) - Number(b[0].pago_por === eu.id) || a[0].cartao_nome!.localeCompare(b[0].cartao_nome!))
  const vem = aindaVem(gastos, grupo)
  const ofertas = passagens.filter((p) => p.de === outro.id)
  // a compra que eu lancei se corrige na fatura; a do outro abre aqui
  const abrirGasto = (g: Gasto) => (g.cartao_nome && g.lancado_por === eu.id ? navigate(`/financeiro/cartoes?compra=${g.id}`) : abrir(g.id))
  const aConfirmar = acertos.filter((a) => !a.confirmado_em && a.registrado_por !== eu.id)
  const correcoes = gastos.filter((g) => g.correcao && g.lancado_por === eu.id && !g.apagado_em)

  const pronto = () => (setTela(null), abrir(null), nos.recarregar())
  async function acao(f: () => Promise<void>) {
    try {
      setErro(null)
      await f()
      nos.recarregar()
    } catch (e) {
      setErro((e as Error).message)
    }
  }

  return (
    <>
      <Topo titulo={`Nós em ${nome}`} acoes={<SeletorMes mes={mes} onMudar={(m) => setSp({ mes: m })} />}>
        <Numero rotulo={saldo === 0 ? 'Ninguém deve nada' : saldo < 0 ? `Você deve a ${outro.nome}` : `${outro.nome} deve a você`} valor={moeda(Math.abs(saldo))} destaque />
      </Topo>
      <Corpo>
        <Erro msg={erro} />
        <div className="space-y-2 empty:hidden [&:not(:empty)]:mb-8">
          {aConfirmar.map((a) => (
            <Aviso key={a.id} texto={<>{outro.nome} registrou que {a.de === eu.id ? 'você pagou' : 'pagou a você'} <strong>{moeda(a.valor)}</strong> em {dataBR(a.data)}.</>}>
              <button className="btn-escuro" onClick={() => setTela(a)}>Confirmar</button>
              <button className="btn bg-white/60 hover:bg-white" onClick={() => confirm('Apagar este registro? O valor volta para a conta.') && acao(() => apagarAcerto(a.id))}>Não está certo</button>
            </Aviso>
          ))}
          {ofertas.map((p) => (
            <Aviso key={p.id} texto={<>{outro.nome} quer passar para você as compras que lançou em <strong>{p.nome}</strong>.</>}>
              <button className="btn-escuro" onClick={() => setPassagem(p)}>Ver compras</button>
            </Aviso>
          ))}
          {correcoes.map((g) => (
            <Aviso key={g.id} texto={<>{outro.nome} pediu correção em <strong>{g.descricao}</strong>: {g.correcao}</>}>
              <button className="btn-escuro" onClick={() => abrirGasto(g)}>Abrir</button>
              <button className="btn bg-white/60 hover:bg-white" onClick={() => acao(() => pedirCorrecao(g.id, null))}>Está certo assim</button>
            </Aviso>
          ))}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-9 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <section className="lg:order-2">
            <h2 className="titulo mb-3">A conta de {nome}</h2>
            {conta.linhas.length === 0 ? <p>Nada entrou na conta até aqui.</p> : <TabelaConta {...conta} grupo={grupo} />}
            {vem !== 0 && mes === mesAtual() && <p className="mt-3 text-sm">Ainda não contam as parcelas das próximas faturas: {vem < 0 ? 'você vai dever' : `${outro.nome} vai dever`} mais <strong>{moeda(Math.abs(vem))}</strong>.</p>}
            {mes !== mesAtual() && conta.total !== saldo && <p className="mt-3 text-sm">Esta era a conta no fim de {nome}. O número no alto é o de hoje.</p>}
            <button className="btn-primary mt-4" onClick={() => setTela('fechar')}>Fechar o mês</button>
          </section>
          <div className="space-y-9">
            <section>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2 className="titulo">Contas a pagar</h2>
                <button className="btn-ghost" onClick={() => setTela('conta')}><Icone nome="mais" />Conta que se repete</button>
              </div>
              {previstos.length === 0 && <div className="vazio">{casa.length === 0 ? 'Cadastre seguro, IPTU, internet: a conta aparece aqui quando for vencer.' : `Nada a pagar em ${nome}.`}</div>}
              <div className="divide-y divide-claro border-y border-claro empty:hidden">
                {previstos.map((g) => (
                  <div key={g.id} className="flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[17px] font-semibold">{g.descricao}</span>
                      <span className="text-sm text-suave">
                        <span className={g.data_vencimento < h ? 'font-bold text-alerta' : ''}>{g.data_vencimento < h ? 'Venceu' : 'Vence'} {diaMes(g.data_vencimento)}</span>
                        , {g.pago_por === eu.id ? 'você costuma pagar' : `${outro.nome} costuma pagar`}{g.parcela_num && `, parcela ${g.parcela_num} de ${g.num_parcelas}`}
                      </span>
                    </span>
                    <span className="text-[17px] font-bold tabular-nums whitespace-nowrap">{moeda(g.valor)}</span>
                    <button className="btn-escuro px-3.5" aria-label={`Pagar ${g.descricao}`} onClick={() => abrir(g.id)}>Pagar</button>
                  </div>
                ))}
              </div>
              {casa.length > 0 && <Link className="mt-3 inline-flex min-h-11 items-center font-semibold text-cobalto underline" to="/nos/contas">Ver {casa.length === 1 ? 'a conta cadastrada' : `as ${casa.length} contas cadastradas`}</Link>}
            </section>
            {doCartao.length > 0 && (
              <section>
                <h2 className="titulo mb-3">Nos cartões</h2>
                <div className="divide-y divide-claro border-y border-claro">
                  {doCartao.map((gs) => (
                    <details key={gs[0].id} open className="group">
                      <summary className="flex min-h-15 cursor-pointer list-none items-center gap-3 py-2 hover:bg-nevoa [&::-webkit-details-marker]:hidden">
                        <Avatar pessoa={gs[0].pago_por === eu.id ? eu : outro} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[17px] font-bold">{gs[0].cartao_nome}</span>
                          <span className="text-sm text-suave">{gs[0].pago_por === eu.id ? 'seu cartão' : `cartão de ${outro.nome}`}, {gs.length === 1 ? 'uma compra' : `${gs.length} compras`}</span>
                        </span>
                        <span className="text-right whitespace-nowrap">
                          <span className="block text-[17px] font-bold tabular-nums">{moeda(gs.reduce((a, g) => a + (g.estorno ? -g.valor : g.valor), 0))}</span>
                          <span className="text-sm text-suave">sua parte {moeda(gs.reduce((a, g) => a + parte(g, eu.id), 0))}</span>
                        </span>
                        <span className="text-cobalto transition group-open:rotate-90"><Icone nome="proximo" /></span>
                      </summary>
                      <div className="divide-y divide-claro border-t border-claro">
                        {gs.map((g) => <LinhaCompra key={g.id} g={g} grupo={grupo} onAbrir={() => abrirGasto(g)} />)}
                      </div>
                    </details>
                  ))}
                </div>
                {mes > mesAtual() && <p className="mt-3 text-sm">São parcelas e cobranças que ainda vão entrar na soma.</p>}
              </section>
            )}
            {(feitos.length > 0 || doCartao.length === 0) && (
              <section>
                <h2 className="titulo mb-3">O que já foi pago</h2>
                {feitos.length === 0 ? (
                  <div className="vazio">Nenhum gasto dos dois em {nome}. Use “Novo gasto” para lançar o primeiro.</div>
                ) : (
                  <div className="divide-y divide-claro border-y border-claro">
                    {feitos.map(({ g, a }) => (g ? <LinhaGasto key={g.id} g={g} grupo={grupo} onAbrir={() => abrir(g.id)} /> : (
                      <LinhaAcerto key={a!.id} a={a!} grupo={grupo} onApagar={() => confirm('Apagar este pagamento? O valor volta para a conta.') && acao(() => apagarAcerto(a!.id))} />
                    )))}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
        <details className="mt-12 text-suave">
          <summary className="flex min-h-11 cursor-pointer items-center">Parar de compartilhar com {outro.nome}</summary>
          <p className="max-w-xl">Cada um fica com a própria parte no seu financeiro. As contas ainda não pagas e a soma do que um deve ao outro somem do hub, e isso não dá para desfazer.</p>
          <button
            className="btn-danger mt-2"
            onClick={() => confirm(`Parar de compartilhar com ${outro.nome}? ${saldo === 0 ? '' : `Ainda há ${moeda(Math.abs(saldo))} em aberto. `}Não dá para desfazer.`) && acao(encerrarGrupo)}
          >
            Parar de compartilhar
          </button>
        </details>
      </Corpo>

      {aberto && <GastoModal key={aberto.id} grupo={grupo} gasto={aberto} contas={contas} categorias={categorias} onFechar={() => abrir(null)} onPronto={pronto} />}
      {passagem && (
        <Modal titulo={`Compras de ${outro.nome}`} onClose={() => setPassagem(null)}>
          <AceitarPassagem passagem={passagem} grupo={grupo} contas={contas} onPronto={() => (setPassagem(null), cad.recarregar(), nos.recarregar())} />
        </Modal>
      )}
      {tela === 'fechar' && (
        <Modal titulo="Fechar o mês" onClose={() => setTela(null)}>
          <div className="mb-5"><TabelaConta {...contaDoMes(gastos, acertos, grupo, mesAtual())} grupo={grupo} /></div>
          <AcertoForm grupo={grupo} saldo={saldo} contas={contas} onPronto={pronto} />
        </Modal>
      )}
      {tela === 'conta' && (
        <Modal titulo="Conta que se repete" onClose={() => setTela(null)}>
          <ContaCasaForm grupo={grupo} onPronto={pronto} />
        </Modal>
      )}
      {tela && typeof tela !== 'string' && (
        <Modal titulo="Confirmar pagamento" onClose={() => setTela(null)}>
          <ConfirmarForm acerto={tela} grupo={grupo} contas={contas} onPronto={pronto} />
        </Modal>
      )}
    </>
  )
}

function Aviso({ texto, children }: { texto: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded bg-manga p-4">
      <p className="min-w-0 flex-1 basis-60 break-words">{texto}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}

function LinhaGasto({ g, grupo, onAbrir }: { g: Gasto; grupo: Grupo; onAbrir: () => void }) {
  const minha = parte(g, grupo.eu.id)
  const texto = (
    <>
      <span className="w-11 shrink-0 text-sm tabular-nums text-suave">{diaMes(quando(g)!)}</span>
      <Avatar pessoa={g.pago_por === grupo.eu.id ? grupo.eu : grupo.outro} />
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[17px] font-semibold ${g.apagado_em ? 'line-through' : ''}`}>{g.descricao}</span>
        <span className="flex flex-wrap gap-x-3 text-sm text-suave">
          <span className={`rounded-[3px] px-1.5 font-semibold text-tinta ${g.pago_por === grupo.eu.id ? 'bg-ceu' : 'bg-rosa'}`}>{g.pago_por === grupo.eu.id ? 'Você pagou' : `${grupo.outro.nome} pagou`}</span>
          {g.apagado_em ? <span>Apagado, não conta mais</span> : <span>{minha === 0 ? `Só de ${grupo.outro.nome}` : minha === g.valor ? 'Só seu' : `Sua parte ${moeda(minha)}`}</span>}
          {g.valor_anterior != null && !g.apagado_em && <span>Corrigido, era {moeda(g.valor_anterior)}</span>}
          {g.correcao && <span className="font-semibold text-alerta">Correção pedida</span>}
        </span>
      </span>
      <span className={`text-[17px] font-bold tabular-nums whitespace-nowrap ${g.apagado_em ? 'line-through' : ''}`}>{moeda(g.valor)}</span>
    </>
  )
  if (g.apagado_em) return <div className="flex min-h-15 items-center gap-3 py-2 text-suave">{texto}</div>
  return <button className="flex min-h-15 w-full cursor-pointer items-center gap-3 py-2 text-left hover:bg-nevoa" onClick={onAbrir}>{texto}</button>
}

/** Compra compartilhada no cartão de um dos dois. */
function LinhaCompra({ g, grupo, onAbrir }: { g: Gasto; grupo: Grupo; onAbrir: () => void }) {
  const minha = parte(g, grupo.eu.id)
  return (
    <button className="flex min-h-15 w-full cursor-pointer items-center gap-3 py-2 text-left hover:bg-nevoa" onClick={onAbrir}>
      <span className="w-11 shrink-0 text-sm tabular-nums text-suave">{diaMes(g.data_compra!)}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[17px] font-semibold">{g.descricao}</span>
        <span className="flex flex-wrap gap-x-3 text-sm text-suave">
          <span>{g.responsavel == null ? `Sua parte ${moeda(Math.abs(minha))}` : minha === 0 ? `Só de ${grupo.outro.nome}` : 'Só sua'}</span>
          {g.estorno && <span>Estorno</span>}
          {g.parcela_num && <span>Parcela {g.parcela_num} de {g.num_parcelas}</span>}
          {g.recorrente && <span>Todo mês</span>}
          {g.valor_anterior != null && <span>Corrigida, era {moeda(g.valor_anterior)}</span>}
          {g.correcao && <span className="font-semibold text-alerta">Correção pedida</span>}
        </span>
      </span>
      <span className="text-[17px] font-bold tabular-nums whitespace-nowrap">{g.estorno && '− '}{moeda(g.valor)}</span>
    </button>
  )
}

function LinhaAcerto({ a, grupo, onApagar }: { a: Acerto; grupo: Grupo; onApagar: () => void }) {
  return (
    <div className="flex min-h-15 items-center gap-3 bg-claro py-2">
      <span className="w-11 shrink-0 text-sm tabular-nums text-suave">{diaMes(a.data)}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-semibold">{a.de === grupo.eu.id ? `Você pagou a ${grupo.outro.nome}` : `${grupo.outro.nome} pagou a você`}</span>
        <span className="text-sm text-suave">Acerto{!a.confirmado_em && ', a confirmar'}</span>
      </span>
      <span className="text-[17px] font-bold tabular-nums whitespace-nowrap">{moeda(a.valor)}</span>
      {a.registrado_por === grupo.eu.id && <button className="btn-danger w-11 shrink-0 px-0" title="Apagar" aria-label={`Apagar pagamento de ${moeda(a.valor)}`} onClick={onApagar}><Icone nome="lixeira" /></button>}
    </div>
  )
}
