import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { useAuth } from '../../../auth/AuthProvider'
import { Erro } from '../../../components/Erro'
import { Icone } from '../../../components/Icone'
import { LigarContas } from '../../../components/LigarContas'
import { Modal } from '../../../components/Modal'
import { Carregando, Corpo, Numero, Topo } from '../../../components/Pagina'
import { useGrupo } from '../../../lib/grupo'
import { adicionar, comEstado, lerItens, salvarItem, salvarLista, terminarCompra, useCompras, type Estado, type Item } from '../api'
import { ItemForm, ListaForm, TerminarCompra } from '../components/Formularios'

type Aberto = { tela: 'nova' | 'editar' | 'ligar' | 'terminar' } | { tela: 'item'; item: Item } | null

export function Compras() {
  const [sp, setSp] = useSearchParams()
  const { session } = useAuth()
  const g = useGrupo()
  const { dados, erro, mudar } = useCompras(sp.get('lista'))
  const [texto, setTexto] = useState('')
  const [aberto, setAberto] = useState<Aberto>(null)
  const fechar = () => setAberto(null)

  if (!dados || !g.dados) return erro || g.erro ? <Corpo><Erro msg={erro ?? g.erro} /></Corpo> : <Carregando />
  const { grupo } = g.dados
  const { listas } = dados
  const lista = listas.find((l) => l.id === sp.get('lista')) ?? listas[0]
  const daLista = dados.abertos.filter((i) => i.lista_id === lista?.id)
  const comprar = daLista.filter((i) => i.estado === 'comprar')
  const carrinho = daLista.filter((i) => i.estado === 'carrinho')
  const guardados = dados.guardados.filter((i) => i.lista_id === lista?.id)
  const minha = lista?.user_id === session?.user.id
  const dosDois = grupo != null && lista?.grupo_id === grupo.id

  const passar = (item: Item, estado: Estado) => void mudar(() => salvarItem(item.id, { estado }), comEstado([item.id], estado))
  const criar = (nome: string) => void mudar(() => salvarLista({ nome, grupo_id: grupo?.id ?? null }))

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const itens = lerItens(texto)
    if (itens.length === 0) return
    const digitado = texto
    setTexto('')
    // se não salvou, devolve o que foi digitado, a não ser que já haja outra coisa no campo
    if (!(await mudar(() => adicionar(lista.id, itens)))) setTexto((t) => t || digitado)
  }

  const modais = (
    <>
      {aberto?.tela === 'nova' && (
        <Modal titulo="Nova lista" onClose={fechar}>
          <ListaForm grupo={grupo} onPronto={(id) => (fechar(), setSp(id ? { lista: id } : {}), void mudar(async () => {}))} />
        </Modal>
      )}
      {aberto?.tela === 'editar' && lista && (
        <Modal titulo="Editar lista" onClose={fechar}>
          <ListaForm lista={lista} grupo={grupo} onPronto={(id) => (fechar(), !id && setSp({}), void mudar(async () => {}))} />
        </Modal>
      )}
      {aberto?.tela === 'ligar' && !grupo && <Modal titulo="Compartilhar" onClose={fechar}><LigarContas /></Modal>}
      {aberto?.tela === 'item' && (
        <Modal titulo="Editar item" onClose={fechar}>
          <ItemForm item={aberto.item} onPronto={() => (fechar(), void mudar(async () => {}))} />
        </Modal>
      )}
      {aberto?.tela === 'terminar' && lista && (
        <Modal titulo="Terminar compra" onClose={fechar}>
          <TerminarCompra
            lista={lista}
            quantos={carrinho.length}
            onTerminar={() => {
              const ids = carrinho.map((i) => i.id)
              fechar()
              void mudar(() => terminarCompra(ids), comEstado(ids, 'guardado'))
            }}
          />
        </Modal>
      )}
    </>
  )

  if (!lista)
    return (
      <>
        <Topo titulo="Compras" />
        <Corpo>
          <Erro msg={erro} />
          <h2 className="text-4xl font-extrabold leading-none tracking-tight">Qual é a primeira lista?</h2>
          <p className="mt-3 max-w-[46ch] text-lg">Escreva o que falta em casa e marque no mercado, pelo celular.{grupo && ` ${grupo.outro.nome} vê e marca junto.`}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            {['Mercado', 'Farmácia', 'Casa'].map((n) => <button key={n} className="btn-primary" onClick={() => criar(n)}>{n}</button>)}
            <button className="btn-ghost" onClick={() => setAberto({ tela: 'nova' })}>Outro nome</button>
            {!grupo && <button className="btn-ghost" onClick={() => setAberto({ tela: 'ligar' })}>Compartilhar com outra pessoa</button>}
          </div>
        </Corpo>
        {modais}
      </>
    )

  return (
    <>
      <Topo
        titulo={lista.nome}
        acoes={
          <>
            {listas.length > 1 && listas.map((l) => (
              <button key={l.id} aria-pressed={l.id === lista.id} className={l.id === lista.id ? 'btn bg-white text-cobalto' : 'btn-topo'} onClick={() => setSp({ lista: l.id })}>
                {l.nome} <span className="tabular-nums">{dados.abertos.filter((i) => i.lista_id === l.id && i.estado === 'comprar').length}</span>
              </button>
            ))}
            <button className="btn-topo" onClick={() => setAberto({ tela: 'nova' })}><Icone nome="mais" /> Nova lista</button>
          </>
        }
      >
        <Numero rotulo="No carrinho" valor={String(carrinho.length)} />
        <Numero rotulo="Falta comprar" valor={String(comprar.length)} destaque />
      </Topo>
      <Corpo>
        <Erro msg={erro} />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-9 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <section aria-label="Falta comprar">
            <form className="flex gap-2" onSubmit={enviar}>
              <input className="input" aria-label="O que falta comprar" placeholder="Ex.: 2 kg arroz, leite, sabão" value={texto} onChange={(e) => setTexto(e.target.value)} enterKeyHint="done" autoComplete="off" />
              <button className="btn-primary">Adicionar</button>
            </form>
            <ul className="mt-4 space-y-1">
              {comprar.map((i) => <Linha key={i.id} item={i} onMarcar={() => passar(i, 'carrinho')} onEditar={() => setAberto({ tela: 'item', item: i })} />)}
            </ul>
            {comprar.length === 0 && <div className="vazio">{carrinho.length > 0 ? 'Tudo no carrinho.' : 'Nada para comprar. Escreva acima o que está faltando.'}</div>}
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-suave">
              <span>{dosDois ? `Lista sua e de ${grupo.outro.nome}.` : 'Só você vê esta lista.'}</span>
              {minha && <button className="btn px-0 text-cobalto underline" onClick={() => setAberto({ tela: 'editar' })}>Editar lista</button>}
              {!grupo && <button className="btn px-0 text-cobalto underline" onClick={() => setAberto({ tela: 'ligar' })}>Compartilhar</button>}
            </div>
          </section>
          <div className="space-y-8">
            {carrinho.length > 0 && (
              <section className="rounded bg-manga p-5">
                <h2 className="titulo mb-3">No carrinho</h2>
                <ul>
                  {carrinho.map((i) => <Linha key={i.id} item={i} onMarcar={() => passar(i, 'comprar')} onEditar={() => setAberto({ tela: 'item', item: i })} />)}
                </ul>
                <button className="btn-escuro mt-4 w-full" onClick={() => setAberto({ tela: 'terminar' })}>Terminar compra</button>
              </section>
            )}
            {guardados.length > 0 && (
              <section>
                <h2 className="titulo mb-3">Comprar de novo</h2>
                <div className="flex flex-wrap gap-2">
                  {guardados.slice(0, 30).map((i) => (
                    <button key={i.id} className="btn-ghost max-w-full px-3" aria-label={`Pôr ${i.nome} na lista`} onClick={() => passar(i, 'comprar')}><Icone nome="mais" tamanho={16} /><span className="truncate">{i.nome}</span></button>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </Corpo>
      {modais}
    </>
  )
}

/** A linha inteira marca o item, para acertar com o polegar; a quantidade abre a edição. */
function Linha({ item, onMarcar, onEditar }: { item: Item; onMarcar: () => void; onEditar: () => void }) {
  const no = item.estado === 'carrinho'
  return (
    <li className={`flex items-stretch rounded ${no ? '' : 'bg-nevoa'}`}>
      <button role="checkbox" aria-checked={no} aria-label={item.nome} className={`flex min-h-13 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded text-left ${no ? '' : 'pl-3 hover:bg-claro'}`} onClick={onMarcar}>
        <span className={`flex size-7 shrink-0 items-center justify-center rounded border-2 border-tinta ${no ? 'bg-tinta text-white' : 'bg-white'}`}>{no && <Icone nome="check" />}</span>
        <span className={`min-w-0 break-words py-2 text-[17px] font-semibold ${no ? 'line-through' : ''}`}>{item.nome}</span>
      </button>
      <button className="btn shrink-0 px-3 font-semibold underline decoration-1 underline-offset-4" aria-label={`Editar ${item.nome}${item.quantidade ? `, ${item.quantidade}` : ''}`} onClick={onEditar}>{item.quantidade ?? 'Editar'}</button>
    </li>
  )
}
