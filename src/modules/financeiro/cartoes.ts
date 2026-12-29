import { deslocaMes, hoje, metade, somaMeses } from '../../lib/format'
import { supabase } from '../../lib/supabase'
import { COLUNAS_LANC, gerarRecorrentes, lerLancamento, type LinhaLanc } from './api'
import { faturaAberta, faturaDaCompra, type Cartao } from './faturas'
import type { Assinatura, DeQuem, FechamentoAlterado, Lancamento, Marca, PagamentoCartao, Tipo } from './types'

function ok<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

export async function listarFechamentos(): Promise<FechamentoAlterado[]> {
  return ok(await supabase.from('fin_faturas').select('conta_id, fatura, data_fechamento'))
}

/** Compras de todos os cartões. O Supabase devolve no máximo 1000 linhas por vez, então busca em páginas. */
export async function listarComprasCartao(): Promise<Lancamento[]> {
  await gerarRecorrentes()
  const todas: Lancamento[] = []
  for (let i = 0; ; i += 1000) {
    const d = ok(
      await supabase.from('fin_lancamentos').select(COLUNAS_LANC).not('fatura', 'is', null).order('data_compra').order('created_at').order('id').range(i, i + 999),
    ) as LinhaLanc[]
    todas.push(...d.map(lerLancamento))
    if (d.length < 1000) return todas
  }
}

/** Minha parte e, quando ela não é tudo, o valor cheio. */
export const repartir = (cheio: number, deQuem: DeQuem) =>
  deQuem === 'eu' ? { valor: cheio, valor_compra: null } : { valor: deQuem === 'outro' ? 0 : metade(cheio), valor_compra: cheio }

export type NovaCompra = {
  conta_id: string
  tipo: Tipo
  descricao: string
  categoria_id: string | null
  observacao: string | null
  etiquetas: string[]
  data_compra: string
  /** quando a data da compra não é conhecida: o vencimento de cada parcela (ver semDataDeCompra) */
  vencimentos?: string[]
  /** mês da fatura em que entra a primeira parcela lançada */
  fatura: string
  /** compra compartilhada; nulo = só eu vejo */
  nos_de_quem: Marca | null
  /** valor de cada parcela lançada; uma só = à vista */
  valores: number[]
  /** valor cheio de cada parcela, quando a minha parte não é tudo */
  valoresCompra: number[] | null
  /** quando parcelado: total de parcelas da compra e número da primeira lançada (3 = começa em 3/10) */
  parcelado: { total: number; primeira: number; valorTotal: number } | null
}

/** Devolve o id do primeiro lançamento criado. */
export async function criarCompra(c: NovaCompra): Promise<string> {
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
          data_primeira: c.vencimentos ? somaMeses(c.vencimentos[0], 1 - c.parcelado.primeira) : c.data_compra,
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
      valor_compra: c.valoresCompra?.[i] ?? null,
      data_compra: c.vencimentos?.[i] ?? c.data_compra,
      data_vencimento: c.data_compra, // o banco troca pelo vencimento da fatura
      fatura: `${deslocaMes(c.fatura, i)}-01`,
      conta_id: c.conta_id,
      categoria_id: c.categoria_id,
      observacao: c.observacao,
      etiquetas: c.etiquetas,
      nos_de_quem: c.nos_de_quem,
      parcelamento_id,
      parcela_num: c.parcelado ? c.parcelado.primeira + i : null,
    })),
  ).select('id, fatura').order('fatura')
  if (res.error) {
    if (parcelamento_id) await supabase.from('fin_parcelamentos').delete().eq('id', parcelamento_id)
    throw new Error(res.error.message)
  }
  return res.data[0].id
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

/** Edita uma compra. Em compra parcelada, descrição, categoria, observação, etiquetas e data (se conhecida) valem para todas as parcelas. */
export async function editarCompra(
  l: Lancamento,
  m: Pick<Lancamento, 'tipo' | 'descricao' | 'categoria_id' | 'observacao' | 'etiquetas' | 'valor' | 'valor_compra' | 'nos_de_quem'> & { data_compra: string; fatura: string },
  semData: boolean,
) {
  // mudou o valor: precisa conferir de novo
  const conferido = l.conferido && (m.valor_compra ?? m.valor) === (l.valor_compra ?? l.valor)
  ok(await supabase.from('fin_lancamentos').update({ ...m, conferido, fatura: `${m.fatura}-01` }).eq('id', l.id))
  if (l.parcelamento_id) {
    const { descricao, categoria_id, observacao, etiquetas } = m
    ok(await supabase.from('fin_lancamentos').update({ descricao, categoria_id, observacao, etiquetas, ...(semData ? {} : { data_compra: m.data_compra }) }).eq('parcelamento_id', l.parcelamento_id))
    ok(await supabase.from('fin_parcelamentos').update({ descricao, categoria_id, ...(semData ? {} : { data_primeira: m.data_compra }) }).eq('id', l.parcelamento_id))
    const antes = l.nos_de_quem ?? (l.valor_compra != null ? 'metade' : 'eu')
    const deQuem = m.nos_de_quem ?? (m.valor_compra != null ? 'metade' : 'eu')
    if (deQuem !== antes || m.nos_de_quem !== l.nos_de_quem) await repartirParcelas(l.parcelamento_id, deQuem, m.nos_de_quem)
  }
}

