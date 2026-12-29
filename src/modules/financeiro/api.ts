import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { divideParcelas, hoje, somaMeses } from '../../lib/format'
import type { Categoria, Conta, Lancamento, Parcelamento, Tipo, Transferencia } from './types'

const num = <T extends Record<string, unknown>>(r: T, campos: (keyof T)[]): T => {
  const o = { ...r }
  for (const c of campos) if (o[c] != null) (o as Record<string, unknown>)[c as string] = Number(o[c])
  return o
}

function ok<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

export async function listarContas(): Promise<Conta[]> {
  const d = ok(await supabase.from('fin_contas').select('*').order('nome'))
  return d.map((c: Conta) => num(c, ['saldo_inicial', 'limite']))
}

export async function listarSaldos(): Promise<Record<string, number>> {
  const d = ok(await supabase.from('fin_saldos').select('conta_id, saldo'))
  return Object.fromEntries(d.map((s: { conta_id: string; saldo: number }) => [s.conta_id, Number(s.saldo)]))
}

/** Devolve o id da conta salva. */
export async function salvarConta(c: Partial<Conta>): Promise<string> {
  if (!c.id) return (ok(await supabase.from('fin_contas').insert(c).select('id').single()) as { id: string }).id
  ok(await supabase.from('fin_contas').update(c).eq('id', c.id))
  return c.id
}
export async function excluirConta(id: string) {
  ok(await supabase.from('fin_contas').delete().eq('id', id))
}

const CATEGORIAS_PADRAO: [string, Tipo, string][] = [
  ['Salário', 'entrada', '#16a34a'], ['Freelas / extras', 'entrada', '#22c55e'], ['Rendimentos', 'entrada', '#0d9488'], ['Outras entradas', 'entrada', '#65a30d'],
  ['Moradia', 'saida', '#7c3aed'], ['Contas da casa', 'saida', '#6366f1'], ['Mercado', 'saida', '#f97316'], ['Alimentação fora', 'saida', '#fb923c'],
  ['Transporte', 'saida', '#0ea5e9'], ['Saúde', 'saida', '#ef4444'], ['Educação', 'saida', '#eab308'], ['Lazer', 'saida', '#ec4899'],
  ['Assinaturas', 'saida', '#8b5cf6'], ['Compras', 'saida', '#f43f5e'], ['Impostos e taxas', 'saida', '#64748b'], ['Outras saídas', 'saida', '#94a3b8'],
]

export async function listarCategorias(): Promise<Categoria[]> {
  let d = ok(await supabase.from('fin_categorias').select('*').order('nome'))
  if (d.length === 0) {
    // upsert ignorando duplicadas: duas abas (ou o StrictMode) podem tentar semear ao mesmo tempo
    ok(
      await supabase
        .from('fin_categorias')
        .upsert(CATEGORIAS_PADRAO.map(([nome, tipo, cor]) => ({ nome, tipo, cor })), { onConflict: 'user_id,tipo,nome', ignoreDuplicates: true }),
    )
    d = ok(await supabase.from('fin_categorias').select('*').order('nome'))
  }
  return d
}
export async function salvarCategoria(c: Partial<Categoria>) {
  if (c.id) ok(await supabase.from('fin_categorias').update(c).eq('id', c.id))
  else ok(await supabase.from('fin_categorias').insert(c))
}
export async function excluirCategoria(id: string) {
  ok(await supabase.from('fin_categorias').delete().eq('id', id))
}

/** Colunas de um lançamento, mais a contagem de comprovantes. Leia as linhas com lerLancamento. */
export const COLUNAS_LANC = '*, fin_comprovantes(count)'
export type LinhaLanc = Lancamento & { fin_comprovantes: { count: number }[] }
export function lerLancamento({ fin_comprovantes, ...l }: LinhaLanc): Lancamento {
  return { ...num(l as Lancamento, ['valor', 'valor_compra', 'valor_pago']), anexos: fin_comprovantes[0]?.count ?? 0 }
}

export type FiltroLanc = { de?: string; ate?: string; pendentes?: boolean; tipo?: Tipo; parcelamentoId?: string }

let geradas: string | null = null
/**
 * Completa os meses que faltam das compras recorrentes, uma vez por dia. O banco lança 12 meses
 * à frente, então uma falha aqui não atrapalha a tela: tenta de novo na próxima carga.
 */
export async function gerarRecorrentes() {
  if (geradas === hoje()) return
  geradas = hoje()
  const [{ error: fin }, { error: nos }] = await Promise.all([supabase.rpc('fin_gerar_assinaturas'), supabase.rpc('nos_gerar')])
  const error = fin ?? nos
  if (error) {
    geradas = null
    console.error('Compras recorrentes:', error.message)
  }
}

export async function listarLancamentos(f: FiltroLanc = {}): Promise<Lancamento[]> {
  await gerarRecorrentes()
  let q = supabase.from('fin_lancamentos').select(COLUNAS_LANC)
  if (f.de) q = q.gte('data_vencimento', f.de)
  if (f.ate) q = q.lte('data_vencimento', f.ate)
  if (f.pendentes) q = q.is('data_pagamento', null)
  if (f.tipo) q = q.eq('tipo', f.tipo)
  if (f.parcelamentoId) q = q.eq('parcelamento_id', f.parcelamentoId)
  return (ok(await q.order('data_vencimento').order('created_at')) as LinhaLanc[]).map(lerLancamento)
}

