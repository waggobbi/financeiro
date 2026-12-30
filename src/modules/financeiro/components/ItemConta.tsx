import { useState } from 'react'
import { Link } from 'react-router'
import { TIPOS_DE_CONTA } from '../../../../supabase/functions/gastos/codigos.ts'
import { Icone } from '../../../components/Icone'
import type { Grupo } from '../../../lib/grupo'
import { dataBR, moeda } from '../../../lib/format'
import { lancar } from '../lancar'
import { concluir, contaNoHub, descartar, lerDeNovo, preencherPrevista, type Recebido } from '../recebidos'
import type { Categoria, Lancamento } from '../types'
import { CodigosPagamento } from './CodigosPagamento'
import { Faixa, VerArquivo } from './ItemRecebido'

/** Uma conta que chegou por e-mail: confere e vai para A pagar, com o código e o Pix. */
export function ItemConta({ r, perto, conhecidos, categorias, grupo, fazer, onAjustar }: {
  r: Recebido
  perto: Lancamento[]
  /** remetentes de contas já aceitas */
  conhecidos: string[]
  categorias: Categoria[]
  grupo: Grupo | null
  fazer: (f: () => Promise<string | null>) => Promise<void>
  onAjustar: (escolhido: { conta_id: string; categoria_id: string }) => void
}) {
  const [catEscolhida, setCat] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const catId = catEscolhida ?? r.categoria_id ?? ''
  const lendo = r.estado === 'lendo'
  const pronta = r.estado === 'pronto' && r.descricao != null && r.valor != null
  // sem vencimento certo, a pessoa preenche a data no formulário
  const completa = pronta && !r.erro
  const noHub = contaNoHub(r, perto)
  const nome = r.descricao ?? 'Conta sem nome'

  const agir = async (f: () => Promise<string | null>) => {
    setOcupado(true)
    await fazer(f)
    setOcupado(false)
  }
  const guardar = (dividida: boolean) =>
    agir(async () => {
      const id = await lancar({
        tipo: 'saida', descricao: r.descricao!, valor: r.valor!, data: r.data, pagoEm: null, conta: undefined, categoria_id: catId || null, observacao: null, etiquetas: [],
        repetir: 'nao', vezes: 1, dosDois: dividida ? 'metade' : null, dividida: false,
      })
      await concluir(r, id, null).catch((e: Error) => {
        throw new Error(`A conta foi para A pagar, mas continuou nesta lista. Descarte-a para não lançar de novo. ${e.message}`)
      })
      return `${r.descricao} está em A pagar${dividida ? ' e no Nós' : ''}.`
    })

  return (
    <li className="cartao p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-bold leading-tight break-words">{nome}</h2>
          <p className="text-sm text-suave break-words">
            {[lendo ? 'Lendo a conta…' : r.conta_tipo && !nome.startsWith(TIPOS_DE_CONTA[r.conta_tipo]) && TIPOS_DE_CONTA[r.conta_tipo], r.remetente && `Enviada por ${r.remetente}`].filter(Boolean).join('. ')}
          </p>
        </div>
        {pronta && (
          <div className="shrink-0 text-right">
            <div className="text-xl font-extrabold tabular-nums">{moeda(r.valor!)}</div>
            {!r.erro && <div className="text-sm">Vence {dataBR(r.data)}</div>}
          </div>
        )}
      </div>
      {r.caminho && <VerArquivo caminho={r.caminho} rotulo="Ver a conta" agir={agir} />}

      {r.erro && (
        <Faixa cor="bg-nevoa" acao={r.estado === 'falhou' && <button type="button" className="btn-ghost" disabled={ocupado} onClick={() => agir(async () => (await lerDeNovo(r), null))}>Ler de novo</button>}>
          {r.erro} {/senha/.test(r.erro) && <Link className="font-bold underline" to="/financeiro/contas-por-email">Guardar a senha</Link>}
        </Faixa>
      )}
      {r.estado === 'falhou' && r.email_texto && (
        <details className="mt-3 rounded bg-nevoa px-3">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Ver o texto do e-mail</summary>
          <p className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words pb-3 text-sm">{r.email_texto}</p>
        </details>
      )}
      {!lendo && r.remetente_ok === false ? (
        <Faixa cor="bg-rosa">Não dá para garantir que este e-mail veio mesmo de <strong>{r.remetente}</strong>. Antes de pagar, confira a conta no site da empresa.</Faixa>
      ) : pronta && r.remetente && !conhecidos.includes(r.remetente) ? (
        <Faixa cor="bg-ouro/40">Primeira conta que chega deste remetente. Confira se é ele mesmo antes de pagar.</Faixa>
      ) : null}
      {pronta && noHub && 'prevista' in noHub && (
        <Faixa cor="bg-ouro/40" acao={completa && <button type="button" className="btn-escuro" disabled={ocupado} onClick={() => agir(async () => (await preencherPrevista(r, noHub.prevista), `${noHub.prevista.descricao} atualizada, com o código para pagar.`))}>É esta</button>}>
          Você já previu <strong>{noHub.prevista.descricao}</strong>, de {moeda(noHub.prevista.valor_compra ?? noHub.prevista.valor)}, para {dataBR(noHub.prevista.data_vencimento).slice(0, 5)}. Se for a mesma, o valor e o vencimento são corrigidos.
        </Faixa>
      )}
      {pronta && noHub && 'lancada' in noHub && <Faixa cor="bg-ouro/40">Esta conta já está no hub: <strong>{noHub.lancada.descricao}</strong>{noHub.lancada.data_pagamento ? `, paga em ${dataBR(noHub.lancada.data_pagamento)}` : ''}. Pode descartar.</Faixa>}

      {pronta && (
        <>
          <div className="mt-3">
            <CodigosPagamento pix={r.pix} linha={r.codigo_barras} valor={r.valor} />
            {!r.pix && !r.codigo_barras && <p className="text-sm text-suave">{r.caminho && !r.codigos_vistos ? 'Procurando o código de barras e o Pix…' : 'Não achei código de barras nem Pix. Abra a conta para pagar.'}</p>}
          </div>
          <label className="mt-3 block">
            <span className="label">Categoria</span>
            <select className="input" value={catId} onChange={(e) => setCat(e.target.value)}>
              <option value="">Sem categoria</option>
              {categorias.filter((c) => c.tipo === 'saida').map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </label>
        </>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {completa && (
          <>
            <button type="button" className={`${noHub ? 'btn-ghost' : 'btn-primary'} px-3 sm:px-4`} disabled={ocupado} onClick={() => guardar(false)}>{noHub ? 'Lançar outra' : grupo ? 'Só minha' : 'Pôr em A pagar'}</button>
            {grupo && !noHub && <button type="button" className="btn-ghost px-3 sm:px-4" disabled={ocupado} onClick={() => guardar(true)}>Dividida</button>}
          </>
        )}
        {!lendo && <button type="button" className={`${completa ? 'btn-ghost' : 'btn-primary'} px-3 sm:px-4`} disabled={ocupado} onClick={() => onAjustar({ conta_id: '', categoria_id: catId })}>{completa ? 'Ajustar' : 'Completar'}</button>}
        <button type="button" className="btn-danger ml-auto w-11 px-0" disabled={ocupado} aria-label={`Descartar ${nome}`} title="Descartar" onClick={() => confirm(`Descartar "${nome}"? O arquivo também será apagado.`) && agir(async () => (await descartar(r), null))}><Icone nome="lixeira" /></button>
      </div>
    </li>
  )
}
