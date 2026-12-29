import { useRef, useState } from 'react'
import { Erro } from '../../../components/Erro'
import { Icone } from '../../../components/Icone'
import { Modal } from '../../../components/Modal'
import type { Grupo } from '../../../lib/grupo'
import { dataBR, deslocaMes, hoje, metade, moeda, nomeMes } from '../../../lib/format'
import { salvarConta, useCarregar } from '../api'
import { cartaoConfigurado, ehCartao, faturaAberta, valorCheio } from '../faturas'
import { guardarImportacao, jaLancadas, lancadasPerto, lancarFatura, podeMarcar, problemaDe, type Importacao, type ItemFatura, type Marca } from '../importar'
import { ehGrupo, juntarRepetidas } from '../repetidas'
import type { Categoria, Conta, FechamentoAlterado } from '../types'
import { CartaoForm } from './CartaoForm'
import { ItemFaturaForm } from './ItemFaturaForm'

const NOVO: ItemFatura = { id: 0, tipo: 'saida', descricao: '', valor: 0, data: null, forma: 'avista', parcela: null, parcelas: null, categoria_id: null }
const soma = (is: ItemFatura[]) => Math.round(is.reduce((a, i) => a + (i.tipo === 'saida' ? i.valor : -i.valor), 0) * 100) / 100