/** Muda de quem é a compra em todas as parcelas dela. */
async function repartirParcelas(parcelamentoId: string, deQuem: DeQuem, nos: Marca | null) {
  const parcelas = ok(
    await supabase.from('fin_lancamentos').select('id, valor, valor_compra').eq('parcelamento_id', parcelamentoId),
  ) as Pick<Lancamento, 'id' | 'valor' | 'valor_compra'>[]
  let total = 0
  for (const p of parcelas) {
    const cheio = Number(p.valor_compra ?? p.valor)
    const parte = repartir(cheio, deQuem)
    total += parte.valor || cheio
    ok(await supabase.from('fin_lancamentos').update({ ...parte, nos_de_quem: nos }).eq('id', p.id))
  }
  // compra já em andamento só tem as parcelas que faltam; o total é o da compra inteira
  const { num_parcelas } = ok(await supabase.from('fin_parcelamentos').select('num_parcelas').eq('id', parcelamentoId).single()) as { num_parcelas: number }
  ok(await supabase.from('fin_parcelamentos').update({ valor_total: Math.round((total / parcelas.length) * num_parcelas * 100) / 100 }).eq('id', parcelamentoId))
}

/** Marca ou desmarca a compra como conferida com a fatura do banco. */
export async function marcarConferida(id: string, conferido: boolean) {
  ok(await supabase.from('fin_lancamentos').update({ conferido }).eq('id', id))
}

/** Compras recorrentes em vigor. */
export async function listarAssinaturas(): Promise<Assinatura[]> {
  const d = ok(await supabase.from('fin_assinaturas').select('*').is('cancelada_em', null).order('dia').order('descricao')) as Assinatura[]
  return d.map((a) => ({ ...a, valor: Number(a.valor) }))
}

/** O banco lança as cobranças assim que a compra recorrente é criada. Devolve o id da primeira. */
export async function criarAssinatura(a: Omit<Assinatura, 'id' | 'dia'>): Promise<string> {
  const { id } = ok(await supabase.from('fin_assinaturas').insert({ ...a, dia: Number(a.data_inicio.slice(8)) }).select('id').single()) as { id: string }
  const primeira = ok(await supabase.from('fin_lancamentos').select('id').eq('assinatura_id', id).order('competencia').limit(1).single()) as { id: string }
  return primeira.id
}

/** Muda a compra recorrente e as cobranças a partir da data; as anteriores ficam como estão. */
export async function mudarAssinatura(id: string, desde: string, a: Pick<Assinatura, 'descricao' | 'valor' | 'dividida' | 'categoria_id' | 'observacao' | 'dia' | 'etiquetas' | 'nos_de_quem'>) {
  ok(
    await supabase.rpc('fin_mudar_assinatura', {
      p_id: id,
      p_desde: desde,
      p_descricao: a.descricao,
      p_valor: a.valor,
      p_dividida: a.dividida,
      p_categoria: a.categoria_id,
      p_observacao: a.observacao,
      p_dia: a.dia,
    }),
  )
  ok(await supabase.from('fin_assinaturas').update({ etiquetas: a.etiquetas, nos_de_quem: a.nos_de_quem }).eq('id', id))
  ok(await supabase.from('fin_lancamentos').update({ etiquetas: a.etiquetas, nos_de_quem: a.nos_de_quem }).eq('assinatura_id', id).gte('data_compra', desde))
}

/** Apaga as cobranças a partir da data e para de lançar. */
export async function cancelarAssinatura(id: string, desde: string) {
  ok(await supabase.rpc('fin_cancelar_assinatura', { p_id: id, p_desde: desde }))
}

export async function listarPagamentos(): Promise<PagamentoCartao[]> {
  const todos: PagamentoCartao[] = []
  for (let i = 0; ; i += 1000) {
    const d = ok(
      await supabase.from('fin_pagamentos_cartao').select('*').order('data', { ascending: false }).order('created_at', { ascending: false }).order('id').range(i, i + 999),
    ) as PagamentoCartao[]
    todos.push(...d.map((p) => ({ ...p, valor: Number(p.valor) })))
    if (d.length < 1000) return todos
  }
}
export async function salvarPagamento(p: Omit<PagamentoCartao, 'id'> & { id?: string }) {
  if (p.id) ok(await supabase.from('fin_pagamentos_cartao').update(p).eq('id', p.id))
  else ok(await supabase.from('fin_pagamentos_cartao').insert(p))
}
export async function excluirPagamento(id: string) {
  ok(await supabase.from('fin_pagamentos_cartao').delete().eq('id', id))
}
