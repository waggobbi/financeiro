import { supabase } from '../../lib/supabase'
import { buscarGrupo, type Grupo } from '../../lib/grupo'
import { hoje, somaMeses } from '../../lib/format'
import { gerarRecorrentes } from '../financeiro/api'
import { ehCartao } from '../financeiro/faturas'
import type { Conta, DeQuem, Lancamento } from '../financeiro/types'

/** Um gasto dos dois. Conta, categoria e observação não ficam aqui: são só de cada um. */
export type Gasto = {
  id: string
  /** quem pode corrigir */
  lancado_por: string
  pago_por: string
  /** de quem é o gasto inteiro; nulo = metade de cada um */
  responsavel: string | null
  descricao: string
  valor: number
  data_vencimento: string
  /** nula = previsto, fora do acerto */
  data_pagamento: string | null
  conta_casa_id: string | null
  valor_anterior: number | null
  alterado_em: string | null
  apagado_em: string | null
  correcao: string | null
  /** compra compartilhada no cartão de quem pagou; nulo = outro gasto. Entra no acerto em entra_em, não quando a fatura é paga */
  cartao_nome: string | null
  data_compra: string | null
  parcela_num: number | null
  num_parcelas: number | null
  entra_em: string | null
  parte_outro: number | null
  /** conta que chegou por e-mail: linha digitável e Pix copia e cola */
  codigo_barras: string | null
  pix: string | null
  estorno: boolean
  recorrente: boolean
}

/** Compras que um lançou em "cartão de outra pessoa" e oferece ao dono do cartão. */
export type Passagem = { id: string; de: string; conta_id: string; nome: string }
/** Uma compra da passagem; valor é o cheio, e o que não é dividido é todo de quem oferece. */
export type CompraPassada = { descricao: string; valor: number; dividida: boolean; vezes: number; recorrente: boolean; fatura: string }

export type ContaCasa = {
  id: string
  criado_por: string
  descricao: string
  valor: number
  dia: number
  data_inicio: string
  /** de quantos em quantos meses vence */
  intervalo: number
  /** nulo = sem data para acabar */
  parcelas: number | null
  pago_por: string
  responsavel: string | null
}

/** Dinheiro que um passou ao outro. */
export type Acerto = { id: string; de: string; para: string; registrado_por: string; valor: number; data: string; confirmado_em: string | null }

function ok<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

async function todas<T>(tabela: string): Promise<T[]> {
  const linhas: T[] = []
  for (let i = 0; ; i += 1000) {
    const d = ok(await supabase.from(tabela).select('*').order('created_at').order('id').range(i, i + 999)) as T[]
    linhas.push(...d)
    if (d.length < 1000) return linhas
  }
}

export async function carregarNos() {
  const grupo = await buscarGrupo()
  if (!grupo) return { grupo: null, gastos: [], acertos: [], contas: [], passagens: [] }
  await gerarRecorrentes()
  const [gastos, acertos, contas, passagens] = await Promise.all([
    todas<Gasto>('nos_gastos'),
    todas<Acerto>('nos_acertos'),
    supabase.from('nos_contas_casa').select('*').is('encerrada_em', null).order('dia').then(ok),
    listarPassagens(),
  ])
  return {
    grupo,
    gastos: gastos.map((g) => ({ ...g, valor: Number(g.valor), valor_anterior: g.valor_anterior == null ? null : Number(g.valor_anterior), parte_outro: g.parte_outro == null ? null : Number(g.parte_outro) })),
    acertos: acertos.map((a) => ({ ...a, valor: Number(a.valor) })),
    contas: (contas as ContaCasa[])
      // parcelada que já venceu a última sai da lista
      .filter((c) => !c.parcelas || somaMeses(c.data_inicio, c.parcelas - 1).slice(0, 7) >= hoje().slice(0, 7))
      .map((c) => ({ ...c, valor: Number(c.valor) })),
    passagens,
  }
}

const centavos = (v: number) => Math.round(v * 100)
const somar = (vs: number[]) => vs.reduce((a, v) => a + centavos(v), 0) / 100

type Repartido = Pick<Gasto, 'valor' | 'responsavel' | 'pago_por'> & Partial<Pick<Gasto, 'parte_outro' | 'estorno'>>
/** Parte de um membro, igual a nos_parte no banco: o centavo que sobra fica com quem pagou. No cartão, a parte vem pronta. */
export function parte(g: Repartido, membro: string): number {
  if (g.parte_outro != null) return ((g.estorno ? -1 : 1) * (g.pago_por === membro ? centavos(g.valor) - centavos(g.parte_outro) : centavos(g.parte_outro))) / 100
  if (g.responsavel) return g.responsavel === membro ? g.valor : 0
  const maior = Math.round(centavos(g.valor) / 2)
  return (g.pago_por === membro ? maior : centavos(g.valor) - maior) / 100
}

