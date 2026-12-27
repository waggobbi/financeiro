import { useCarregar } from '../modules/financeiro/api'
import { supabase } from './supabase'

/** Pessoa ligada ao grupo. Os registros dos dois apontam para este id, não para o usuário. */
export type Membro = { id: string; nome: string }
export type Grupo = { id: string; eu: Membro; outro: Membro }
export type Convite = { id: string; de_nome: string; para_email: string; meu: boolean }

function ok<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

/** O grupo de quem está no hub, ou nulo se a conta não está ligada à de ninguém. */
export async function buscarGrupo(): Promise<Grupo | null> {
  const [membros, sessao] = await Promise.all([supabase.from('hub_membros').select('id, grupo_id, user_id, nome'), supabase.auth.getSession()])
  const ms = ok(membros) as { id: string; grupo_id: string; user_id: string | null; nome: string }[]
  const eu = ms.find((m) => m.user_id === sessao.data.session?.user.id)
  const outro = ms.find((m) => m !== eu)
  return eu && outro ? { id: eu.grupo_id, eu, outro } : null
}

export async function listarConvites(): Promise<Convite[]> {
  const { data } = await supabase.auth.getSession()
  const cs = ok(await supabase.from('hub_convites').select('id, de_user, de_nome, para_email')) as (Convite & { de_user: string })[]
  return cs.map((c) => ({ ...c, meu: c.de_user === data.session?.user.id }))
}

export const useGrupo = () => useCarregar(async () => ({ grupo: await buscarGrupo() }), [])

export const convidar = async (email: string, nome: string) => void ok(await supabase.rpc('hub_convidar', { p_email: email, p_nome: nome }))
export const apagarConvite = async (id: string) => void ok(await supabase.rpc('hub_apagar_convite', { p_id: id }))
export const aceitarConvite = async (id: string, nome: string) => void ok(await supabase.rpc('hub_aceitar_convite', { p_id: id, p_nome: nome }))
export const encerrarGrupo = async () => void ok(await supabase.rpc('hub_encerrar_grupo'))
