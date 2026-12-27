import { useRef, useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import { deslocaMes, divideParcelas, hoje, moeda, nomeMes, parseValor } from '../../../lib/format'
import { CampoCompartilhar } from '../../nos/components/Campos'
import type { NosDoCartao } from '../../nos/nos'
import { criarAssinatura, criarCompra, editarCompra, repartir } from '../cartoes'
import { trocarLancamento, useComprovantes } from '../comprovantes'
import { faturaAberta, faturaDaCompra, fechamentoDa, semDataDeCompra, vencimentoDa, type Cartao } from '../faturas'
import type { Categoria, DeQuem, FechamentoAlterado, Lancamento } from '../types'
import { CampoComprovantes } from './CampoComprovantes'
import { CampoEtiquetas } from './CampoEtiquetas'
import { Divisao } from './Divisao'

type Forma = 'avista' | 'parcelado' | 'recorrente'

const inteiro = (s: string, min: number, max: number) => {
  const n = Number(s)
  return Number.isInteger(n) && n >= min && n <= max ? n : null
}

export function CompraForm({
  cartao,
  mes,
  inicial,
  categorias,
  alterados,
  nos,
  onMudou,
  onFechar,
}: {
  cartao: Cartao
  /** fatura que está na tela */
  mes: string
  inicial?: Lancamento
  categorias: Categoria[]
  alterados: FechamentoAlterado[]
  /** cartão compartilhado com outra pessoa */
  nos: NosDoCartao | null
  onMudou: () => void
  onFechar: () => void
}) {
  const h = hoje()
  const aberta = faturaAberta(cartao, h, alterados)
  const fecha = fechamentoDa(cartao, mes, alterados)
  // ao abrir uma fatura futura e lançar nela, a escolha é ela, não a de hoje
  const padrao = mes > aberta ? mes : null
  const [descricao, setDescricao] = useState(inicial?.descricao ?? '')
  const [valor, setValor] = useState(inicial ? (inicial.valor_compra ?? inicial.valor).toFixed(2).replace('.', ',') : '')
  const dataPadrao = fecha < h ? fecha : h
  const [data, setData] = useState(inicial?.data_compra ?? dataPadrao)
  const [forma, setForma] = useState<Forma>(inicial?.parcelamento_id ? 'parcelado' : 'avista')
  const [valorEh, setValorEh] = useState<'parcela' | 'total'>('parcela')
  const [n, setN] = useState('')
  // compra parcelada antiga: em vez da data, vale o número da parcela na fatura
  const [andamento, setAndamento] = useState(false)
  const [k, setK] = useState('')
  const [catId, setCatId] = useState(inicial?.categoria_id ?? '')
  const [dividida, setDividida] = useState(inicial?.valor_compra != null)
  const quemPadrao = nos && (cartao.de_terceiro || nos.cartao.aberto) ? 'eu' : null
  const [quem, setQuem] = useState<DeQuem | null>(inicial ? inicial.nos_de_quem : quemPadrao)
  const [estorno, setEstorno] = useState(inicial?.tipo === 'entrada')
  const [obs, setObs] = useState(inicial?.observacao ?? '')
  const [etiquetas, setEtiquetas] = useState(inicial?.etiquetas ?? [])
  const comp = useComprovantes(inicial?.id)
  // null = segue a data da compra
  const [faturaManual, setFaturaManual] = useState<string | null>(inicial?.fatura?.slice(0, 7) ?? padrao)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const campoDescricao = useRef<HTMLInputElement>(null)

  const editandoParcela = inicial?.parcelamento_id != null
  const novoParcelado = forma === 'parcelado' && !editandoParcela
  const antiga = novoParcelado && andamento
  const semData = antiga || (inicial != null && editandoParcela && semDataDeCompra(inicial, cartao, alterados))
  const recorrente = forma === 'recorrente'
  const formas: [Forma, string][] = [['avista', 'À vista'], ['parcelado', 'Parcelado']]
  // o que já foi pago não vira recorrente: a cobrança nova nasceria em aberto
  if (!inicial?.data_pagamento || cartao.de_terceiro) formas.push(['recorrente', 'Todo mês'])
  const v = parseValor(valor)
  const total = inteiro(n, 2, 360)
  const primeira = !antiga ? 1 : total ? inteiro(k, 1, total) : null
  const calculada = semData || !data ? mes : data === h ? aberta : faturaDaCompra(cartao, data, alterados)
  const fatura = recorrente ? calculada : (faturaManual ?? calculada)
  const parcelar = (x: number) => (v > 0 && total ? (valorEh === 'total' ? divideParcelas(x, total) : Array.from({ length: total }, () => x)) : null)
  const minha = repartir(v, (nos && quem) ?? (dividida && !nos ? 'metade' : 'eu'))
  const cheias = minha.valor_compra != null ? parcelar(v) : null
  const todas = parcelar(minha.valor)
  const lancar = todas && primeira ? todas.slice(primeira - 1) : null
  const opcoes = new Set([fatura, calculada, mes, ...Array.from({ length: 5 }, (_, i) => deslocaMes(calculada, i - 2))])

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const outra = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'outra'
    if (!descricao.trim()) return setErro('Informe a descrição.')
    if (!(v > 0)) return setErro('Informe um valor maior que zero.')
    if (novoParcelado && !total) return setErro('Informe o total de parcelas, de 2 a 360.')
    if (novoParcelado && !primeira) return setErro(`Informe qual parcela está nesta fatura, de 1 a ${total}.`)
    if (novoParcelado && (cheias ?? todas)?.some((p) => p <= 0)) return setErro('O valor é pequeno demais para esse número de parcelas.')
    setErro(null)
    setSalvando(true)
    try {
      let id = comp.salvoId
      const comum = {
        tipo: estorno ? ('entrada' as const) : ('saida' as const),
        descricao: descricao.trim(),
        categoria_id: catId || null,
        observacao: obs.trim() || null,
        etiquetas,
        // sem data, a parcela guarda o vencimento da fatura em que está
        data_compra: semData ? vencimentoDa(cartao, fatura) : data,
        fatura,
        nos_de_quem: nos ? quem : null,
      }
      if (id) {
        // já salvou antes e só o envio do comprovante falhou
      } else if (recorrente) {
        id = await criarAssinatura({
          conta_id: cartao.id,
          descricao: comum.descricao,
          valor: v,
          dividida: minha.valor_compra != null && minha.valor > 0,
          nos_de_quem: comum.nos_de_quem,
          categoria_id: comum.categoria_id,
          observacao: comum.observacao,
          etiquetas,
          data_inicio: data,
        })
        if (inicial) await trocarLancamento(inicial.id, id)
      } else if (inicial && !novoParcelado) {
        await editarCompra(inicial, { ...comum, ...minha }, semData)
        id = inicial.id
      } else {
        id = await criarCompra({
          ...comum,
          conta_id: cartao.id,
          vencimentos: antiga ? lancar!.map((_, i) => vencimentoDa(cartao, deslocaMes(fatura, i))) : undefined,
          valores: novoParcelado ? lancar! : [minha.valor],
          valoresCompra: minha.valor_compra != null ? (novoParcelado ? cheias!.slice(primeira! - 1) : [v]) : null,
          parcelado: novoParcelado ? { total: total!, primeira: primeira!, valorTotal: Math.round((minha.valor > 0 ? todas! : cheias!).reduce((a, b) => a + b, 0) * 100) / 100 } : null,
        })
        if (inicial) await trocarLancamento(inicial.id, id) // à vista que virou parcelada
      }
      await comp.enviar(id)
      onMudou()
      if (!outra) return onFechar()
      setAviso(`${descricao.trim()} ${recorrente ? 'entra todo mês a partir da' : 'lançado na'} fatura de ${nomeMes(fatura).toLowerCase()}.`)
      setDescricao('')
      setValor('')
      if (forma !== 'avista') setData(dataPadrao) // parcelada ou recorrente costuma ter data antiga; não repete na próxima
      if (!antiga) setForma('avista') // compras em andamento costumam ser lançadas em sequência
      setValorEh('parcela')
      setN('')
      setK('')
      setCatId('')
      setDividida(false)
      setQuem(quemPadrao)
      setEstorno(false)
      setObs('')
      setEtiquetas([])
      comp.limpar()
      setFaturaManual(padrao)
      campoDescricao.current?.focus()
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      {aviso && <p role="status" className="rounded bg-claro px-3 py-2 text-sm font-semibold">{aviso}</p>}
      <label className="block">
        <span className="label">Descrição</span>
        <input ref={campoDescricao} className="input" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Supermercado" autoFocus />
      </label>

      {!editandoParcela && !inicial?.assinatura_id && (
        <div className={`grid gap-2 ${formas.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`} role="group" aria-label="Forma de pagamento">
          {formas.map(([f, l]) => (
            <button
              type="button"
              key={l}
              aria-pressed={forma === f}
              onClick={() => (setForma(f), f === 'recorrente' && setEstorno(false), inicial || setFaturaManual(padrao))}
              className={`btn px-2 ${forma === f ? 'bg-tinta text-white' : 'bg-nevoa hover:bg-claro'}`}
            >
              {l}
            </button>
          ))}
        </div>
      )}

      {novoParcelado && (
        <div className="space-y-3 rounded bg-nevoa p-3">
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Situação da compra">
            {([[false, 'Compra nova'], [true, 'Já em andamento']] as [boolean, string][]).map(([a, l]) => (
              <button
                type="button"
                key={l}
                aria-pressed={andamento === a}
                onClick={() => (setAndamento(a), inicial || setFaturaManual(padrao))}
                className={`btn px-2 ${andamento === a ? 'bg-tinta text-white' : 'bg-white hover:bg-claro'}`}
              >
                {l}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {antiga && (
              <label className="block">
                <span className="label">Parcela em {nomeMes(fatura).split(' ')[0].toLowerCase()}</span>
                <input className="input" type="number" inputMode="numeric" min={1} max={total ?? 360} value={k} onChange={(e) => setK(e.target.value)} placeholder="Ex.: 10" />
              </label>
            )}
            <label className="block">
              <span className="label">Total de parcelas</span>
              <input className="input" type="number" inputMode="numeric" min={2} max={360} value={n} onChange={(e) => setN(e.target.value)} placeholder="Ex.: 12" />
            </label>
          </div>
          {antiga && <p className="text-sm">Não precisa da data da compra. As parcelas anteriores contam como pagas.</p>}
        </div>
      )}

      <div className={`grid gap-3 ${semData ? '' : 'grid-cols-2'}`}>
        <label className="block">
          <span className="label">{novoParcelado ? (valorEh === 'total' ? 'Valor total' : 'Valor da parcela') : recorrente ? 'Valor por mês' : 'Valor'} (R$)</span>
          <input className="input" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" />
        </label>
        {!semData && (
          <label className="block">
            <span className="label">{recorrente ? 'Primeira cobrança' : 'Data da compra'}</span>
            <input className="input" type="date" value={data} onChange={(e) => (setData(e.target.value), inicial || setFaturaManual(null))} required />
          </label>
        )}
      </div>

      {nos ? <CampoCompartilhar nos={nos} valor={quem} onMudar={setQuem} total={v} jaExiste={inicial != null && inicial.nos_de_quem == null} /> : cartao.de_terceiro && <Divisao dividida={dividida} onMudar={setDividida} valor={v} />}

      {novoParcelado && (
        <div className="space-y-2 rounded bg-nevoa p-3">
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" className="h-5 w-5 accent-cobalto" checked={valorEh === 'total'} onChange={(e) => setValorEh(e.target.checked ? 'total' : 'parcela')} />
            O valor informado é o total da compra
          </label>
          {todas && lancar && (
            <p className="text-sm">
              {cheias && 'Sua parte: '}{total}x de {moeda(todas[total! - 1])}, total {moeda(todas.reduce((a, b) => a + b, 0))}.{' '}
              {lancar.length === 1
                ? `Só a última parcela entra, em ${nomeMes(fatura).toLowerCase()}.`
                : `Parcelas ${primeira} a ${total} entram de ${nomeMes(fatura).toLowerCase()} a ${nomeMes(deslocaMes(fatura, lancar.length - 1)).toLowerCase()}.`}
            </p>
          )}
        </div>
      )}

      {recorrente && data && (
        <p className="rounded bg-nevoa p-3 text-sm">
          Entra todo dia {Number(data.slice(8))}, a partir da fatura de {nomeMes(fatura).toLowerCase()}, sem data para acabar.
          {fatura < aberta && <strong> Isso inclui faturas que já fecharam.</strong>} Para mudar o valor ou cancelar, toque nela na fatura.
        </p>
      )}

      <div className={recorrente ? '' : 'grid grid-cols-2 gap-3'}>
        {!recorrente && (
          <label className="block">
            <span className="label">Fatura</span>
            <select className="input" value={fatura} onChange={(e) => setFaturaManual(e.target.value)}>
              {[...opcoes].sort().map((m) => <option key={m} value={m}>{nomeMes(m)}</option>)}
            </select>
          </label>
        )}
        <label className="block">
          <span className="label">Categoria</span>
          <select className="input" value={catId} onChange={(e) => setCatId(e.target.value)}>
            <option value="">Sem categoria</option>
            {categorias.filter((c) => c.tipo === 'saida' || c.id === catId).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        </label>
      </div>

      {!recorrente && fatura !== mes && (
        <p className="rounded bg-manga px-3 py-2 text-sm font-semibold">Vai para a fatura de {nomeMes(fatura).toLowerCase()}, e não para a de {nomeMes(mes).toLowerCase()}, que está na tela.</p>
      )}

      <label className="block">
        <span className="label">Observação</span>
        <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} />
      </label>
      <CampoEtiquetas valor={etiquetas} onMudar={setEtiquetas} />
      <CampoComprovantes c={comp} />
      {!recorrente && (
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="h-5 w-5 accent-cobalto" checked={estorno} onChange={(e) => setEstorno(e.target.checked)} />
          É um estorno (diminui a fatura)
        </label>
      )}
      {editandoParcela && (
        <p className="text-sm text-suave">Parcela {inicial!.parcela_num}. Valor e fatura mudam só nesta parcela; descrição, {!semData && 'data, '}categoria{(cartao.de_terceiro || nos) && ', divisão'}, observação e etiquetas mudam em todas.</p>
      )}
      <div className="flex flex-wrap justify-end gap-2 pt-2">
        {!inicial && <button className="btn-ghost" value="outra" disabled={salvando}>Salvar e lançar outra</button>}
        <button className="btn-primary" value="fechar" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </form>
  )
}
