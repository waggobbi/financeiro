import { dataBR, hoje } from '../../lib/format'
import { supabase } from '../../lib/supabase'
import { useCarregar } from './api'
import { calcularCofrinho, type SituacaoCofrinho, type TaxaCdi } from './cofrinho'
import type { Cofrinho, MovCofrinho } from './types'

function ok<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

async function listarCofrinhos(): Promise<Cofrinho[]> {
  const d = ok(await supabase.from('fin_cofrinhos').select('id, nome, pct_cdi').order('created_at')) as Cofrinho[]
  return d.map((c) => ({ ...c, pct_cdi: Number(c.pct_cdi) }))
}

async function listarMovs(): Promise<MovCofrinho[]> {
  const todos: MovCofrinho[] = []
  for (let i = 0; ; i += 1000) {
    const d = ok(
      await supabase.from('fin_cofrinho_movs').select('*').order('data', { ascending: false }).order('created_at', { ascending: false }).order('id').range(i, i + 999),
    ) as MovCofrinho[]
    todos.push(...d.map((m) => ({ ...m, valor: Number(m.valor) })))
    if (d.length < 1000) return todos
  }
}

export async function salvarMov(m: Omit<MovCofrinho, 'id' | 'created_at'> & { id?: string }) {
  if (m.id) ok(await supabase.from('fin_cofrinho_movs').update(m).eq('id', m.id))
  else ok(await supabase.from('fin_cofrinho_movs').insert(m))
}
export async function excluirMov(id: string) {
  ok(await supabase.from('fin_cofrinho_movs').delete().eq('id', id))
}

export async function salvarCofrinho(c: Omit<Cofrinho, 'id'> & { id?: string }): Promise<string> {
  if (!c.id) return (ok(await supabase.from('fin_cofrinhos').insert(c).select('id').single()) as { id: string }).id
  ok(await supabase.from('fin_cofrinhos').update(c).eq('id', c.id))
  return c.id
}
export async function excluirCofrinho(id: string) {
  ok(await supabase.from('fin_cofrinhos').delete().eq('id', id))
}

const GUARDADO = 'financeiro:cdi'
let buscadas: { desde: string; dia: string; taxas: TaxaCdi[] } | null = null

/**
 * CDI diário do Banco Central (série 12 do SGS), desde uma data. A de um dia útil sai no dia seguinte.
 * Sem resposta, usa o que ficou guardado no navegador e avisa com falhou = true.
 */
async function buscarCdi(desde: string): Promise<{ taxas: TaxaCdi[]; falhou: boolean }> {
  const dia = hoje()
  if (buscadas && buscadas.dia === dia && buscadas.desde <= desde) return { taxas: buscadas.taxas, falhou: false }
  try {
    const r = await fetch(
      `https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados?formato=json&dataInicial=${dataBR(desde)}&dataFinal=${dataBR(dia)}`,
      { signal: AbortSignal.timeout(10_000) },
    )
    // 404 = nenhum dia útil publicado no período
    if (!r.ok && r.status !== 404) throw new Error(`Banco Central respondeu ${r.status}`)
    const linhas = r.ok ? ((await r.json()) as { data: string; valor: string }[]) : []
    const taxas = linhas.map((l) => ({ data: l.data.split('/').reverse().join('-'), taxa: Number(l.valor) }))
    buscadas = { desde, dia, taxas }
    localStorage.setItem(GUARDADO, JSON.stringify(taxas))
    return { taxas, falhou: false }
  } catch (e) {
    console.error('CDI:', (e as Error).message)
    try {
      return { taxas: JSON.parse(localStorage.getItem(GUARDADO) ?? '[]') as TaxaCdi[], falhou: true }
    } catch {
      return { taxas: [], falhou: true }
    }
  }
}

export type CofrinhoCalculado = Cofrinho & SituacaoCofrinho & { movs: MovCofrinho[] }

/** Cofrinhos com saldo e rendimento de hoje, mais o CDI usado na conta. */
export function useCofrinhos() {
  return useCarregar(async () => {
    const [cofrinhos, movs] = await Promise.all([listarCofrinhos(), listarMovs()])
    const { taxas, falhou } = movs.length > 0 ? await buscarCdi(movs.at(-1)!.data) : { taxas: [], falhou: false }
    const h = hoje()
    return {
      cofrinhos: cofrinhos.map((c): CofrinhoCalculado => {
        const meus = movs.filter((m) => m.cofrinho_id === c.id)
        return { ...c, movs: meus, ...calcularCofrinho(c, meus, taxas, h) }
      }),
      movs,
      taxas,
      falhou,
    }
  }, [])
}
