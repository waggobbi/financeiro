import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '../../lib/supabase'

export type TipoEmail = 'diario' | 'semanal' | 'mensal' | 'conferir' | 'lancar'

/** O que se configura na tela. As colunas de controle só o banco grava. */
export type ConfigEmail = {
  ativo: boolean
  /** nomes de contas e valores no texto do e-mail */
  detalhes: boolean
  para: string[]
  hora: number
  vencer: boolean
  dias_antes: number[]
  atrasadas: boolean
  receber: boolean
  fatura_fechou: boolean
  limite: boolean
  limite_pct: number
  semanal: boolean
  semanal_dia: number
  mensal: boolean
  mensal_planilha: boolean
  conferir: boolean
  conferir_dia: number
  lancar: boolean
  lancar_dias: number
}

/** De quem sai o e-mail: vale para o hub inteiro e só o administrador vê e muda. */
export type Remetente = { nome: string; usuario: string; dominio: string }
const REMETENTE: Remetente = { nome: 'Hub Pessoal', usuario: 'financeiro', dominio: 'wagnergobbi.com.br' }

const PADRAO: Omit<ConfigEmail, 'para' | 'detalhes'> = {
  ativo: false,
  hora: 7,
  vencer: true,
  dias_antes: [3, 1, 0],
  atrasadas: true,
  receber: true,
  fatura_fechou: true,
  limite: true,
  limite_pct: 80,
  semanal: true,
  semanal_dia: 1,
  mensal: true,
  mensal_planilha: true,
  conferir: true,
  conferir_dia: 1,
  lancar: true,
  lancar_dias: 5,
}

export type Envio = { id: string; tipo: TipoEmail | 'teste'; assunto: string; erro: string | null; created_at: string }

function ok<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

export type DadosEmails = {
  config: ConfigEmail
  envios: Envio[]
  /** o hub já tem remetente e chave */
  pronto: boolean
  /** nulo para quem não administra o hub */
  admin: { remetente: Remetente; salvo: boolean; chaveFinal: string | null } | null
}

export async function carregarEmails(): Promise<DadosEmails> {
  const [sessao, linha, envios, souAdmin, pronto, remetente] = await Promise.all([
    supabase.auth.getSession(),
    supabase.from('fin_email_config').select('*').maybeSingle(),
    supabase.from('fin_email_envios').select('id, tipo, assunto, erro, created_at').order('created_at', { ascending: false }).limit(10),
    supabase.rpc('hub_sou_admin'),
    supabase.rpc('hub_email_pronto'),
    supabase.from('hub_email_remetente').select('nome, usuario, dominio, chave_final').maybeSingle(),
  ])
  const admin = ok(souAdmin) as boolean
  const r = ok(remetente) as (Remetente & { chave_final: string | null }) | null
  const c = ok(linha) as (ConfigEmail & { user_id: string; verificado_em: string | null; limite_avisado: unknown }) | null
  let config: ConfigEmail = { ...PADRAO, detalhes: admin, para: [sessao.data.session?.user.email ?? ''].filter(Boolean) }
  if (c) {
    const { user_id: _u, verificado_em: _v, limite_avisado: _l, ...resto } = c
    config = resto
  }
  return {
    config,
    envios: ok(envios) as Envio[],
    pronto: ok(pronto) as boolean,
    admin: admin ? { remetente: r ? { nome: r.nome, usuario: r.usuario, dominio: r.dominio } : REMETENTE, salvo: r != null, chaveFinal: r?.chave_final ?? null } : null,
  }
}

export async function salvarRemetente(r: Remetente) {
  const mudadas = ok(await supabase.from('hub_email_remetente').update(r).eq('unico', true).select('nome')) as unknown[]
  if (mudadas.length === 0) ok(await supabase.from('hub_email_remetente').insert(r))
}

export async function salvarConfig(c: ConfigEmail) {
  const { data } = await supabase.auth.getSession()
  if (!data.session) throw new Error('Sua sessão terminou. Entre de novo.')
  const mudadas = ok(await supabase.from('fin_email_config').update(c).eq('user_id', data.session.user.id).select('user_id')) as unknown[]
  if (mudadas.length === 0) ok(await supabase.from('fin_email_config').insert(c))
}

export async function salvarChave(chave: string) {
  ok(await supabase.rpc('fin_email_salvar_chave', { p_chave: chave }))
}

/** Envia agora, com os dados de hoje. Devolve false quando não há nada para avisar. */
export async function enviarTeste(tipo: TipoEmail): Promise<boolean> {
  const { data, error } = await supabase.functions.invoke<{ enviado?: boolean }>('emails', { body: { acao: 'teste', tipo } })
  if (error instanceof FunctionsHttpError) {
    const corpo = (await (error.context as Response).json().catch(() => ({}))) as { erro?: string }
    throw new Error(corpo.erro ?? 'Não consegui enviar o teste.')
  }
  if (error) throw new Error('Não consegui falar com o serviço de e-mails. Tente de novo.')
  return data?.enviado === true
}
