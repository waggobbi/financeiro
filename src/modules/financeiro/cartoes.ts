import { deslocaMes, hoje } from '../../lib/format'
import { supabase } from '../../lib/supabase'
import { faturaAberta, faturaDaCompra, type Cartao } from './faturas'
import type { FechamentoAlterado, Lancamento, Tipo } from './types'

function ok<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

export async function listarFechamentos(): Promise<FechamentoAlterado[]> {
  return ok(await supabase.from('fin_faturas').select('conta_id, fatura, data_fechamento'))
}

/** Compras de todos os cartões. O Supabase devolve no máximo 1000 linhas por vez, então busca em páginas. */
export async function listarComprasCartao(): Promise<Lancamento[]> {
  const todas: Lancamento[] = []
  for (let i = 0; ; i += 1000) {
    const d = ok(
      await supabase.from('fin_lancamentos').select('*').not('fatura', 'is', null).order('data_compra').order('created_at').order('id').range(i, i + 999),
    ) as Lancamento[]
    todas.push(...d.map((l) => ({ ...l, valor: Number(l.valor) })))
    if (d.length < 1000) return todas
  }
}

export type NovaCompra = {
  conta_id: string
  tipo: Tipo
  descricao: string
  categoria_id: string | null
  observacao: string | null
  data_compra: string
  /** mês da fatura em que entra a primeira parcela lançada */
  fatura: string
  /** valor de cada parcela lançada; uma só = à vista */
  valores: number[]
  /** quando parcelado: total de parcelas da compra e número da primeira lançada (3 = começa em 3/10) */
  parcelado: { total: number; primeira: number; valorTotal: number } | null
}

export async function criarCompra(c: NovaCompra) {
  let parcelamento_id: string | null = null
  if (c.parcelado) {
    const p = ok(
      await supabase
        .from('fin_parcelamentos')
        .insert({
          descricao: c.descricao,
          modo: 'parcelado',
          tipo: c.tipo,
          valor_total: c.parcelado.valorTotal,
          num_parcelas: c.parcelado.total,
          data_primeira: c.data_compra,
          conta_id: c.conta_id,
          categoria_id: c.categoria_id,
        })
        .select('id')
        .single(),
    ) as { id: string }
    parcelamento_id = p.id
  }
  const res = await supabase.from('fin_lancamentos').insert(
    c.valores.map((valor, i) => ({
      tipo: c.tipo,
      descricao: c.descricao,
      valor,
      data_compra: c.data_compra,
      data_vencimento: c.data_compra, // o banco troca pelo vencimento da fatura
      fatura: `${deslocaMes(c.fatura, i)}-01`,
      conta_id: c.conta_id,
      categoria_id: c.categoria_id,
      observacao: c.observacao,
      parcelamento_id,
      parcela_num: c.parcelado ? c.parcelado.primeira + i : null,
    })),
  )
  if (res.error) {
    if (parcelamento_id) await supabase.from('fin_parcelamentos').delete().eq('id', parcelamento_id)
    throw new Error(res.error.message)
  }
}

/** Paga tudo o que está em aberto na fatura; o dinheiro sai da conta escolhida. */
export async function pagarFatura(contaId: string, mes: string, data: string, contaPagamentoId: string | null) {
  ok(
    await supabase
      .from('fin_lancamentos')
      .update({ data_pagamento: data, conta_pagamento_id: contaPagamentoId })
      .eq('conta_id', contaId)
      .eq('fatura', `${mes}-01`)
      .is('data_pagamento', null),
  )
}

export async function desfazerPagamento(contaId: string, mes: string) {
  ok(
    await supabase
      .from('fin_lancamentos')
      .update({ data_pagamento: null, conta_pagamento_id: null })
      .eq('conta_id', contaId)
      .eq('fatura', `${mes}-01`),
  )
}

/** Muda o fechamento de uma fatura; data nula volta à data normal do cartão. */
export async function mudarFechamento(contaId: string, mes: string, data: string | null) {
  ok(await supabase.rpc('fin_mudar_fechamento', { p_conta: contaId, p_fatura: `${mes}-01`, p_data: data }))
}

/** Fatura em que entra uma compra, já contando fechamentos alterados. */
export async function faturaPara(c: Cartao, data: string) {
  const alterados = await listarFechamentos()
  return data === hoje() ? faturaAberta(c, data, alterados) : faturaDaCompra(c, data, alterados)
}

/** Edita uma compra. Em compra parcelada, descrição, categoria e observação valem para todas as parcelas. */
export async function editarCompra(
  l: Lancamento,
  m: Pick<Lancamento, 'tipo' | 'descricao' | 'categoria_id' | 'observacao' | 'valor'> & { data_compra: string; fatura: string },
) {
  ok(await supabase.from('fin_lancamentos').update({ ...m, fatura: `${m.fatura}-01` }).eq('id', l.id))
  if (l.parcelamento_id) {
    const { descricao, categoria_id, observacao, data_compra } = m
    ok(await supabase.from('fin_lancamentos').update({ descricao, categoria_id, observacao, data_compra }).eq('parcelamento_id', l.parcelamento_id))
    ok(await supabase.from('fin_parcelamentos').update({ descricao, categoria_id, data_primeira: data_compra }).eq('id', l.parcelamento_id))
  }
}
