import { supabase } from '../../lib/supabase'
import { COLUNAS_LANC, lerLancamento, type LinhaLanc } from './api'
import type { Lancamento } from './types'

/** Lançamentos que têm alguma etiqueta. O Supabase devolve no máximo 1000 linhas por vez. */
export async function listarEtiquetados(): Promise<Lancamento[]> {
  const todos: Lancamento[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await supabase
      .from('fin_lancamentos').select(COLUNAS_LANC).neq('etiquetas', '{}').order('data_vencimento', { ascending: false }).order('id').range(i, i + 999)
    if (error) throw new Error(error.message)
    todos.push(...(data as LinhaLanc[]).map(lerLancamento))
    if (data.length < 1000) return todos
  }
}

/** Nomes em uso, em ordem alfabética. */
export async function nomesDeEtiquetas(): Promise<string[]> {
  const nomes = new Set<string>()
  for (let i = 0; ; i += 1000) {
    const { data, error } = await supabase.from('fin_lancamentos').select('etiquetas').neq('etiquetas', '{}').order('id').range(i, i + 999)
    if (error) throw new Error(error.message)
    for (const l of data as { etiquetas: string[] }[]) l.etiquetas.forEach((t) => nomes.add(t))
    if (data.length < 1000) return [...nomes].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  }
}

/** Troca o nome em todos os lançamentos; com nulo, apaga a etiqueta e mantém os lançamentos. */
export async function trocarEtiqueta(de: string, para: string | null) {
  const { error } = await supabase.rpc('fin_trocar_etiqueta', { p_de: de, p_para: para })
  if (error) throw new Error(error.message)
}

export const limparNome = (s: string) => s.replace(/[,;]/g, ' ').replace(/\s+/g, ' ').trim()

/** Aproveita a grafia que já existe: "viagem" vira "Viagem" se ela estiver em uso. */
export const comoEmUso = (nome: string, emUso: string[]) => emUso.find((n) => n.toLowerCase() === nome.toLowerCase()) ?? nome