export const deQuem = (responsavel: string | null, g: Grupo): DeQuem => (!responsavel ? 'metade' : responsavel === g.eu.id ? 'eu' : 'outro')

/** Quanto cada coisa muda o que o outro me deve. Negativo = eu devo. */
export const efeito = (g: Gasto, { eu, outro }: Grupo) => (g.pago_por === eu.id ? parte(g, outro.id) : -parte(g, eu.id))
export const efeitoAcerto = (a: Acerto, { eu }: Grupo) => (a.de === eu.id ? a.valor : -a.valor)

/** Dia em que o gasto entra no acerto; nulo = ainda não se sabe. */
export const quando = (g: Gasto) => (g.cartao_nome ? g.entra_em : g.data_pagamento)
const vale = (g: Gasto) => !g.apagado_em && quando(g) != null && (!g.cartao_nome || quando(g)! <= hoje())
/** O que o outro ainda vai me dever pelas parcelas das próximas faturas. Negativo = eu. */
export const aindaVem = (gastos: Gasto[], grupo: Grupo) =>
  somar(gastos.filter((g) => g.cartao_nome && !g.recorrente && !g.apagado_em && g.entra_em! > hoje()).map((g) => efeito(g, grupo)))

export type LinhaConta = { rotulo: string; cheio: number | null; efeito: number }

/** A conta do mês: o que veio de antes, o que entrou e quanto deu. Total positivo = o outro me deve. */
export function contaDoMes(gastos: Gasto[], acertos: Acerto[], grupo: Grupo, mes: string): { linhas: LinhaConta[]; total: number } {
  const { eu, outro } = grupo
  const pagos = gastos.filter((g) => vale(g) && quando(g)!.slice(0, 7) <= mes)
  const pix = acertos.filter((a) => a.data.slice(0, 7) <= mes)
  const antes = [
    ...pagos.filter((g) => quando(g)!.slice(0, 7) < mes).map((g) => efeito(g, grupo)),
    ...pix.filter((a) => a.data.slice(0, 7) < mes).map((a) => efeitoAcerto(a, grupo)),
  ]
  const linhas: LinhaConta[] = [{ rotulo: 'Veio dos meses anteriores', cheio: null, efeito: somar(antes) }]
  for (const [quem, nome] of [[eu, 'você'], [outro, outro.nome]] as const)
    for (const [rotulo, serve] of [
      [quem === eu ? 'Compras no seu cartão' : `Compras no cartão de ${nome}`, (g: Gasto) => g.cartao_nome != null],
      [`Gastos que ${nome} pagou`, (g: Gasto) => !g.cartao_nome && !g.conta_casa_id],
      [`Contas da casa que ${nome} pagou`, (g: Gasto) => g.conta_casa_id != null],
    ] as const) {
      // gasto que é todo de quem pagou só aparece para o outro ver: não muda a conta
      const gs = pagos.filter((g) => quando(g)!.startsWith(mes) && g.pago_por === quem.id && serve(g) && efeito(g, grupo) !== 0)
      linhas.push({ rotulo, cheio: somar(gs.map((g) => (g.estorno ? -g.valor : g.valor))), efeito: somar(gs.map((g) => efeito(g, grupo))) })
    }
  for (const [de, rotulo] of [[eu, `Você passou para ${outro.nome}`], [outro, `${outro.nome} passou para você`]] as const)
    linhas.push({ rotulo, cheio: null, efeito: somar(pix.filter((a) => a.data.startsWith(mes) && a.de === de.id).map((a) => efeitoAcerto(a, grupo))) })
  return { linhas: linhas.filter((l) => l.efeito !== 0), total: somar(linhas.map((l) => l.efeito)) }
}

export const saldoAgora = (gastos: Gasto[], acertos: Acerto[], grupo: Grupo) =>
  somar([...gastos.filter(vale).map((g) => efeito(g, grupo)), ...acertos.map((a) => efeitoAcerto(a, grupo))])

const listarPassagens = async () => ok(await supabase.from('nos_passagens').select('id, de, conta_id, nome').order('created_at')) as Passagem[]

/** O que a tela de Cartões precisa saber do Nós. correcoes: gasto → pedido de correção em aberto. */
export async function carregarNosDosCartoes() {
  const grupo = await buscarGrupo()
  if (!grupo) return { grupo: null, passagens: [], correcoes: {} as Record<string, string> }
  const [passagens, pedidos] = await Promise.all([
    listarPassagens(),
    supabase.from('nos_gastos').select('id, correcao').not('cartao_nome', 'is', null).not('correcao', 'is', null).then(ok),
  ])
  return { grupo, passagens, correcoes: Object.fromEntries((pedidos as { id: string; correcao: string }[]).map((g) => [g.id, g.correcao])) }
}

export type DadosGasto = {
  descricao: string
  valor: number
  data_vencimento: string
  data_pagamento: string | null
  deQuem: DeQuem
  conta_id: string | null
  categoria_id: string | null
  observacao: string | null
  etiquetas: string[]
}

