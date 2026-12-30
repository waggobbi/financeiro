import { FunctionsHttpError } from '@supabase/supabase-js'
import { buscarGrupo } from '../../lib/grupo'
import { supabase } from '../../lib/supabase'
import { COLUNAS_LANC, lerLancamento, listarCategorias, listarContas, marcarPago, type LinhaLanc } from './api'
import { BALDE, preparar } from './comprovantes'
import { valorDaLinha, type TipoConta } from '../../../supabase/functions/gastos/codigos.ts'
import type { Lancamento, Tipo } from './types'

/** Gasto que chegou do iPhone ou do site e ainda não virou lançamento. Quem grava é a função "gastos". */
export type Recebido = {
  id: string
  origem: 'apple_pay' | 'arquivo' | 'texto' | 'email'
  estado: 'lendo' | 'pronto' | 'falhou' | 'converter'
  erro: string | null
  tipo: Tipo
  descricao: string | null
  valor: number | null
  /** na conta que chegou por e-mail, o vencimento */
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
  /** daqui para baixo, só na conta que chegou por e-mail */
  conta_tipo: TipoConta | null
  codigo_barras: string | null
  pix: string | null
  remetente: string | null
  /** o servidor de e-mail confirmou o remetente; nulo = não soube dizer */
  remetente_ok: boolean | null
  email_texto: string | null
  /** o site já procurou os códigos nas páginas */
  codigos_vistos: boolean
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
  const [contas, categorias, grupo, perto, conhecidos] = await Promise.all([
    listarContas(), listarCategorias(), buscarGrupo(), lancadosPerto(itens),
    supabase.from('fin_remetentes').select('email').then(ok) as Promise<{ email: string }[]>,
  ])
  return { itens, contas, categorias, grupo, perto, conhecidos: conhecidos.map((c) => c.email) }
}

/** Quantos dias o vencimento da conta pode mudar de um mês para o outro. */
const FOLGA_CONTA = 15

/** Lançamentos com data próxima à dos itens, para avisar quando um gasto parece repetido. */
async function lancadosPerto(itens: Recebido[]): Promise<Lancamento[]> {
  const datas = itens.filter((r) => r.valor != null || r.origem === 'email').map((r) => r.data).sort()
  if (datas.length === 0) return []
  const [de, ate] = [dias(datas[0], -FOLGA_CONTA), dias(datas.at(-1)!, FOLGA_CONTA)]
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
  if (r.valor == null || r.origem === 'email') return null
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
  const recebido = itens.slice(i + 1).find((o) => o.valor != null && o.origem !== 'email' && o.tipo === r.tipo && igual(o.valor, r.valor!) && distancia(o.data, r.data) <= 2)
  return recebido ? { recebido } : null
}

/** Conta a pagar que este gasto quita: é minha, está em aberto e não é de cartão nem do Nós. */
export const quita = (l: Lancamento) => !l.data_pagamento && !l.fatura && !l.nos_gasto_id

const NOMES_DE_CONTA: Partial<Record<TipoConta, RegExp>> = {
  luz: /\b(luz|energia|eletrica|elektro|neoenergia|cpfl|enel)\b/, agua: /\b(agua|esgoto|daae|sabesp|saneamento)\b/, gas: /\bgas\b/, internet: /\b(internet|wi-?fi|banda larga|fibra)\b/,
  telefone: /\b(telefone|celular|plano)\b/, condominio: /\bcondominio\b/, aluguel: /\baluguel\b/, imposto: /\b(iptu|ipva|imposto|taxa)\b/,
}
const simples = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** A conta que chegou já está no hub: lançada com o mesmo código, ou prevista para esses dias e ainda sem código. */
export function contaNoHub(r: Recebido, perto: Lancamento[]): { lancada: Lancamento } | { prevista: Lancamento } | null {
  if (r.origem !== 'email' || r.estado !== 'pronto') return null
  const lancada = perto.find((l) => (r.codigo_barras && l.codigo_barras === r.codigo_barras) || (r.pix && l.pix === r.pix))
  if (lancada) return { lancada }
  const nome = r.conta_tipo && NOMES_DE_CONTA[r.conta_tipo]
  const serve = (l: Lancamento) =>
    l.tipo === 'saida' && !l.data_pagamento && !l.fatura && !l.codigo_barras && !l.pix && distancia(l.data_vencimento, r.data) <= FOLGA_CONTA &&
    ((l.conta_tipo != null && l.conta_tipo === r.conta_tipo && r.conta_tipo !== 'outra') || nome?.test(simples(l.descricao)) || simples(l.descricao) === simples(r.descricao ?? ''))
  const prevista = perto.filter(serve).sort((a, b) => distancia(a.data_vencimento, r.data) - distancia(b.data_vencimento, r.data))[0]
  return prevista ? { prevista } : null
}

/** Acerta valor e vencimento da conta prevista e leva para ela o código, o Pix e o arquivo. */
export async function preencherPrevista(r: Recebido, l: Lancamento) {
  const sobrou = ok(await supabase.rpc('fin_recebido_prevista', { p_id: r.id, p_lancamento: l.id })) as string | null
  if (sobrou) await supabase.storage.from(BALDE).remove([sobrou])
}

/** Procura nas páginas o QR code do Pix e o código de barras, que muitas vezes só existem como desenho. */
export async function completarCodigos(r: Recebido, senhas: string[]) {
  const blob = ok(await supabase.storage.from(BALDE).download(r.caminho!))
  const { codigosDoArquivo } = await import('./codigosDoArquivo')
  const lidos = await codigosDoArquivo(blob, senhas)
  // o valor do código tem dígito verificador, então vale mais que o lido pela IA
  const valor = (!r.codigo_barras && lidos.linha && valorDaLinha(lidos.linha)) || r.valor
  ok(await supabase.from('fin_recebidos').update({ pix: r.pix ?? lidos.pix, codigo_barras: r.codigo_barras ?? lidos.linha, valor, codigos_vistos: true }).eq('id', r.id))
}

export async function carregarCaixa() {
  const [caixa, dominio, souAdmin, receber] = await Promise.all([
    supabase.from('fin_caixas').select('endereco, senhas').maybeSingle().then((r) => (r.error ? ok(r) : r.data)) as Promise<{ endereco: string; senhas: string[] } | null>,
    supabase.rpc('hub_receber_dominio').then((r) => (r.error ? ok(r) : r.data)) as Promise<string | null>,
    supabase.rpc('hub_sou_admin').then(ok) as Promise<boolean>,
    supabase.from('hub_receber').select('dominio, chave_final').maybeSingle().then((r) => (r.error ? ok(r) : r.data)) as Promise<{ dominio: string; chave_final: string } | null>,
  ])
  return { caixa, dominio, admin: souAdmin ? { receber } : null }
}
export const senhasDosPdfs = async () => ((await supabase.from('fin_caixas').select('senhas').maybeSingle()).data as { senhas: string[] } | null)?.senhas ?? []
export const criarCaixa = async () => void ok(await supabase.rpc('fin_caixa_criar'))
export async function salvarSenhas(senhas: string[]) {
  const { data } = await supabase.auth.getSession()
  if (!data.session) throw new Error('Sua sessão terminou. Entre de novo.')
  ok(await supabase.from('fin_caixas').update({ senhas }).eq('user_id', data.session.user.id))
}
export const ligarRecebimento = (dominio: string, chaveResend: string) => chamar({ acao: 'ligar_email', dominio, chaveResend })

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
