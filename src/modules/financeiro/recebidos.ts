import { FunctionsHttpError } from '@supabase/supabase-js'
import { buscarGrupo } from '../../lib/grupo'
import { supabase } from '../../lib/supabase'
import { COLUNAS_LANC, lerLancamento, listarCategorias, listarContas, marcarPago, type LinhaLanc } from './api'
import { BALDE, preparar } from './comprovantes'
import type { Lancamento, Tipo } from './types'

/** Gasto que chegou do iPhone ou do site e ainda não virou lançamento. Quem grava é a função "gastos". */
export type Recebido = {
  id: string
  origem: 'apple_pay' | 'arquivo' | 'texto'
  estado: 'lendo' | 'pronto' | 'falhou' | 'converter'
  erro: string | null
  tipo: Tipo
  descricao: string | null
  valor: number | null
  data: string
  parcelas: number | null
  conta_id: string | null
  categoria_id: string | null
  /** como o cartão aparece na Carteira do iPhone ou no comprovante */
  cartao: string | null
  dividir: boolean
  observacao: string | null
  caminho: string | null
  arquivo_nome: string | null
  created_at: string
  lendo_desde: string | null
}

export type UsoIA = { pronta: boolean; limite: number; leituras: number; custo: number }
export type Atalho = { id: string; nome: string; usado_em: string | null; created_at: string }

function ok<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

const dias = (data: string, n: number) => new Date(Date.parse(data) + n * 864e5).toISOString().slice(0, 10)
const distancia = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5

export const contarRecebidos = async () => {
  const { count, error } = await supabase.from('fin_recebidos').select('id', { count: 'exact', head: true })
  if (error) throw new Error(error.message)
  return count ?? 0
}

export async function carregarConferir() {
  const linhas = ok(await supabase.from('fin_recebidos').select('*').order('created_at', { ascending: false })) as Recebido[]
  const itens = linhas.map((r) => {
    const item = { ...r, valor: r.valor == null ? null : Number(r.valor) }
    // passou do tempo: a função parou no meio da leitura
    const travou = r.estado === 'lendo' && Date.now() - Date.parse(r.lendo_desde ?? r.created_at) > 120_000
    return travou ? { ...item, estado: 'falhou' as const, erro: 'A leitura parou no meio.' } : item
  })
  const [contas, categorias, grupo, perto] = await Promise.all([listarContas(), listarCategorias(), buscarGrupo(), lancadosPerto(itens)])
  return { itens, contas, categorias, grupo, perto }
}

/** Lançamentos com data próxima à dos itens, para avisar quando um gasto parece repetido. */
async function lancadosPerto(itens: Recebido[]): Promise<Lancamento[]> {
  const datas = itens.filter((r) => r.valor != null).map((r) => r.data).sort()
  if (datas.length === 0) return []
  const [de, ate] = [dias(datas[0], -10), dias(datas.at(-1)!, 10)]
  const d = ok(
    await supabase.from('fin_lancamentos').select(COLUNAS_LANC)
      .or(`and(data_compra.gte.${de},data_compra.lte.${ate}),and(data_compra.is.null,data_vencimento.gte.${de},data_vencimento.lte.${ate})`),
  ) as LinhaLanc[]
  return d.map(lerLancamento)
}

export type Parecido = { recebido: Recebido } | { lancado: Lancamento }

/**
 * O mesmo gasto pode chegar duas vezes (Apple Pay e comprovante) ou já estar lançado. Aqui só se avisa:
 * dois cafés iguais no mesmo dia também existem, então quem decide é a pessoa.
 */
export function parecidoCom(r: Recebido, itens: Recebido[], perto: Lancamento[]): Parecido | null {
  if (r.valor == null) return null
  const igual = (a: number, b: number) => Math.abs(a - b) < 0.005
  const lancado = perto.find((l) => {
    if (l.tipo !== r.tipo) return false
    const cheio = l.valor_compra ?? l.valor
    const mesmoValor = igual(cheio, r.valor!) || (r.parcelas != null && l.parcela_num === 1 && Math.abs(cheio - r.valor! / r.parcelas) < 0.02 * r.parcelas)
    // conta a pagar com o mesmo valor: pode ter sido paga antes ou depois do vencimento
    const folga = !l.data_pagamento && !l.fatura ? 10 : 2
    return mesmoValor && [l.data_compra ?? l.data_vencimento, l.data_pagamento].some((d) => d != null && distancia(d, r.data) <= folga)
  })
  if (lancado) return { lancado }
  const i = itens.indexOf(r)
  // o par é avisado uma vez só, no que chegou por último
  const recebido = itens.slice(i + 1).find((o) => o.valor != null && o.tipo === r.tipo && igual(o.valor, r.valor!) && distancia(o.data, r.data) <= 2)
  return recebido ? { recebido } : null
}

/** Conta a pagar que este gasto quita: é minha, está em aberto e não é de cartão nem do Nós. */
export const quita = (l: Lancamento) => !l.data_pagamento && !l.fatura && !l.nos_gasto_id

export async function descartar(r: Recebido) {
  ok(await supabase.from('fin_recebidos').delete().eq('id', r.id))
  if (r.caminho) await supabase.storage.from(BALDE).remove([r.caminho])
}

