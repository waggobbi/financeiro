import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Erro } from '../../../components/Erro'
import { Modal } from '../../../components/Modal'
import { Carregando, Corpo, Numero, SeletorMes, Topo } from '../../../components/Pagina'
import { dataBR, hoje, limitesMes, mesAtual, moeda, nomeMes, somaMeses } from '../../../lib/format'
import { listarLancamentos, listarParcelamentos, listarSaldos, listarTodasParcelas, marcarPago, salvarConta, useCadastros, useCarregar } from '../api'
import { useCofrinhos } from '../cofrinhoApi'
import { guardadoNoMes } from '../cofrinho'
import { limparSoltos } from '../comprovantes'
import { AvisoConferir } from '../components/AvisoConferir'
import { BarraParcelas } from '../components/BarraParcelas'
import { Calendario } from '../components/Calendario'
import { MovCofrinhoForm } from '../components/CofrinhoForms'
import { ContaForm } from '../components/ContaForm'
import { LancamentoForm } from '../components/LancamentoForm'
import { ListaLancamentos } from '../components/ListaLancamentos'
import { MosaicoCategorias } from '../components/MosaicoCategorias'
import { PrimeirosPassos } from '../components/PrimeirosPassos'
import { agruparFaturas, linkFatura, linkGasto } from '../faturas'
import { resumirParcelamentos } from '../parcelas'
import { CONTA_NOVA, type Conta, type Lancamento } from '../types'

type Aberto = { tela: 'dia' | 'pagar'; data: string } | { tela: 'conta' | 'parcelado' | 'guardar' } | null

const somar = (ls: Lancamento[]) => ls.reduce((a, l) => a + l.valor, 0)
const diaMes = (data: string) => dataBR(data).slice(0, 5)

