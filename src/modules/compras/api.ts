import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'

/** grupo_id nulo = lista só de quem criou */
export type Lista = { id: string; user_id: string; grupo_id: string | null; nome: string }
export type Estado = 'comprar' | 'carrinho' | 'guardado'
export type Item = { id: string; lista_id: string; nome: string; quantidade: string | null; estado: Estado; vezes: number }
export type ItemNovo = { nome: string; quantidade: string | null }

function ok<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

const listarListas = async (): Promise<Lista[]> => ok(await supabase.from('compras_listas').select('id, user_id, grupo_id, nome').order('created_at'))
/** O que ainda falta e o que está no carrinho, em todas as listas. */
const listarAbertos = async (): Promise<Item[]> => ok(await supabase.from('compras_itens').select('*').neq('estado', 'guardado').order('created_at').order('id'))
const listarGuardados = async (lista: string): Promise<Item[]> =>
  ok(await supabase.from('compras_itens').select('*').eq('lista_id', lista).eq('estado', 'guardado').order('vezes', { ascending: false }).order('nome').limit(200))

export async function salvarLista({ id, ...campos }: { id?: string; nome: string; grupo_id: string | null }): Promise<string> {
  if (!id) return (ok(await supabase.from('compras_listas').insert(campos).select('id').single()) as { id: string }).id
  ok(await supabase.from('compras_listas').update(campos).eq('id', id))
  return id
}
export const apagarLista = async (id: string) => void ok(await supabase.from('compras_listas').delete().eq('id', id))

export async function adicionar(lista: string, itens: ItemNovo[]) {
  for (const i of itens) ok(await supabase.rpc('compras_adicionar', { p_lista: lista, p_nome: i.nome, p_quantidade: i.quantidade }))
}
export async function salvarItem(id: string, campos: Partial<Pick<Item, 'nome' | 'quantidade' | 'estado'>>) {
  const { error } = await supabase.from('compras_itens').update(campos).eq('id', id)
  if (error) throw new Error(error.code === '23505' ? 'Já existe um item com esse nome nesta lista.' : error.message)
}
export const apagarItem = async (id: string) => void ok(await supabase.from('compras_itens').delete().eq('id', id))
export const terminarCompra = async (ids: string[]) => void ok(await supabase.rpc('compras_terminar', { p_itens: ids }))

/**
 * Lê "2 kg arroz, leite, 6x ovos" como três itens com quantidade.
 * A vírgula entre números é decimal: "1,5 kg carne" é um item só.
 */
export function lerItens(texto: string): ItemNovo[] {
  return texto
    .split(/\n|;|,(?!\d)|(?<!\d),/)
    .map((t) => t.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((t) => {
      const m = /^(\d{1,5}(?:[.,]\d{1,3})?)\s*(kg|g|l|ml|un|cx|pct|dz|x)?\s+(?:de\s+)?(\S.*)$/i.exec(t)
      const nome = (m ? m[3] : t).slice(0, 80)
      const unidade = m?.[2]?.toLowerCase()
      return { nome: nome.charAt(0).toUpperCase() + nome.slice(1), quantidade: m ? (unidade && unidade !== 'x' ? `${m[1]} ${unidade}` : m[1]) : null }
    })
}

type Dados = { listas: Lista[]; abertos: Item[]; guardados: Item[] }

/**
 * Listas e itens, sempre atualizados com o que a outra pessoa faz. O toque aparece na tela na hora
 * e o banco confirma depois; se falhar, a tela volta ao que está no banco.
 */
export function useCompras(pedida: string | null) {
  const [dados, setDados] = useState<Dados | null>(null)
  const [erroLeitura, setErroLeitura] = useState<string | null>(null)
  const [erroAcao, setErroAcao] = useState<string | null>(null)
  // descarta uma leitura que começou antes de uma mudança feita aqui
  const versao = useRef(0)
  const gravando = useRef(0)

  const carregar = useCallback(async () => {
    const v = ++versao.current
    try {
      const [listas, abertos] = await Promise.all([listarListas(), listarAbertos()])
      const lista = listas.find((l) => l.id === pedida) ?? listas[0]
      const guardados = lista ? await listarGuardados(lista.id) : []
      if (v !== versao.current || gravando.current > 0) return
      setDados({ listas, abertos, guardados })
      setErroLeitura(null)
    } catch (e) {
      if (v === versao.current) setErroLeitura(navigator.onLine ? (e as Error).message : 'Sem internet. A lista pode estar desatualizada.')
    }
  }, [pedida])

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- só muda o estado depois da resposta do banco
    void carregar()
    let espera: ReturnType<typeof setTimeout>
    const logo = () => {
      clearTimeout(espera)
      espera = setTimeout(() => void carregar(), 150)
    }
    const canal = supabase
      .channel(`compras-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'compras_itens' }, logo)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'compras_listas' }, logo)
      // ao conectar ou reconectar, busca o que mudou nesse meio-tempo
      .subscribe((s) => s === 'SUBSCRIBED' && logo())
    const descartar = () => void versao.current++
    // o celular derruba a conexão com a tela apagada
    const voltou = () => document.visibilityState === 'visible' && logo()
    document.addEventListener('visibilitychange', voltou)
    window.addEventListener('online', logo)
    return () => {
      descartar()
      clearTimeout(espera)
      document.removeEventListener('visibilitychange', voltou)
      window.removeEventListener('online', logo)
      void supabase.removeChannel(canal)
    }
  }, [carregar])

  /** Grava e recarrega. `antes` mostra o resultado na tela sem esperar o banco. Devolve se deu certo. */
  const mudar = useCallback(
    async (gravar: () => Promise<unknown>, antes?: (d: Dados) => Dados) => {
      setErroAcao(null)
      versao.current++
      gravando.current++
      let volta: Dados | null = null
      if (antes) setDados((d) => ((volta = d), d && antes(d)))
      let certo = true
      try {
        await gravar()
      } catch (e) {
        certo = false
        setErroAcao(navigator.onLine ? (e as Error).message : 'Sem internet. A mudança não foi salva.')
        // sem internet a releitura também falha, então desfaz aqui
        if (volta && gravando.current === 1) setDados(volta)
      }
      gravando.current--
      if (gravando.current === 0) await carregar()
      return certo
    },
    [carregar],
  )

  return { dados, erro: erroAcao ?? erroLeitura, mudar }
}

/** Muda o estado de itens na tela. */
export const comEstado = (ids: string[], estado: Estado) => (d: Dados): Dados => {
  const todos = [...d.abertos, ...d.guardados].map((i) => (ids.includes(i.id) ? { ...i, estado } : i))
  return { ...d, abertos: todos.filter((i) => i.estado !== 'guardado'), guardados: todos.filter((i) => i.estado === 'guardado') }
}
