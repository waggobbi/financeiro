import { useState, type ReactNode } from 'react'
import { Icone } from '../../../components/Icone'
import type { Grupo } from '../../../lib/grupo'
import { dataBR, hoje, moeda } from '../../../lib/format'
import { endereco } from '../comprovantes'
import { cartaoConfigurado, ehCartao } from '../faturas'
import { divisaoDe, lancar, podeDividir } from '../lancar'
import { anexarAo, concluir, descartar, juntar, lerDeNovo, quita, type Parecido, type Recebido } from '../recebidos'
import type { Categoria, Conta } from '../types'

const ORIGEM: Record<Recebido['origem'], string> = { apple_pay: 'Apple Pay', arquivo: 'Comprovante', texto: 'Digitado', email: 'E-mail' }

/** Um gasto que chegou: confere conta e categoria aqui mesmo e lança com um toque. */
export function ItemRecebido({ r, parecido, contas, categorias, grupo, fazer, onAjustar }: {
  r: Recebido
  parecido: Parecido | null
  contas: Conta[]
  categorias: Categoria[]
  grupo: Grupo | null
  /** roda a ação, mostra o erro e recarrega a lista; o texto devolvido vira aviso */
  fazer: (f: () => Promise<string | null>) => Promise<void>
  onAjustar: (escolhido: { conta_id: string; categoria_id: string }) => void
}) {
  // nulo = a sugestão que veio com o item, que muda quando a leitura termina
  const [contaEscolhida, setConta] = useState<string | null>(null)
  const [catEscolhida, setCat] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const contaId = contaEscolhida ?? r.conta_id ?? ''
  const catId = catEscolhida ?? r.categoria_id ?? ''
  const conta = contas.find((c) => c.id === contaId)
  const lendo = r.estado === 'lendo'
  const nome = r.descricao ?? (lendo ? 'Lendo o comprovante…' : r.estado === 'converter' ? 'Foto do iPhone' : 'Sem descrição')
  const cartaoSemDias = conta != null && ehCartao(conta) && !cartaoConfigurado(conta)
  // parcelado fora do cartão vira conta a pagar: melhor ver no formulário
  const completo = r.descricao != null && r.valor != null && !cartaoSemDias && (!r.parcelas || (conta != null && ehCartao(conta))) && r.data <= hoje()
  const dividir = conta != null && r.tipo === 'saida' && podeDividir(conta, grupo)

  const agir = async (f: () => Promise<string | null>) => {
    setOcupado(true)
    await fazer(f)
    setOcupado(false)
  }
  const lancarJa = (dividido: boolean) =>
    agir(async () => {
      const id = await lancar({
        tipo: r.tipo, descricao: r.descricao!, valor: r.valor!, data: r.data, pagoEm: r.data, conta, categoria_id: catId || null, observacao: r.observacao, etiquetas: [],
        repetir: r.parcelas ? 'parcelado' : 'nao', vezes: r.parcelas ?? 1, ...(r.tipo === 'entrada' ? { dosDois: null, dividida: false } : divisaoDe(conta!, dividido)),
      })
      await concluir(r, id, contaId || null).catch((e: Error) => {
        throw new Error(`O gasto foi lançado, mas continuou nesta lista. Descarte-o para não lançar de novo. ${e.message}`)
      })
      return `${r.descricao} lançado em ${conta!.nome}${dividido ? ', dividido' : ''}.`
    })
  return (
    <li className="cartao p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className={`text-xl font-bold leading-tight break-words ${r.descricao ? '' : 'text-suave'}`}>{nome}</h2>
          <p className="text-sm text-suave">
            {[ORIGEM[r.origem], r.data === hoje() ? 'hoje' : dataBR(r.data), r.cartao].filter(Boolean).join(', ')}
          </p>
        </div>
        {!lendo && (
          <div className="shrink-0 text-right">
            <div className="text-xl font-extrabold tabular-nums">{r.valor != null ? `${r.tipo === 'entrada' ? '+ ' : ''}${moeda(r.valor)}` : <span className="text-suave">Sem valor</span>}</div>
            {r.parcelas && r.valor != null && <div className="text-sm">em {r.parcelas}x</div>}
          </div>
        )}
      </div>

      {r.observacao && <p className="mt-2 text-sm">{r.observacao}</p>}
      {r.caminho && <VerArquivo caminho={r.caminho} rotulo="Ver comprovante" agir={agir} />}

      {(r.erro || r.estado === 'converter') && (
        <Faixa cor="bg-nevoa" acao={r.caminho && r.estado !== 'converter' && <button type="button" className="btn-ghost" disabled={ocupado} onClick={() => agir(async () => (await lerDeNovo(r), null))}>Ler de novo</button>}>
          {r.estado === 'converter' ? 'Para ler esta foto, abra esta tela no iPhone. Ou preencha à mão.' : r.erro}
        </Faixa>
      )}
      {parecido && 'lancado' in parecido && (
        <Faixa cor="bg-ouro/40" acao={<button type="button" className="btn-escuro" disabled={ocupado} onClick={() => agir(async () => (await anexarAo(r, parecido.lancado), quita(parecido.lancado) ? `${parecido.lancado.descricao} marcado como pago.` : 'Era o mesmo gasto. Saiu da lista.'))}>{quita(parecido.lancado) ? 'Marcar como pago' : 'É o mesmo'}</button>}>
          {quita(parecido.lancado)
            ? <>Parece o pagamento de <strong>{parecido.lancado.descricao}</strong>, que vence em {dataBR(parecido.lancado.data_vencimento).slice(0, 5)}.</>
            : <>Parece já lançado: <strong>{parecido.lancado.descricao}</strong>, em {dataBR(parecido.lancado.data_compra ?? parecido.lancado.data_pagamento ?? parecido.lancado.data_vencimento).slice(0, 5)}.</>}
        </Faixa>
      )}
      {parecido && 'recebido' in parecido && (
        <Faixa cor="bg-ouro/40" acao={!(r.caminho && parecido.recebido.caminho) && <button type="button" className="btn-escuro" disabled={ocupado} onClick={() => agir(async () => (await juntar(r, parecido.recebido), 'Os dois viraram um gasto só.'))}>Juntar os dois</button>}>
          Outro gasto de mesmo valor chegou por {ORIGEM[parecido.recebido.origem]}{parecido.recebido.descricao && <>: <strong>{parecido.recebido.descricao}</strong></>}.
        </Faixa>
      )}

      {!lendo && (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="block">
            <span className="label">Conta / cartão</span>
            <select className="input" value={contaId} onChange={(e) => setConta(e.target.value)}>
              <option value="">Escolha</option>
              {contas.filter((c) => c.ativo || c.id === contaId).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="label">Categoria</span>
            <select className="input" value={catId} onChange={(e) => setCat(e.target.value)}>
              <option value="">Sem categoria</option>
              {categorias.filter((c) => c.tipo === r.tipo).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </label>
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {completo && !lendo && (r.tipo === 'entrada'
          ? <button type="button" className="btn-primary px-3 sm:px-4" disabled={ocupado || !conta} onClick={() => lancarJa(false)}>Lançar entrada</button>
          : (
            <>
              <button type="button" className={`${r.dividir && dividir ? 'btn-ghost' : 'btn-primary'} px-3 sm:px-4`} disabled={ocupado || !conta} onClick={() => lancarJa(false)}>Só meu</button>
              {(dividir || !conta) && (grupo || contas.some((c) => c.de_terceiro)) && <button type="button" className={`${r.dividir ? 'btn-primary' : 'btn-ghost'} px-3 sm:px-4`} disabled={ocupado || !conta} onClick={() => lancarJa(true)}>Dividido</button>}
            </>
          ))}
        {!lendo && <button type="button" className={`${completo ? 'btn-ghost' : 'btn-primary'} px-3 sm:px-4`} disabled={ocupado} onClick={() => onAjustar({ conta_id: contaId, categoria_id: catId })}>{completo ? 'Ajustar' : 'Completar'}</button>}
        <button type="button" className="btn-danger ml-auto w-11 px-0" disabled={ocupado} aria-label={`Descartar ${nome}`} title="Descartar" onClick={() => confirm(`Descartar "${nome}"? ${r.caminho ? 'O comprovante também será apagado.' : ''}`) && agir(async () => (await descartar(r), null))}><Icone nome="lixeira" /></button>
      </div>
      {completo && !lendo && !conta && <p className="mt-2 text-sm text-suave">Escolha a conta para lançar com um toque.</p>}
      {completo && !lendo && r.dividir && conta && !dividir && <p className="mt-2 text-sm text-suave">Para dividir, ligue antes a sua conta à da outra pessoa na tela Nós.</p>}
    </li>
  )
}

export function VerArquivo({ caminho, rotulo, agir }: { caminho: string; rotulo: string; agir: (f: () => Promise<string | null>) => Promise<void> }) {
  async function abrir() {
    const aba = window.open('', '_blank') // a aba abre já no clique; depois de esperar, o navegador bloquearia
    try {
      const url = await endereco({ caminho })
      if (aba) aba.location.href = url
      else location.href = url
    } catch (e) {
      aba?.close()
      await agir(async () => { throw e })
    }
  }
  return <button type="button" className="mt-1 flex min-h-11 cursor-pointer items-center gap-2 font-semibold text-cobalto underline" onClick={abrir}><Icone nome="clipe" />{rotulo}</button>
}

export function Faixa({ cor, acao, children }: { cor: string; acao?: ReactNode; children: ReactNode }) {
  return (
    <div className={`mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded px-3 py-2 ${cor}`}>
      <p className="min-w-0 flex-1 basis-52">{children}</p>
      {acao}
    </div>
  )
}
