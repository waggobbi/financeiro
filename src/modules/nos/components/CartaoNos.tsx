import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Erro } from '../../../components/Erro'
import { dataBR, moeda, nomeMes } from '../../../lib/format'
import type { Grupo } from '../../../lib/grupo'
import { CampoEtiquetas } from '../../financeiro/components/CampoEtiquetas'
import { valorCheio } from '../../financeiro/faturas'
import type { Categoria, Conta, Lancamento } from '../../financeiro/types'
import { compartilharCartao, ligarCartao, pararCartao, pedirCorrecao, salvarMeuLado, type CartaoDosDois, type NosDoCartao } from '../nos'
import { CampoCategoria, Opcoes } from './Campos'

function useAcao(onPronto: () => void) {
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  async function acao(f: () => Promise<void>) {
    setErro(null)
    setSalvando(true)
    try {
      await f()
      onPronto()
    } catch (e) {
      setErro((e as Error).message)
    }
    setSalvando(false)
  }
  return { erro, salvando, acao }
}

/** O dono escolhe o quanto do cartão o outro vê. */
export function CompartilharCartao({ conta, grupo, cartao, onPronto }: { conta: Conta; grupo: Grupo; cartao?: CartaoDosDois; onPronto: () => void }) {
  const { outro } = grupo
  const vigente = cartao?.ativo
  const [modo, setModo] = useState<'escolho' | 'tudo'>(vigente && cartao.aberto ? 'tudo' : 'escolho')
  const { erro, salvando, acao } = useAcao(onPronto)
  return (
    <form className="space-y-4" onSubmit={(e: FormEvent) => (e.preventDefault(), acao(() => compartilharCartao(conta.id, modo === 'tudo')))}>
      <Erro msg={erro} />
      <Opcoes rotulo={`O que ${outro.nome} vê`} opcoes={[['escolho', 'Só o que eu marcar'], ['tudo', 'O cartão inteiro']]} valor={modo} onMudar={setModo} />
      {modo === 'escolho' ? (
        <p>Suas compras continuam só suas. Em cada uma você pode marcar “Compartilhada” e dizer de quem ela é. O limite e o total da fatura não aparecem para {outro.nome}.</p>
      ) : (
        <p className="rounded bg-manga p-3">{outro.nome} passa a ver <strong>todas as compras deste cartão, inclusive as antigas</strong>, o total da fatura e o limite. Categoria e observação continuam só suas.</p>
      )}
      {vigente && cartao.aberto && modo === 'escolho' && <p className="rounded bg-claro p-3">As compras que são só suas somem para {outro.nome}. As divididas e as dele continuam.</p>}
      <p className="text-sm text-suave">
        {outro.nome} também pode lançar compras neste cartão, e você vê todas elas. Você paga a fatura ao banco, e a parte de {outro.nome} entra na soma do Nós.
        {!cartao && <> Se {outro.nome} já lançava as compras deste cartão no próprio hub, elas chegam aqui quando ligar o cartão. Não precisa lançar de novo.</>}
      </p>
      <div className="flex flex-wrap justify-between gap-2">
        {vigente ? (
          <button
            type="button"
            className="btn-danger"
            disabled={salvando}
            onClick={() => confirm(`Parar de compartilhar o ${conta.nome}? Ninguém lança compra nova para os dois. As que já existem, com as parcelas, continuam na soma do Nós.`) && acao(() => pararCartao(conta.id))}
          >
            Parar de compartilhar
          </button>
        ) : <span />}
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : vigente ? 'Salvar' : 'Compartilhar'}</button>
      </div>
    </form>
  )
}