export function ResumoFinanceiro() {
  const [sp, setSp] = useSearchParams()
  const mesPedido = sp.get('mes') ?? mesAtual()
  const h = hoje()
  const cad = useCadastros()
  // carrega à parte: se o cofrinho falhar, o resto do resumo aparece do mesmo jeito
  const cofre = useCofrinhos()
  const dados = useCarregar(async () => {
    const { inicio, fim } = limitesMes(mesPedido)
    const em30 = somaMeses(h, 1)
    const [doMes, pendentes, saldos, ps, parcelas] = await Promise.all([
      listarLancamentos({ de: inicio, ate: fim }),
      listarLancamentos({ pendentes: true, ate: fim > em30 ? fim : em30 }),
      listarSaldos(),
      listarParcelamentos(),
      listarTodasParcelas(),
    ])
    return { mes: mesPedido, doMes, pendentes, saldos, parcelamentos: resumirParcelamentos(ps, parcelas) }
  }, [mesPedido])
  useEffect(() => void limparSoltos(), [])
  const [aberto, setAberto] = useState<Aberto>(null)
  const [erroAcao, setErroAcao] = useState<string | null>(null)

  const erro = cad.erro ?? dados.erro
  if (erro) return <Corpo><Erro msg={erro} /></Corpo>
  if (!cad.dados || !dados.dados) return <Carregando />

  const { contas, categorias } = cad.dados
  const { mes, saldos, parcelamentos } = dados.dados
  const doMes = agruparFaturas(dados.dados.doMes, contas)
  const pendentes = agruparFaturas(dados.dados.pendentes, contas, true).filter((l) => l.tipo === 'saida')
  const { fim } = limitesMes(mes)
  const nome = nomeMes(mes).split(' ')[0]
  const entradas = somar(doMes.filter((l) => l.tipo === 'entrada'))
  const saidas = somar(doMes.filter((l) => l.tipo === 'saida'))
  const aPagar = pendentes.filter((l) => l.data_vencimento <= fim)
  const depois = mes === mesAtual() ? pendentes.filter((l) => l.data_vencimento > fim).slice(0, 4) : []
  const contasDeSaldo = contas.filter((c) => c.ativo && c.tipo !== 'cartao_credito')
  const saldoDe = (c: Conta) => saldos[c.id] ?? 0
  const cofrinhos = cofre.dados?.cofrinhos ?? []
  const guardado = guardadoNoMes(cofre.dados?.movs ?? [], mes)
  const ativos = parcelamentos.filter((l) => l.proxima)
  const comecando = mes === mesAtual() && doMes.length === 0 && pendentes.length === 0 && parcelamentos.length === 0

  const recarregar = () => (dados.recarregar(), cad.recarregar(), cofre.recarregar())
  const salvo = () => (setAberto(null), recarregar())

  async function acao(f: () => Promise<void>) {
    try {
      setErroAcao(null)
      await f()
      recarregar()
    } catch (e) {
      setErroAcao((e as Error).message)
    }
  }
  const calendario = (
    <Calendario
      mes={mes}
      itens={doMes}
      onDia={(data) => setAberto({ tela: doMes.some((l) => l.data_vencimento === data) ? 'dia' : 'pagar', data })}
    />
  )
  const itensDoDia = aberto?.tela === 'dia' ? doMes.filter((l) => l.data_vencimento === aberto.data) : []

  return (
    <>
      <Topo titulo={nome} grande acoes={<SeletorMes mes={mes} onMudar={(m) => setSp({ mes: m })} />}>
        {!comecando && (
          <>
            <Numero rotulo="Entradas do mês" valor={moeda(entradas)} />
            <Numero rotulo="Saídas do mês" valor={moeda(saidas)} />
            <Numero rotulo="Sobra" valor={moeda(entradas - saidas)} destaque />
          </>
        )}
      </Topo>
      <Corpo>
        <Erro msg={erroAcao} />
        <AvisoConferir className="mb-6" />
        {comecando ? (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-9 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
            <PrimeirosPassos
              temConta={contas.length > 0}
              onConta={() => setAberto({ tela: 'conta' })}
              onPagar={() => setAberto({ tela: 'pagar', data: h })}
              onParcelado={() => setAberto({ tela: 'parcelado' })}
            />
            {calendario}
          </div>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-9 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
            <section aria-label={`Calendário de ${nome}`}>{calendario}</section>
            <div className="space-y-8">
              <section className="rounded bg-manga p-5">
                <h2 className="text-[17px] font-semibold">Falta pagar até {diaMes(fim)}</h2>
                <div className="text-[44px] font-extrabold leading-tight tracking-[-0.03em]">{moeda(somar(aPagar))}</div>
                {aPagar.length === 0 && <p>Tudo pago por aqui.</p>}
                {aPagar.slice(0, 5).map((l) => (
                  <div key={l.id} className="mt-2 flex items-center gap-3">
                    <div className="min-w-0 flex-1 leading-snug">
                      <div className="truncate font-bold">{l.descricao}</div>
                      <div>{l.data_vencimento < h ? <strong>venceu {diaMes(l.data_vencimento)}</strong> : l.data_vencimento === h ? 'vence hoje' : `dia ${diaMes(l.data_vencimento)}`}</div>
                    </div>
                    <span className="font-bold tabular-nums">{moeda(l.valor)}</span>
                    {l.fatura || l.nos_gasto_id ? (
                      <Link className="btn-escuro px-3.5" aria-label={`Ver ${l.descricao}`} to={l.fatura ? linkFatura(l) : linkGasto(l)}>Ver</Link>
                    ) : <button className="btn-escuro px-3.5" aria-label={`Marcar ${l.descricao} como pago`} onClick={() => acao(() => marcarPago(l.id, h))}>Pagar</button>}
                  </div>
                ))}
                {aPagar.length > 5 && <Link className="mt-3 inline-flex min-h-11 items-center font-bold underline" to="/financeiro/a-pagar">Ver mais {aPagar.length - 5}</Link>}
              </section>
              {depois.length > 0 && (
                <section>
                  <h2 className="titulo mb-2">Logo depois</h2>
                  {depois.map((l) => (
                    <div key={l.id} className="flex justify-between gap-3 py-1">
                      <span className="min-w-0 truncate">{diaMes(l.data_vencimento)} <strong className="ml-2">{l.descricao}</strong></span>
                      <span className="font-bold tabular-nums">{moeda(l.valor)}</span>
                    </div>
                  ))}
                </section>
              )}
              <section>
                <h2 className="titulo mb-2">Saldo em contas: {moeda(contasDeSaldo.reduce((a, c) => a + saldoDe(c), 0))}</h2>
                {contasDeSaldo.map((c) => (
                  <div key={c.id} className="flex justify-between gap-3 py-1">
                    <span className="min-w-0 truncate">{c.nome}</span>
                    <span className={`font-bold tabular-nums ${saldoDe(c) < 0 ? 'text-alerta' : ''}`}>{moeda(saldoDe(c))}</span>
                  </div>
                ))}
                {contas.length === 0 && (
                  <>
                    <p className="mb-3">Cadastre onde seu dinheiro está para acompanhar o saldo.</p>
                    <button className="btn-ghost" onClick={() => setAberto({ tela: 'conta' })}>Adicionar conta</button>
                  </>
                )}
              </section>
              {cofrinhos.length > 0 && (
                <section>
                  <h2 className="titulo mb-2">Guardado: {moeda(cofrinhos.reduce((a, c) => a + c.liquido, 0))}</h2>
                  {guardado > 0 && (
                    <p className="mb-3">
                      Em {nome.toLowerCase()} você guardou <strong>{moeda(guardado)}</strong>
                      {entradas > 0 && guardado <= entradas && `, ${Math.round((guardado / entradas) * 100)}% do que entrou`}.
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <button className="btn-ghost" onClick={() => setAberto({ tela: 'guardar' })}>Guardar dinheiro</button>
                    <Link className="inline-flex min-h-11 items-center font-bold text-cobalto underline" to="/financeiro/cofrinho">Ver cofrinho</Link>
                  </div>
                </section>
              )}
            </div>
            <section>
              <h2 className="titulo mb-3">Para onde vai o dinheiro</h2>
              <MosaicoCategorias itens={dados.dados.doMes} categorias={categorias} />
            </section>
            <section>
              <h2 className="titulo mb-3">Parcelamentos</h2>
              {ativos.length === 0 && <p>Nenhum parcelamento ativo.</p>}
              {ativos.slice(0, 3).map((l) => (
                <div key={l.p.id} className="mb-6">
                  <div className="flex justify-between gap-3 font-bold">
                    <span className="min-w-0 truncate">{l.p.descricao}</span>
                    <span className="whitespace-nowrap">{moeda(l.proxima!.valor)} por mês</span>
                  </div>
                  <div className="my-2"><BarraParcelas pagas={l.pagas} total={l.total} /></div>
                  <div className="flex justify-between gap-3"><span>{l.pagas} de {l.total} pagas</span><span>Faltam {moeda(l.falta)}</span></div>
                </div>
              ))}
              {ativos.length > 3 && <Link className="font-bold text-cobalto underline" to="/financeiro/parcelamentos">Ver todos ({ativos.length})</Link>}
            </section>
          </div>
        )}
      </Corpo>

      {aberto?.tela === 'dia' && (
        <Modal titulo={`${Number(aberto.data.slice(8))} de ${nome.toLowerCase()}`} onClose={() => setAberto(null)}>
          <ListaLancamentos itens={itensDoDia} contas={contas} categorias={categorias} onMudou={recarregar} vazio="Nenhum lançamento neste dia." />
          <button className="btn-primary mt-4" onClick={() => setAberto({ tela: 'pagar', data: aberto.data })}>Novo lançamento neste dia</button>
        </Modal>
      )}
      {(aberto?.tela === 'pagar' || aberto?.tela === 'parcelado') && (
        <Modal titulo={aberto.tela === 'pagar' ? 'Novo lançamento' : 'Nova compra parcelada'} onClose={() => setAberto(null)}>
          <LancamentoForm
            repetirInicial={aberto.tela === 'parcelado' ? 'parcelado' : 'nao'}
            dataInicial={aberto.tela === 'pagar' ? aberto.data : undefined}
            contas={contas}
            categorias={categorias}
            onSalvo={salvo}
          />
        </Modal>
      )}
      {aberto?.tela === 'guardar' && cofre.dados && (
        <Modal titulo="Guardar dinheiro" onClose={() => setAberto(null)}>
          <MovCofrinhoForm tipo="guardar" cofrinhos={cofrinhos} taxas={cofre.dados.taxas} contas={contas} onPronto={salvo} />
        </Modal>
      )}
      {aberto?.tela === 'conta' && (
        <Modal titulo="Nova conta" onClose={() => setAberto(null)}>
          <Erro msg={erroAcao} />
          <ContaForm inicial={CONTA_NOVA} onSalvar={(c) => acao(async () => (await salvarConta(c), setAberto(null)))} />
        </Modal>
      )}
    </>
  )
}