/** Devolve o id do lançamento salvo. */
export async function salvarLancamento(l: Partial<Lancamento>): Promise<string> {
  if (!l.id) return (ok(await supabase.from('fin_lancamentos').insert(l).select('id').single()) as { id: string }).id
  ok(await supabase.from('fin_lancamentos').update(l).eq('id', l.id))
  return l.id
}
export async function excluirLancamento(id: string) {
  ok(await supabase.from('fin_lancamentos').delete().eq('id', id))
}
export async function marcarPago(id: string, data: string | null) {
  ok(await supabase.from('fin_lancamentos').update({ data_pagamento: data }).eq('id', id))
}

/** Cria um parcelamento (valor dividido) ou recorrência (valor repetido) e gera os lançamentos. Devolve o id do primeiro. */
export async function criarParcelamento(p: Omit<Parcelamento, 'id'> & { valor_parcela?: number; valor_compra?: number | null; observacao?: string | null; etiquetas?: string[] }): Promise<string> {
  const { valor_parcela, valor_compra, observacao, etiquetas, ...cab } = p
  const valores =
    p.modo === 'parcelado'
      ? divideParcelas(p.valor_total, p.num_parcelas)
      : Array.from({ length: p.num_parcelas }, () => valor_parcela ?? p.valor_total / p.num_parcelas)
  const total = Math.round(valores.reduce((a, b) => a + b, 0) * 100) / 100
  const criado = ok(await supabase.from('fin_parcelamentos').insert({ ...cab, valor_total: total }).select('id').single()) as { id: string }
  const linhas = valores.map((valor, i) => ({
    tipo: p.tipo,
    descricao: p.descricao,
    valor,
    valor_compra: valor_compra ?? null,
    data_vencimento: somaMeses(p.data_primeira, i),
    conta_id: p.conta_id,
    categoria_id: p.categoria_id,
    parcelamento_id: criado.id,
    parcela_num: i + 1,
    observacao: observacao ?? null,
    etiquetas: etiquetas ?? [],
  }))
  const res = await supabase.from('fin_lancamentos').insert(linhas).select('id, parcela_num')
  if (res.error) {
    await supabase.from('fin_parcelamentos').delete().eq('id', criado.id)
    throw new Error(res.error.message)
  }
  return res.data.find((l) => l.parcela_num === 1)!.id
}

export async function listarParcelamentos(): Promise<Parcelamento[]> {
  const d = ok(await supabase.from('fin_parcelamentos').select('*').order('data_primeira', { ascending: false }))
  return d.map((p: Parcelamento) => num(p, ['valor_total']))
}
export async function excluirParcelamento(id: string) {
  ok(await supabase.from('fin_parcelamentos').delete().eq('id', id))
}
/** Remove só as parcelas ainda não pagas (ex.: cancelou uma assinatura). */
export async function encerrarParcelamento(id: string) {
  ok(await supabase.from('fin_lancamentos').delete().eq('parcelamento_id', id).is('data_pagamento', null))
}

const MUDOU = 'financeiro:mudou'
/** Avisa as telas abertas que os dados mudaram fora delas (ex.: botão do cabeçalho). */
export const avisarMudanca = () => window.dispatchEvent(new Event(MUDOU))

/** Hook simples de carregamento com recarga manual. */
export function useCarregar<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [dados, setDados] = useState<T | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [versao, setVersao] = useState(0)
  const recarregar = useCallback(() => setVersao((v) => v + 1), [])
  useEffect(() => {
    window.addEventListener(MUDOU, recarregar)
    return () => window.removeEventListener(MUDOU, recarregar)
  }, [recarregar])
  useEffect(() => {
    let vivo = true
    fn().then(
      (d) => vivo && (setDados(d), setErro(null)),
      (e: Error) => vivo && setErro(e.message),
    )
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, versao])
  return { dados, erro, recarregar }
}

/** Contas + categorias, usadas em quase todas as telas. */
export function useCadastros() {
  return useCarregar(async () => {
    const [contas, categorias] = await Promise.all([listarContas(), listarCategorias()])
    return { contas, categorias }
  }, [])
}

export async function listarTodasParcelas(): Promise<Lancamento[]> {
  const d = ok(await supabase.from('fin_lancamentos').select(COLUNAS_LANC).not('parcelamento_id', 'is', null).order('data_vencimento'))
  return (d as LinhaLanc[]).map(lerLancamento)
}

export async function listarTransferencias(): Promise<Transferencia[]> {
  const todas: Transferencia[] = []
  for (let i = 0; ; i += 1000) {
    const d = ok(
      await supabase.from('fin_transferencias').select('*').order('data', { ascending: false }).order('created_at', { ascending: false }).order('id').range(i, i + 999),
    ) as Transferencia[]
    todas.push(...d.map((t) => ({ ...t, valor: Number(t.valor) })))
    if (d.length < 1000) return todas
  }
}
export async function salvarTransferencia(t: Omit<Transferencia, 'id' | 'nos_gasto_id' | 'nos_acerto_id'> & { id?: string }) {
  if (t.id) ok(await supabase.from('fin_transferencias').update(t).eq('id', t.id))
  else ok(await supabase.from('fin_transferencias').insert(t))
}
export async function excluirTransferencia(id: string) {
  ok(await supabase.from('fin_transferencias').delete().eq('id', id))
}