/** Salva o gasto e devolve o id do lançamento que ele criou no meu financeiro (nulo se nada dele é meu). */
export async function salvarGasto(id: string | null, g: DadosGasto): Promise<string | null> {
  const gastoId = ok(
    await supabase.rpc('nos_salvar_gasto', {
      p_id: id,
      p_descricao: g.descricao,
      p_valor: g.valor,
      p_vencimento: g.data_vencimento,
      p_pagamento: g.data_pagamento,
      p_de_quem: g.deQuem,
      p_conta: g.conta_id,
      p_categoria: g.categoria_id,
      p_observacao: g.observacao,
      p_etiquetas: g.etiquetas,
    }),
  ) as string
  return (await meuLado(gastoId)).lancamento?.id ?? null
}

/** O que só eu vejo de um gasto: categoria, observação, etiquetas e a conta de onde saiu. */
export async function meuLado(gastoId: string) {
  const [l, t] = await Promise.all([
    supabase.from('fin_lancamentos').select('id, conta_id, categoria_id, observacao, etiquetas').eq('nos_gasto_id', gastoId).maybeSingle(),
    supabase.from('fin_transferencias').select('origem_id').eq('nos_gasto_id', gastoId).maybeSingle(),
  ])
  if (l.error || t.error) throw new Error((l.error ?? t.error)!.message)
  const lancamento = l.data as Pick<Lancamento, 'id' | 'conta_id' | 'categoria_id' | 'observacao' | 'etiquetas'> | null
  return { lancamento, contaId: lancamento?.conta_id ?? (t.data?.origem_id as string | null | undefined) ?? null }
}
export async function salvarMeuLado(lancamentoId: string, m: Pick<Lancamento, 'categoria_id' | 'observacao' | 'etiquetas'>) {
  ok(await supabase.from('fin_lancamentos').update(m).eq('id', lancamentoId))
}

const chamar = async (f: string, args: Record<string, unknown>) => void ok(await supabase.rpc(f, args))

export const apagarGasto = (id: string) => chamar('nos_apagar_gasto', { p_id: id })
export const pagarGasto = (id: string, valor: number, data: string, contaId: string | null) => chamar('nos_pagar', { p_id: id, p_valor: valor, p_data: data, p_conta: contaId })
export const desfazerPagamentoGasto = (id: string) => chamar('nos_desfazer_pagamento', { p_id: id })
export const pedirCorrecao = (id: string, mensagem: string | null) => chamar('nos_pedir_correcao', { p_id: id, p_mensagem: mensagem })
export const salvarContaCasa = (c: { id: string | null; descricao: string; valor: number; primeiro: string | null; dia: number; euPago: boolean; deQuem: DeQuem; intervalo: number; parcelas: number | null }) =>
  chamar('nos_salvar_conta_casa', { p_id: c.id, p_descricao: c.descricao, p_valor: c.valor, p_primeiro: c.primeiro, p_dia: c.dia, p_eu_pago: c.euPago, p_de_quem: c.deQuem, p_intervalo: c.intervalo, p_parcelas: c.parcelas })
export const quandoVence = (c: ContaCasa) =>
  c.intervalo === 12 ? `Todo ano, em ${String(c.dia).padStart(2, '0')}/${c.data_inicio.slice(5, 7)}` : c.parcelas ? `Todo dia ${c.dia}, ${c.parcelas} parcelas` : `Todo dia ${c.dia}`
export const encerrarContaCasa = (id: string) => chamar('nos_encerrar_conta_casa', { p_id: id })
export const registrarAcerto = (recebi: boolean, valor: number, data: string, contaId: string | null) => chamar('nos_registrar_acerto', { p_recebi: recebi, p_valor: valor, p_data: data, p_conta: contaId })
export const confirmarAcerto = (id: string, contaId: string | null) => chamar('nos_confirmar_acerto', { p_id: id, p_conta: contaId })
export const apagarAcerto = (id: string) => chamar('nos_apagar_acerto', { p_id: id })

/** fora = compras que continuam só minhas. */
export const passarCartao = (contaId: string, fora: string[]) => chamar('nos_passar_cartao', { p_conta: contaId, p_fora: fora })
export const apagarPassagem = (id: string) => chamar('nos_passagem_apagar', { p_id: id })
export const aceitarPassagem = (id: string, contaId: string) => chamar('nos_passagem_aceitar', { p_id: id, p_conta: contaId })
export async function verPassagem(id: string): Promise<CompraPassada[]> {
  return (ok(await supabase.rpc('nos_passagem_ver', { p_id: id })) as CompraPassada[]).map((c) => ({ ...c, valor: Number(c.valor) }))
}

export const contaPadrao = (contas: Conta[]) => contas.find((c) => c.ativo && !ehCartao(c))?.id ?? ''