/** A fatura que a IA leu: a pessoa corrige o que precisar e lança tudo com um toque. */
export function RevisarFatura({ imp, contas, categorias, alterados, grupo, onContas, onLancada, onDescartar }: {
  imp: Importacao
  contas: Conta[]
  categorias: Categoria[]
  alterados: FechamentoAlterado[]
  grupo: Grupo | null
  /** cadastrou um cartão: recarregar a lista deles */
  onContas: () => void
  onLancada: (quantas: number, conta: Conta, mes: string) => void
  onDescartar: () => void
}) {
  const [itens, setItens] = useState(imp.itens)
  const [contaId, setContaId] = useState(imp.conta_id ?? '')
  const [mesEscolhido, setMes] = useState(imp.fatura?.slice(0, 7) ?? null)
  const [editando, setEditando] = useState<ItemFatura | null>(null)
  const [cartaoForm, setCartaoForm] = useState<Partial<Conta> | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  // grupos de compras repetidas que estão abertos
  const [abertos, setAbertos] = useState<string[]>([])
  const [lancando, setLancando] = useState(false)
  // uma gravação por vez, na ordem em que as correções foram feitas
  const fila = useRef<Promise<void>>(Promise.resolve())

  const cartoes = contas.filter((c) => ehCartao(c) && (c.ativo || c.id === contaId))
  const conta = cartoes.find((c) => c.id === contaId)
  const cartao = conta && cartaoConfigurado(conta) ? conta : null
  const aberta = cartao ? faturaAberta(cartao, hoje(), alterados) : hoje().slice(0, 7)
  const mes = mesEscolhido ?? aberta
  const meses = [...new Set([mes, ...Array.from({ length: 6 }, (_, i) => deslocaMes(aberta, i - 3))])].sort()
  const perto = useCarregar(async () => (contaId ? lancadasPerto(contaId, mes) : []), [contaId, mes])
  const repetidas = jaLancadas(itens, perto.dados ?? [], mes)
  const marcas = podeMarcar(conta, grupo)
  const opcoesMarca: [string, string][] = marcas === 'terceiro'
    ? [['', 'Só minha'], ['metade', 'Dividida']]
    : [['', 'Não compartilhar'], ['metade', 'Meio a meio'], ['outro', `Só de ${grupo?.outro.nome}`]]

  const entra = (i: ItemFatura) => i.entra ?? !repetidas.has(i.id)
  const escolhidas = itens.filter(entra)
  const lidas = soma(itens)
  const linhas = juntarRepetidas(itens, (i) => i.tipo === 'saida' && i.forma === 'avista', (i) => repetidas.has(i.id))
    .flatMap((x) => (ehGrupo(x) && abertos.includes(x.chave) ? [x, ...x.itens] : [x]))
  const falta = imp.lido.total != null ? Math.round((imp.lido.total - lidas) * 100) / 100 : null
  const jaEstao = itens.filter((i) => repetidas.has(i.id) && !entra(i)).length

  function guardar(m: Parameters<typeof guardarImportacao>[1]) {
    fila.current = fila.current.then(() => guardarImportacao(imp.id, m)).then(() => setErro(null), (e: Error) => setErro(`A última correção não foi guardada. ${e.message}`))
  }
  const mudar = (novos: ItemFatura[]) => (setItens(novos), guardar({ itens: novos }))
  const mudarVarios = (quais: ItemFatura[], m: Partial<ItemFatura>) => mudar(itens.map((i) => (quais.includes(i) ? { ...i, ...m } : i)))
  const mudarCartao = (id: string) => (setContaId(id), guardar({ conta_id: id || null }))

  async function lancar() {
    const ruim = escolhidas.find(problemaDe)
    if (ruim) return (setErro(`${ruim.descricao || 'Compra sem nome'}: ${problemaDe(ruim)}`), setEditando(ruim))
    setLancando(true)
    setErro(null)
    try {
      await fila.current
      onLancada(await lancarFatura(imp.id, cartao!, mes, escolhidas, marcas), cartao!, mes)
    } catch (e) {
      setErro((e as Error).message)
      setLancando(false)
    }
  }

  return (
    <div className="mx-auto max-w-4xl">
      <div className="grid gap-3 rounded bg-nevoa p-4 sm:grid-cols-2 sm:p-5">
        <div>
          <label className="block">
            <span className="label">Cartão</span>
            <select className="input" value={contaId} onChange={(e) => mudarCartao(e.target.value)}>
              <option value="">Escolha</option>
              {cartoes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </label>
          {!conta && (
            <button type="button" className="btn-ghost mt-2" onClick={() => setCartaoForm({
              tipo: 'cartao_credito', cor: '#7c3aed', ativo: true, nome: imp.lido.cartao ?? '', limite: imp.lido.limite ?? null,
              dia_fechamento: imp.lido.dia_fechamento ?? null, dia_vencimento: imp.lido.vencimento ? Number(imp.lido.vencimento.slice(8)) : null,
            })}><Icone nome="mais" />Cadastrar {imp.lido.cartao ?? 'este cartão'}</button>
          )}
          {conta && !cartao && <button type="button" className="btn-ghost mt-2" onClick={() => setCartaoForm(conta)}>Informar fechamento e vencimento</button>}
        </div>
        <label className="block">
          <span className="label">Fatura</span>
          <select className="input" value={mes} onChange={(e) => (setMes(e.target.value), guardar({ fatura: `${e.target.value}-01` }))}>
            {meses.map((m) => <option key={m} value={m}>{nomeMes(m)}{m === aberta && cartao ? ' (aberta)' : ''}</option>)}
          </select>
          {imp.lido.vencimento && <span className="mt-1 block text-sm text-suave">No arquivo, vence em {dataBR(imp.lido.vencimento)}.</span>}
        </label>
        {marcas && (
          <label className="block sm:col-span-2">
            <span className="label">{marcas === 'nos' ? `Compartilhar com ${grupo!.outro.nome}` : 'De quem são as compras'}</span>
            <select className="input" value="igual" onChange={(e) => mudar(itens.map((i) => ({ ...i, marca: (e.target.value || null) as Marca })))}>
              <option value="igual" disabled>Marcar todas de uma vez</option>
              {opcoesMarca.map(([v, l]) => <option key={v} value={v}>Todas: {l[0].toLowerCase() + l.slice(1)}</option>)}
            </select>
          </label>
        )}
      </div>

      {falta != null && (
        <p className={`mt-3 rounded p-4 ${falta === 0 ? 'bg-claro' : 'bg-ouro/40'}`} role="status">
          {falta === 0
            ? <><strong>A soma bate.</strong> As compras lidas dão {moeda(lidas)}, o total da fatura.</>
            : <><strong>A soma não bate.</strong> As compras lidas dão {moeda(lidas)} e a fatura diz {moeda(imp.lido.total!)}. {falta > 0 ? `Faltam ${moeda(falta)}: veja se alguma compra não foi lida ou se há saldo da fatura anterior.` : `Sobram ${moeda(-falta)}: veja se há compra repetida ou valor errado.`}</>}
        </p>
      )}
      {jaEstao > 0 && <p className="mt-3 rounded bg-claro p-4">{jaEstao === 1 ? '1 compra já está no hub e ficou desmarcada.' : `${jaEstao} compras já estão no hub e ficaram desmarcadas.`}</p>}

      <div className="mb-2 mt-7 flex flex-wrap items-center justify-between gap-3">
        <h2 className="titulo">Compras lidas ({itens.length})</h2>
        <button type="button" className="btn-ghost" onClick={() => setEditando({ ...NOVO, id: Math.max(-1, ...itens.map((i) => i.id)) + 1 })}><Icone nome="mais" />Acrescentar compra</button>
      </div>
      <ul className="divide-y divide-claro border-y border-claro">
        {linhas.map((i) => {
          if (ehGrupo(i)) {
            const dentro = i.itens.filter(entra)
            const aberto = abertos.includes(i.chave)
            return (
              <li key={i.chave} className={`flex flex-wrap items-center gap-x-2 gap-y-1 py-2 sm:flex-nowrap sm:gap-x-3 ${dentro.length > 0 ? '' : 'bg-nevoa'}`}>
                <Marcar sim={dentro.length === i.itens.length ? true : dentro.length === 0 ? false : 'mixed'} nome={`${i.nome}, ${i.itens.length} compras`} onMudar={(entra) => mudarVarios(i.itens, { entra })} />
                <button type="button" aria-expanded={aberto} className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 text-left" onClick={() => setAbertos(aberto ? abertos.filter((c) => c !== i.chave) : [...abertos, i.chave])}>
                  <span className={`flex w-11 shrink-0 justify-center transition ${aberto ? 'rotate-180' : ''}`}><Icone nome="abrir" /></span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[17px] font-semibold ${dentro.length > 0 ? '' : 'text-suave'}`}>{i.nome}</span>
                    <span className="flex flex-wrap gap-x-2 text-sm text-suave">
                      {dentro.length === i.itens.length || dentro.length === 0 ? `${i.itens.length} compras` : `${dentro.length} de ${i.itens.length} compras`}
                      {repetidas.has(i.itens[0].id) && <span className="rounded-[3px] bg-ouro/40 px-1.5 font-semibold text-tinta">Já lançadas</span>}
                    </span>
                  </span>
                  <span className={`whitespace-nowrap text-[17px] font-bold tabular-nums ${dentro.length > 0 ? '' : 'text-suave'}`}>{moeda(soma(dentro.length > 0 ? dentro : i.itens))}</span>
                </button>
                {dentro.length > 0 && <Escolhas itens={i.itens} nome={i.nome} categorias={categorias} marcas={marcas} opcoesMarca={opcoesMarca} onMudar={(m) => mudarVarios(i.itens, m)} />}
              </li>
            )
          }
          const sim = entra(i)
          const igual = repetidas.get(i.id)
          const outroMes = igual && !igual.fatura!.startsWith(mes) ? nomeMes(igual.fatura!.slice(0, 7)).split(' ')[0].toLowerCase() : null
          const noGrupo = linhas.some((x) => ehGrupo(x) && x.itens.includes(i))
          return (
            <li key={i.id} className={`flex flex-wrap items-center gap-x-2 gap-y-1 py-2 sm:flex-nowrap sm:gap-x-3 ${noGrupo ? 'border-l-4 border-l-ceu pl-2 sm:pl-3' : ''} ${sim ? '' : 'bg-nevoa'}`}>
              <Marcar sim={sim} nome={i.descricao} onMudar={(entra) => mudarVarios([i], { entra })} />
              <button type="button" className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 text-left" onClick={() => setEditando(i)}>
                <span className="w-11 shrink-0 text-sm tabular-nums text-suave">{i.data ? dataBR(i.data).slice(0, 5) : 'Sem data'}</span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[17px] font-semibold ${sim ? '' : 'text-suave'}`}>{i.descricao}</span>
                  <span className="flex flex-wrap gap-x-2 gap-y-1 text-sm text-suave">
                    {i.tipo === 'entrada' && <span className="rounded-[3px] bg-nevoa px-1.5 font-semibold text-tinta">Estorno</span>}
                    {i.forma === 'parcelado' && <span className="rounded-[3px] bg-ceu px-1.5 font-semibold text-tinta">Parcela {i.parcela} de {i.parcelas}</span>}
                    {i.forma === 'recorrente' && <span className="rounded-[3px] bg-claro px-1.5 font-semibold text-tinta">Todo mês</span>}
                    {igual && <span className="rounded-[3px] bg-ouro/40 px-1.5 font-semibold text-tinta">Já lançada{outroMes && ` em ${outroMes}`}{Math.abs(valorCheio(igual) - i.valor) >= 0.02 && ` por ${moeda(valorCheio(igual))}`}</span>}
                    {marcas === 'terceiro' && i.marca === 'metade' && <span>Sua parte {moeda(metade(i.valor))}</span>}
                  </span>
                </span>
                <span className={`whitespace-nowrap text-[17px] font-bold tabular-nums ${sim ? (i.tipo === 'entrada' ? 'text-cobalto' : '') : 'text-suave'}`}>{i.tipo === 'entrada' && '− '}{moeda(i.valor)}</span>
              </button>
              {sim && <Escolhas itens={[i]} nome={i.descricao} categorias={categorias} marcas={marcas} opcoesMarca={opcoesMarca} onMudar={(m) => mudarVarios([i], m)} />}
            </li>
          )
        })}
      </ul>

      <div className="sticky bottom-0 -mx-4 mt-6 border-t border-claro bg-fundo px-4 py-3 sm:mx-0 sm:px-0">
        <Erro msg={erro ?? perto.erro} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="mr-auto min-w-0">
            <strong className="block text-lg leading-tight tabular-nums sm:inline">{moeda(soma(escolhidas))}</strong> em {escolhidas.length} {escolhidas.length === 1 ? 'compra' : 'compras'}
            {!cartao && <span className="block text-sm text-suave">Escolha o cartão para lançar.</span>}
          </p>
          <button type="button" className="btn-danger px-3 sm:px-4" disabled={lancando} aria-label="Descartar" title="Descartar" onClick={onDescartar}><Icone nome="lixeira" /><span className="hidden sm:inline">Descartar</span></button>
          <button type="button" className="btn-primary" disabled={lancando || !cartao || !perto.dados || escolhidas.length === 0} onClick={lancar}>{lancando ? 'Lançando…' : 'Lançar'}</button>
        </div>
      </div>

      {editando && (
        <Modal titulo={itens.some((i) => i.id === editando.id) ? 'Corrigir compra' : 'Acrescentar compra'} onClose={() => setEditando(null)}>
          <ItemFaturaForm
            inicial={editando}
            categorias={categorias}
            marcas={marcas}
            grupo={grupo}
            onSalvar={(n) => (mudar(itens.some((i) => i.id === n.id) ? itens.map((i) => (i.id === n.id ? n : i)) : [...itens, n]), setEditando(null))}
            onTirar={itens.some((i) => i.id === editando.id) ? () => (mudar(itens.filter((i) => i.id !== editando.id)), setEditando(null)) : undefined}
          />
        </Modal>
      )}
      {cartaoForm && (
        <Modal titulo={cartaoForm.id ? 'Configurar cartão' : 'Novo cartão'} onClose={() => setCartaoForm(null)}>
          {!cartaoForm.id && <p className="mb-4 rounded bg-nevoa p-3 text-sm">Preenchido com o que a fatura mostra. Confira os dias antes de salvar.</p>}
          <CartaoForm inicial={cartaoForm} onSalvar={async (c) => {
            const id = await salvarConta(c)
            onContas()
            mudarCartao(id)
            setCartaoForm(null)
          }} />
        </Modal>
      )}
    </div>
  )
}

function Marcar({ sim, nome, onMudar }: { sim: boolean | 'mixed'; nome: string; onMudar: (sim: boolean) => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={sim} aria-label={`Lançar ${nome}`} onClick={() => onMudar(sim !== true)}
      className={`flex size-11 shrink-0 cursor-pointer items-center justify-center rounded ${sim === true ? 'bg-cobalto text-white' : 'bg-claro hover:bg-ceu'}`}>
      {sim === true ? <Icone nome="check" /> : <span className="flex size-5 items-center justify-center rounded-[3px] border-2 border-tinta">{sim === 'mixed' && <span className="h-0.5 w-2.5 bg-tinta" />}</span>}
    </button>
  )
}

/** Categoria e de quem é, para uma compra ou para o grupo inteiro. */
function Escolhas({ itens, nome, categorias, marcas, opcoesMarca, onMudar }: { itens: ItemFatura[]; nome: string; categorias: Categoria[]; marcas: ReturnType<typeof podeMarcar>; opcoesMarca: [string, string][]; onMudar: (m: Partial<ItemFatura>) => void }) {
  const comum = (f: (i: ItemFatura) => string) => (itens.every((i) => f(i) === f(itens[0])) ? f(itens[0]) : 'varias')
  const [cat, marca] = [comum((i) => i.categoria_id ?? ''), comum((i) => i.marca ?? '')]
  return (
    <div className={`flex w-full gap-2 pl-13 sm:shrink-0 sm:pl-0 ${marcas ? 'sm:w-90' : 'sm:w-44'}`}>
      <select className="input min-w-0 flex-1" aria-label={`Categoria de ${nome}`} value={cat} onChange={(e) => onMudar({ categoria_id: e.target.value || null })}>
        {cat === 'varias' && <option value="varias" disabled>Várias</option>}
        <option value="">Sem categoria</option>
        {categorias.filter((c) => c.tipo === 'saida').map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
      </select>
      {marcas === 'nos' && marca === '' ? (
        <button type="button" className="btn-ghost min-w-0 flex-1 px-2" aria-label={`Compartilhar ${nome}`} onClick={() => onMudar({ marca: 'metade' })}>Compartilhar</button>
      ) : marcas && (
        <select className={`input min-w-0 flex-1 ${marcas === 'nos' ? 'bg-rosa font-semibold' : ''}`} aria-label={`De quem é ${nome}`} value={marca} onChange={(e) => onMudar({ marca: (e.target.value || null) as Marca })}>
          {marca === 'varias' && <option value="varias" disabled>Varia</option>}
          {opcoesMarca.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      )}
    </div>
  )
}
