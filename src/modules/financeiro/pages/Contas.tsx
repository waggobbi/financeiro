import { useState } from 'react'
import { Link } from 'react-router'
import { Erro } from '../../../components/Erro'
import { Modal } from '../../../components/Modal'
import { Carregando, Corpo, Numero, Topo } from '../../../components/Pagina'
import { moeda } from '../../../lib/format'
import { excluirCategoria, excluirConta, listarSaldos, salvarCategoria, salvarConta, useCadastros, useCarregar } from '../api'
import { ContaForm } from '../components/ContaForm'
import { ehCartao } from '../faturas'
import { CONTA_NOVA, TIPOS_CONTA, type Categoria, type Conta, type Tipo } from '../types'

export function Contas() {
  const cad = useCadastros()
  const saldos = useCarregar(listarSaldos, [])
  const [conta, setConta] = useState<Partial<Conta> | null>(null)
  const [cat, setCat] = useState<Partial<Categoria> | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  if (cad.erro || saldos.erro) return <Corpo><Erro msg={cad.erro ?? saldos.erro} /></Corpo>
  if (!cad.dados || !saldos.dados) return <Carregando />
  const { categorias } = cad.dados
  const contas = cad.dados.contas.filter((c) => !ehCartao(c))
  const recarregar = () => (cad.recarregar(), saldos.recarregar())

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
      <Topo titulo="Contas" acoes={<button className="btn-topo" onClick={() => setConta(CONTA_NOVA)}>Adicionar conta</button>}>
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