/** Quem não é dono diz qual cartão seu corresponde ao compartilhado, e confere o que o dono vai passar a ver. */
export function LigarCartao({ cartao, grupo, contas, compras, onPronto }: { cartao: CartaoDosDois; grupo: Grupo; contas: Conta[]; compras: Lancamento[]; onPronto: () => void }) {
  const { outro } = grupo
  const opcoes = contas.filter((c) => c.de_terceiro && !c.nos_cartao_id)
  const [contaId, setContaId] = useState(opcoes[0]?.id ?? '')
  const [fora, setFora] = useState<Set<string>>(new Set())
  const { erro, salvando, acao } = useAcao(onPronto)
  const itens = compras.filter((l) => l.conta_id === contaId).sort((a, b) => a.fatura!.localeCompare(b.fatura!) || a.data_compra!.localeCompare(b.data_compra!))
  // parcelas e cobranças da mesma compra entram ou saem juntas
  const chave = (l: Lancamento) => l.parcelamento_id ?? l.assinatura_id ?? l.id
  const juntos = new Map<string, Lancamento[]>()
  for (const l of itens) juntos.set(chave(l), [...(juntos.get(chave(l)) ?? []), l])
  const grupos = [...juntos]
  function alternar(k: string) {
    const novo = new Set(fora)
    if (!novo.delete(k)) novo.add(k)
    setFora(novo)
  }
  const ids = itens.filter((l) => fora.has(chave(l))).map((l) => l.id)
  return (
    <form className="space-y-4" onSubmit={(e: FormEvent) => (e.preventDefault(), acao(() => ligarCartao(cartao.id, contaId || null, ids)))}>
      <Erro msg={erro} />
      <label className="block">
        <span className="label">No seu hub, este cartão é</span>
        <select className="input" value={contaId} onChange={(e) => (setContaId(e.target.value), setFora(new Set()))}>
          {opcoes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          <option value="">Um cartão que ainda não tenho aqui</option>
        </select>
      </label>
      {grupos.length > 0 && (
        <fieldset>
          <legend className="label">O que {outro.nome} vai passar a ver</legend>
          <p className="mb-2 text-sm">Descrição, data, valor cheio e a parte de cada um. Categoria, observação, etiquetas e comprovantes continuam só seus. O que você deve não muda.</p>
          <div className="max-h-[45vh] divide-y divide-claro overflow-y-auto border-y border-claro">
            {grupos.map(([k, ls]) => (
              <label key={k} className="flex min-h-11 cursor-pointer items-center gap-3 py-1.5">
                <input type="checkbox" className="h-5 w-5 shrink-0 accent-cobalto" checked={!fora.has(k)} onChange={() => alternar(k)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{ls[0].descricao}</span>
                  <span className="block text-sm text-suave">
                    {ls[0].valor_compra != null ? 'Dividida' : 'Só sua'}, {ls.length > 1 ? `${ls.length} ${ls[0].assinatura_id ? 'cobranças' : 'parcelas'} a partir de ${nomeMes(ls[0].fatura!.slice(0, 7)).toLowerCase()}` : `fatura de ${nomeMes(ls[0].fatura!.slice(0, 7)).toLowerCase()}`}
                  </span>
                </span>
                <span className="font-bold tabular-nums whitespace-nowrap">{moeda(valorCheio(ls[0]))}</span>
              </label>
            ))}
          </div>
          {fora.size > 0 && <p className="mt-2 rounded bg-manga p-3 text-sm">O que está desmarcado continua só seu e <strong>não entra na soma do Nós</strong>.</p>}
        </fieldset>
      )}
      <p className="text-sm text-suave">Daqui para a frente, tudo o que você lançar neste cartão {outro.nome} também vê, porque vem na fatura do banco.</p>
      <div className="flex justify-end"><button className="btn-primary" disabled={salvando}>{salvando ? 'Ligando…' : 'Confirmar e ligar'}</button></div>
    </form>
  )
}

/** Compra que o outro lançou: eu vejo, organizo do meu jeito e posso pedir correção. */
export function CompraDoOutro({ l, nos, categorias, correcao, onPronto }: { l: Lancamento; nos: NosDoCartao; categorias: Categoria[]; correcao?: string; onPronto: () => void }) {
  const { outro } = nos.grupo
  const [catId, setCatId] = useState(l.categoria_id ?? '')
  const [obs, setObs] = useState(l.observacao ?? '')
  const [etiquetas, setEtiquetas] = useState(l.etiquetas)
  const [msg, setMsg] = useState(correcao ?? '')
  const { erro, salvando, acao } = useAcao(onPronto)
  return (
    <div className="space-y-5">
      <Erro msg={erro} />
      <dl className="grid grid-cols-[1fr_auto] gap-y-1">
        <dt>Lançada por</dt><dd className="text-right font-bold">{outro.nome}</dd>
        <dt>Data</dt><dd className="text-right font-bold tabular-nums">{dataBR(l.data_compra!)}</dd>
        <dt>Valor cheio</dt><dd className="text-right font-bold tabular-nums">{moeda(valorCheio(l))}</dd>
        <dt>Sua parte</dt><dd className="text-right font-bold tabular-nums">{moeda(l.valor)}</dd>
      </dl>
      {l.valor > 0 && (
        <form className="space-y-3 rounded bg-nevoa p-3" onSubmit={(e) => (e.preventDefault(), acao(() => salvarMeuLado(l.id, { categoria_id: catId || null, observacao: obs.trim() || null, etiquetas })))}>
          <p className="text-sm font-semibold">Só você vê esta parte</p>
          <CampoCategoria categorias={categorias} valor={catId} onMudar={setCatId} />
          <label className="block">
            <span className="label">Observação</span>
            <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} />
          </label>
          <CampoEtiquetas valor={etiquetas} onMudar={setEtiquetas} />
          <div className="flex justify-end"><button className="btn-primary" disabled={salvando}>Salvar</button></div>
        </form>
      )}
      <form className="space-y-3" onSubmit={(e) => (e.preventDefault(), acao(() => pedirCorrecao(l.nos_gasto_id!, msg.trim() || null)))}>
        <label className="block">
          <span className="label">Algo errado? Só {outro.nome} pode corrigir</span>
          <input className="input" value={msg} maxLength={500} onChange={(e) => setMsg(e.target.value)} placeholder="Ex.: o valor certo é 180" />
        </label>
        <button className="btn-ghost" disabled={salvando || (!msg.trim() && !correcao)}>{correcao ? (msg.trim() ? 'Mudar o pedido' : 'Desistir do pedido') : 'Pedir correção'}</button>
      </form>
    </div>
  )
}

/** Em cartão do outro: a minha parte está na soma do Nós. */
export function AvisoSoma({ nos }: { nos: NosDoCartao }) {
  return (
    <p className="mt-3">
      {nos.grupo.outro.nome} paga a fatura ao banco, e a sua parte entra na soma do <Link className="font-bold text-cobalto underline" to="/nos">Nós</Link>.
    </p>
  )
}
