import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import type { Grupo } from '../../../lib/grupo'
import { useCadastros } from '../../financeiro/api'
import { LancamentoForm } from '../../financeiro/components/LancamentoForm'
import { apagarItem, apagarLista, salvarItem, salvarLista, type Item, type Lista } from '../api'

function useEnvio() {
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  async function enviar(f: () => Promise<void>) {
    setErro(null)
    setSalvando(true)
    try {
      await f()
    } catch (e) {
      setErro((e as Error).message)
      setSalvando(false)
    }
  }
  return { erro, salvando, enviar }
}

/** Cria ou edita uma lista. Só quem criou chega aqui para editar. */
export function ListaForm({ lista, grupo, onPronto }: { lista?: Lista; grupo: Grupo | null; onPronto: (id: string | null) => void }) {
  const [nome, setNome] = useState(lista?.nome ?? '')
  const [dosDois, setDosDois] = useState(grupo != null && (!lista || lista.grupo_id === grupo.id))
  const { erro, salvando, enviar } = useEnvio()

  function salvar(e: FormEvent) {
    e.preventDefault()
    if (!nome.trim()) return
    void enviar(async () => onPronto(await salvarLista({ id: lista?.id, nome: nome.trim(), grupo_id: dosDois && grupo ? grupo.id : null })))
  }
  return (
    <form className="space-y-4" onSubmit={salvar}>
      <Erro msg={erro} />
      <label className="block">
        <span className="label">Nome da lista</span>
        <input className="input" value={nome} maxLength={40} placeholder="Ex.: Mercado" onChange={(e) => setNome(e.target.value)} required autoFocus />
      </label>
      {grupo && (
        <div role="group" aria-label="Quem usa a lista">
          <div className="label">Quem usa</div>
          <div className="grid grid-cols-2 gap-2">
            {([[true, `Eu e ${grupo.outro.nome}`], [false, 'Só eu']] as [boolean, string][]).map(([v, l]) => (
              <button key={l} type="button" aria-pressed={dosDois === v} onClick={() => setDosDois(v)} className={`btn min-w-0 px-2 ${dosDois === v ? 'bg-tinta text-white' : 'bg-nevoa hover:bg-claro'}`}>
                <span className="truncate">{l}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="flex justify-between gap-2 pt-2">
        {lista ? (
          <button
            type="button"
            className="btn-danger"
            disabled={salvando}
            onClick={() => confirm(`Apagar a lista "${lista.nome}" e todos os itens dela?`) && void enviar(async () => (await apagarLista(lista.id), onPronto(null)))}
          >
            Apagar lista
          </button>
        ) : <span />}
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : lista ? 'Salvar' : 'Criar lista'}</button>
      </div>
    </form>
  )
}

export function ItemForm({ item, onPronto }: { item: Item; onPronto: () => void }) {
  const [nome, setNome] = useState(item.nome)
  const [quantidade, setQuantidade] = useState(item.quantidade ?? '')
  const { erro, salvando, enviar } = useEnvio()

  function salvar(e: FormEvent) {
    e.preventDefault()
    if (!nome.trim()) return
    void enviar(async () => (await salvarItem(item.id, { nome: nome.trim(), quantidade: quantidade.trim() || null }), onPronto()))
  }
  return (
    <form className="space-y-4" onSubmit={salvar}>
      <Erro msg={erro} />
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3">
        <label className="block">
          <span className="label">Item</span>
          <input className="input" value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} required />
        </label>
        <label className="block">
          <span className="label">Quantidade</span>
          <input className="input" value={quantidade} maxLength={20} placeholder="Ex.: 2 kg" onChange={(e) => setQuantidade(e.target.value)} autoFocus />
        </label>
      </div>
      <div className="flex justify-between gap-2 pt-2">
        <button type="button" className="btn-danger" disabled={salvando} onClick={() => void enviar(async () => (await apagarItem(item.id), onPronto()))}>Apagar item</button>
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </form>
  )
}

/** Fim da compra: tira o carrinho da lista e, se a pessoa quiser, lança o total no financeiro dela. */
export function TerminarCompra({ lista, quantos, onTerminar }: { lista: Lista; quantos: number; onTerminar: () => void }) {
  const [lancar, setLancar] = useState(false)
  const cad = useCadastros()
  if (lancar && cad.dados) {
    const { contas, categorias } = cad.dados
    const saida = (nome: string) => categorias.find((c) => c.tipo === 'saida' && c.nome.toLowerCase() === nome.toLowerCase())
    const categoria = saida(lista.nome) ?? saida('Compras')
    return <LancamentoForm sugestao={{ descricao: lista.nome, categoria_id: categoria?.id, pago: true, compartilhado: lista.grupo_id != null }} contas={contas} categorias={categorias} onSalvo={onTerminar} />
  }
  return (
    <div className="space-y-4">
      <Erro msg={cad.erro} />
      <p>{quantos === 1 ? '1 item sai da lista e fica' : `${quantos} itens saem da lista e ficam`} em “Comprar de novo” para a próxima vez.</p>
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={!cad.dados} onClick={() => setLancar(true)}>Terminar e lançar o gasto</button>
        <button className="btn-ghost" onClick={onTerminar}>Só terminar</button>
      </div>
      <p className="text-sm text-suave">O gasto entra no seu financeiro.</p>
    </div>
  )
}
