import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import { Modal } from '../../../components/Modal'
import { moeda, parseValor } from '../../../lib/format'
import { excluirCategoria, excluirConta, listarSaldos, salvarCategoria, salvarConta, useCadastros, useCarregar } from '../api'
import { TIPOS_CONTA, type Categoria, type Conta, type Tipo } from '../types'

export function Contas() {
  const cad = useCadastros()
  const saldos = useCarregar(listarSaldos, [])
  const [conta, setConta] = useState<Partial<Conta> | null>(null)
  const [cat, setCat] = useState<Partial<Categoria> | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  if (cad.erro || saldos.erro) return <Erro msg={cad.erro ?? saldos.erro} />
  if (!cad.dados || !saldos.dados) return <div className="text-slate-500">Carregando…</div>
  const { contas, categorias } = cad.dados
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

  return (
    <div className="space-y-8">
      <Erro msg={erro} />
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h1 className="text-xl font-semibold">Contas e cartões</h1>
          <button className="btn-primary" onClick={() => setConta({ tipo: 'corrente', cor: '#2563eb', ativo: true, saldo_inicial: 0 })}>+ Conta</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {contas.map((c) => (
            <button key={c.id} onClick={() => setConta(c)} className={`card text-left transition hover:border-indigo-300 ${c.ativo ? '' : 'opacity-50'}`}>
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 rounded-full" style={{ background: c.cor }} />
                <span className="font-medium">{c.nome}</span>
              </div>
              <div className="text-xs text-slate-500">{TIPOS_CONTA[c.tipo]}{!c.ativo && ' · inativa'}</div>
              <div className={`mt-2 text-xl font-semibold ${(saldos.dados![c.id] ?? 0) < 0 ? 'text-red-600' : ''}`}>{moeda(saldos.dados![c.id] ?? 0)}</div>
            </button>
          ))}
          {contas.length === 0 && <div className="card text-sm text-slate-500">Nenhuma conta cadastrada.</div>}
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Categorias</h2>
          <button className="btn-ghost border border-slate-200" onClick={() => setCat({ tipo: 'saida', cor: '#64748b' })}>+ Categoria</button>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {(['saida', 'entrada'] as Tipo[]).map((t) => (
            <div key={t} className="card">
              <h3 className="mb-2 text-sm font-semibold">{t === 'saida' ? 'Saídas' : 'Entradas'}</h3>
              <div className="flex flex-wrap gap-2">
                {categorias.filter((c) => c.tipo === t).map((c) => (
                  <button key={c.id} onClick={() => setCat(c)} className="rounded-full border px-3 py-1 text-sm hover:bg-slate-50" style={{ borderColor: c.cor, color: c.cor }}>
                    {c.nome}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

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
    </div>
  )
}

function ContaForm({ inicial, onSalvar, onExcluir }: { inicial: Partial<Conta>; onSalvar: (c: Partial<Conta>) => void; onExcluir?: () => void }) {
  const [c, setC] = useState(inicial)
  const [saldo, setSaldo] = useState(String(inicial.saldo_inicial ?? 0).replace('.', ','))
  const [erro, setErro] = useState<string | null>(null)
  function enviar(e: FormEvent) {
    e.preventDefault()
    const s = parseValor(saldo || '0')
    if (!c.nome?.trim()) return setErro('Informe o nome.')
    if (Number.isNaN(s)) return setErro('Saldo inválido.')
    onSalvar({ id: c.id, nome: c.nome.trim(), tipo: c.tipo, cor: c.cor, ativo: c.ativo, saldo_inicial: s })
  }
  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      <div>
        <label className="label">Nome</label>
        <input className="input" value={c.nome ?? ''} onChange={(e) => setC({ ...c, nome: e.target.value })} placeholder="Ex.: Nubank" autoFocus />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Tipo</label>
          <select className="input" value={c.tipo} onChange={(e) => setC({ ...c, tipo: e.target.value as Conta['tipo'] })}>
            {Object.entries(TIPOS_CONTA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Saldo inicial (R$)</label>
          <input className="input" inputMode="decimal" value={saldo} onChange={(e) => setSaldo(e.target.value)} />
        </div>
      </div>
      <div className="flex items-center gap-4">
        <label className="flex items-center gap-2 text-sm">
          Cor <input type="color" value={c.cor} onChange={(e) => setC({ ...c, cor: e.target.value })} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={c.ativo ?? true} onChange={(e) => setC({ ...c, ativo: e.target.checked })} /> Ativa
        </label>
      </div>
      <div className="flex justify-between pt-2">
        {onExcluir ? <button type="button" className="btn-danger" onClick={onExcluir}>Excluir</button> : <span />}
        <button className="btn-primary">Salvar</button>
      </div>
    </form>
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
      <div>
        <label className="label">Nome</label>
        <input className="input" value={c.nome ?? ''} onChange={(e) => setC({ ...c, nome: e.target.value })} autoFocus />
      </div>
      <div className="flex items-center gap-4">
        <select className="input w-auto" value={c.tipo} onChange={(e) => setC({ ...c, tipo: e.target.value as Tipo })}>
          <option value="saida">Saída</option>
          <option value="entrada">Entrada</option>
        </select>
        <label className="flex items-center gap-2 text-sm">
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