/** Fica o que tem o arquivo; do outro vem o que faltar, e o cartão que o Apple Pay informou. */
export async function juntar(a: Recebido, b: Recebido) {
  const [fica, sai] = a.caminho || !b.caminho ? [a, b] : [b, a]
  ok(await supabase.rpc('fin_recebido_juntar', { p_fica: fica.id, p_sai: sai.id }))
}

/** O gasto já está no hub: tira da lista e leva o arquivo para o lançamento. */
export async function concluir(r: Recebido, lancamentoId: string | null, contaId: string | null) {
  const sobrou = ok(await supabase.rpc('fin_recebido_lancado', { p_id: r.id, p_lancamento: lancamentoId, p_conta: contaId })) as string | null
  if (sobrou) await supabase.storage.from(BALDE).remove([sobrou])
  else if (r.caminho) void encolher(r.caminho)
}

export async function anexarAo(r: Recebido, l: Lancamento) {
  if (quita(l)) await marcarPago(l.id, r.data)
  await concluir(r, l.id, null)
}

const nomeJpg = (r: Pick<Recebido, 'arquivo_nome'>) => r.arquivo_nome ?? 'Comprovante'

async function trocarPorJpeg(caminho: string, nome: string, minimo: number): Promise<string | null> {
  const blob = ok(await supabase.storage.from(BALDE).download(caminho))
  if (blob.type === 'application/pdf' || blob.size < minimo) return null
  const jpeg = await preparar(new File([blob], nome, { type: blob.type }))
  if (jpeg.size >= blob.size && minimo > 0) return null
  const novo = `${caminho.split('/')[0]}/${crypto.randomUUID()}`
  ok(await supabase.storage.from(BALDE).upload(novo, jpeg, { contentType: jpeg.type }))
  return novo
}

/** O print do iPhone chega inteiro. Depois de lançado, fica uma versão menor. Se falhar, fica o original. */
async function encolher(caminho: string) {
  try {
    const novo = await trocarPorJpeg(caminho, 'comprovante', 400_000)
    if (!novo) return
    const mudou = ok(await supabase.from('fin_comprovantes').update({ caminho: novo }).eq('caminho', caminho).select('id')) as unknown[]
    await supabase.storage.from(BALDE).remove([mudou.length > 0 ? caminho : novo])
  } catch (e) {
    console.error('Reduzir comprovante:', (e as Error).message)
  }
}

/** Chama a função "gastos" com o login de quem está no site. */
export async function chamar(body: FormData | Record<string, unknown>): Promise<string> {
  const { data, error } = await supabase.functions.invoke<{ mensagem: string }>('gastos', { body })
  if (error instanceof FunctionsHttpError) {
    const corpo = (await (error.context as Response).json().catch(() => ({}))) as { erro?: string }
    throw new Error(corpo.erro ?? 'Não consegui receber o gasto.')
  }
  if (error) throw new Error('Não consegui falar com o serviço que recebe os gastos. Tente de novo.')
  return data?.mensagem ?? ''
}

export async function mandarTexto(texto: string) {
  await chamar({ texto })
}
export async function mandarArquivos(arquivos: File[]) {
  const f = new FormData()
  for (const a of arquivos) {
    const blob = await preparar(a)
    f.append('arquivo', new File([blob], a.name, { type: blob.type }))
  }
  await chamar(f)
}
export const lerDeNovo = (r: Recebido) => chamar({ acao: 'ler', id: r.id })
/** Foto do iPhone em HEIC: só o iPhone (e o Mac) sabe abrir. Transforma em JPEG e pede a leitura. */
export async function converter(r: Recebido) {
  const novo = await trocarPorJpeg(r.caminho!, nomeJpg(r), 0)
  await chamar({ acao: 'ler', id: r.id, caminho: novo })
}

export async function carregarAtalhos() {
  const [atalhos, uso, admin] = await Promise.all([
    supabase.from('fin_atalhos').select('id, nome, usado_em, created_at').order('created_at').then(ok) as Promise<Atalho[]>,
    supabase.rpc('hub_ia_uso').then(ok) as Promise<UsoIA>,
    supabase.from('hub_ia').select('limite_mes, chave_final').maybeSingle().then((r) => (r.error ? ok(r) : r.data)) as Promise<{ limite_mes: number; chave_final: string | null } | null>,
  ])
  return { atalhos, uso: { ...uso, custo: Number(uso.custo) }, admin }
}
export const criarAtalho = async (nome: string) => ok(await supabase.rpc('fin_atalho_criar', { p_nome: nome })) as string
export const cancelarAtalho = async (id: string) => void ok(await supabase.from('fin_atalhos').delete().eq('id', id))
export async function salvarChaveIA(chave: string) {
  ok(await supabase.rpc('hub_ia_salvar_chave', { p_chave: chave }))
  await chamar({ acao: 'testar' })
}
export const salvarLimiteIA = async (limite: number) => void ok(await supabase.from('hub_ia').update({ limite_mes: limite }).eq('unico', true))
export const enderecoDaFuncao = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/gastos`
