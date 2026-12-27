import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Erro } from '../../../components/Erro'
import { Modal } from '../../../components/Modal'
import { Carregando, Corpo, Numero, Topo } from '../../../components/Pagina'
import { dataBR, moeda } from '../../../lib/format'
import { excluirCategoria, excluirConta, listarSaldos, listarTransferencias, salvarCategoria, salvarConta, useCadastros, useCarregar } from '../api'
import { ContaForm } from '../components/ContaForm'
import { TransferenciaForm } from '../components/TransferenciaForm'
import { ehCartao } from '../faturas'
import { CONTA_NOVA, TIPOS_CONTA, type Categoria, type Conta, type Tipo, type Transferencia } from '../types'

export function Contas() {
  const cad = useCadastros()
  const navigate = useNavigate()
  const saldos = useCarregar(listarSaldos, [])
  const transf = useCarregar(listarTransferencias, [])
  const [transferindo, setTransferindo] = useState<Transferencia | 'nova' | null>(null)
  const [todas, setTodas] = useState(false)
  const [conta, setConta] = useState<Partial<Conta> | null>(null)
  const [cat, setCat] = useState<Partial<Categoria> | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  if (cad.erro || saldos.erro || transf.erro) return <Corpo><Erro msg={cad.erro ?? saldos.erro ?? transf.erro} /></Corpo>
  if (!cad.dados || !saldos.dados || !transf.dados) return <Carregando />
  const { categorias } = cad.dados
  const contas = cad.dados.contas.filter((c) => !ehCartao(c))
  const recarregar = () => (cad.recarregar(), saldos.recarregar(), transf.recarregar())
  const nomeConta = (id: string | null) => contas.find((c) => c.id === id)?.nome ?? 'conta excluída'
  const podeTransferir = contas.filter((c) => c.ativo).length > 1

  async function acao(f: () => Promise<void>) {
    try {
      setErro(null)
      await f()
      recarregar()
    } catch (e) {
      setErro((e as Error).message)
    }
  }

  const saldoDe = (c: Conta) => saldos.dados![c.id] ?? 0
  const total = contas.filter((c) => c.ativo).reduce((a, c) => a + saldoDe(c), 0)

  return (
    <>
      <Topo titulo="Contas" acoes={
          <>
            <button className="btn-topo" onClick={() => setConta(CONTA_NOVA)}>Adicionar conta</button>
            {podeTransferir && <button className="btn-topo" onClick={() => setTransferindo('nova')}>Transferir</button>}
          </>
        }>
        <Numero rotulo="Saldo, sem cartões de crédito" valor={moeda(total)} destaque />
      </Topo>
      <Corpo>
        <Erro msg={erro} />
        {contas.length === 0 ? (
          <div className="vazio">Nenhuma conta cadastrada. Adicione a primeira para acompanhar seu saldo.</div>
        ) : (
          <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {contas.map((c) => (
              <button key={c.id} onClick={() => setConta(c)} className={`cursor-pointer rounded p-5 text-left transition hover:brightness-95 ${c.ativo ? 'bg-claro' : 'bg-nevoa text-suave'}`}>
                <div className="flex items-center gap-2 text-[17px] font-bold"><span className="size-3.5 rounded-[3px]" style={{ background: c.cor }} />{c.nome}</div>
                <div>{TIPOS_CONTA[c.tipo]}{!c.ativo && ', inativa'}</div>
                <div className={`mt-4 text-[28px] font-extrabold leading-none tracking-tight ${saldoDe(c) < 0 ? 'text-alerta' : ''}`}>{moeda(saldoDe(c))}</div>
              </button>
            ))}
          </div>
        )}

        <p className="mt-4">Os cartões de crédito ficam em <Link className="font-bold text-cobalto underline" to="/financeiro/cartoes">Cartões</Link>.</p>

        {transf.dados.length > 0 && (
          <section className="mt-12">
            <h2 className="titulo mb-3">Transferências</h2>
            <div className="divide-y divide-claro border-y border-claro">
              {(todas ? transf.dados : transf.dados.slice(0, 5)).map((t) => (
                <button key={t.id} className="flex min-h-15 w-full cursor-pointer items-center justify-between gap-3 py-2 text-left hover:bg-nevoa" onClick={() => (t.nos_gasto_id ? navigate(`/nos?mes=${t.data.slice(0, 7)}&gasto=${t.nos_gasto_id}`) : t.nos_acerto_id ? navigate(`/nos?mes=${t.data.slice(0, 7)}`) : setTransferindo(t))}>
                  <span className="min-w-0">
                    <span className="block text-[17px] font-semibold break-words">{t.nos_gasto_id ? `Adiantado no Nós, de ${nomeConta(t.origem_id)}` : t.nos_acerto_id ? (t.origem_id ? `Acerto do Nós, pago de ${nomeConta(t.origem_id)}` : `Acerto do Nós, recebido em ${nomeConta(t.destino_id)}`) : `De ${nomeConta(t.origem_id)} para ${nomeConta(t.destino_id)}`}</span>
                    <span className="text-sm text-suave">{dataBR(t.data)}{t.observacao && `, ${t.observacao}`}</span>
                  </span>
                  <span className="whitespace-nowrap text-[17px] font-bold tabular-nums">{moeda(t.valor)}</span>
                </button>
              ))}
            </div>
            {transf.dados.length > 5 && <button className="btn-ghost mt-3" onClick={() => setTodas(!todas)}>{todas ? 'Mostrar só as últimas' : `Ver todas (${transf.dados.length})`}</button>}
          </section>
        )}

        <div className="mb-4 mt-12 flex flex-wrap items-center justify-between gap-3">
          <h2 className="titulo">Categorias</h2>
          <button className="btn-ghost" onClick={() => setCat({ tipo: 'saida', cor: '#64748b' })}>Adicionar categoria</button>
        </div>
        <div className="grid gap-8 md:grid-cols-2">
          {(['saida', 'entrada'] as Tipo[]).map((t) => (
            <section key={t}>
              <h3 className="mb-2 text-[17px] font-bold">{t === 'saida' ? 'Saídas' : 'Entradas'}</h3>
              <div className="flex flex-wrap gap-1">
                {categorias.filter((c) => c.tipo === t).map((c) => (
                  <button key={c.id} onClick={() => setCat(c)} className="btn bg-nevoa px-3 hover:bg-claro">
                    <span className="size-3 rounded-[3px]" style={{ background: c.cor }} />{c.nome}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </Corpo>

      {transferindo && (
        <Modal titulo={transferindo === 'nova' ? 'Transferir entre contas' : 'Editar transferência'} onClose={() => setTransferindo(null)}>
          <TransferenciaForm
            contas={contas}
            inicial={transferindo === 'nova' ? undefined : transferindo}
            onPronto={() => (setTransferindo(null), recarregar())}
          />
        </Modal>
      )}
      {conta && (
        <Modal titulo={conta.id ? 'Editar conta' : 'Nova conta'} onClose={() => setConta(null)}>
          <ContaForm
            inicial={conta}
            onSalvar={(c) => acao(async () => (await salvarConta(c), setConta(null)))}
            onExcluir={conta.id ? () => confirm('Excluir esta conta? Os lançamentos ficam, mas sem conta.') && acao(async () => (await excluirConta(conta.id!), setConta(null))) : undefined}
          />
        </Modal>
      )}
      {cat && (
        <Modal titulo={cat.id ? 'Editar categoria' : 'Nova categoria'} onClose={() => setCat(null)}>
          <CategoriaForm
            inicial={cat}
            onSalvar={(c) => acao(async () => (await salvarCategoria(c), setCat(null)))}
            onExcluir={cat.id ? () => confirm('Excluir esta categoria? Os lançamentos ficam sem categoria.') && acao(async () => (await excluirCategoria(cat.id!), setCat(null))) : undefined}
          />
        </Modal>
      )}
    </>
  )
}

function CategoriaForm({ inicial, onSalvar, onExcluir }: { inicial: Partial<Categoria>; onSalvar: (c: Partial<Categoria>) => void; onExcluir?: () => void }) {
  const [c, setC] = useState(inicial)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (c.nome?.trim()) onSalvar({ id: c.id, nome: c.nome.trim(), tipo: c.tipo, cor: c.cor })
      }}
      className="space-y-3"
    >
      <label className="block">
        <span className="label">Nome</span>
        <input className="input" value={c.nome ?? ''} onChange={(e) => setC({ ...c, nome: e.target.value })} autoFocus />
      </label>
      <div className="flex items-center gap-4">
        <select aria-label="Tipo" className="input w-auto" value={c.tipo} onChange={(e) => setC({ ...c, tipo: e.target.value as Tipo })}>
          <option value="saida">Saída</option>
          <option value="entrada">Entrada</option>
        </select>
        <label className="flex items-center gap-2">
          Cor <input type="color" value={c.cor} onChange={(e) => setC({ ...c, cor: e.target.value })} />
        </label>
      </div>
      <div className="flex justify-between pt-2">
        {onExcluir ? <button type="button" className="btn-danger" onClick={onExcluir}>Excluir</button> : <span />}
        <button className="btn-primary">Salvar</button>
      </div>
    </form>
  )
}
