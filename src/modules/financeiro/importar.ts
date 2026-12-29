import { deslocaMes, hoje, metade } from '../../lib/format'
import { buscarGrupo, type Grupo } from '../../lib/grupo'
import { supabase } from '../../lib/supabase'
import { COLUNAS_LANC, gerarRecorrentes, lerLancamento, listarCategorias, listarContas, type LinhaLanc } from './api'
import { listarFechamentos } from './cartoes'
import { recorrente, valorCheio } from './faturas'
import { chamar } from './recebidos'
import type { Conta, Lancamento, Tipo } from './types'

export type Forma = 'avista' | 'parcelado' | 'recorrente'
/** Compra dos dois: metade de cada um, ou toda da outra pessoa. Nulo = só minha. */
export type Marca = 'metade' | 'outro' | null

/** Compra lida da fatura. Quem grava a primeira versão é a função "gastos"; depois, são as correções da pessoa. */
export type ItemFatura = {
  id: number
  tipo: Tipo
  descricao: string
  /** valor cheio, como está na fatura; em parcelada, o da parcela */
  valor: number
  data: string | null
  forma: Forma
  parcela: number | null
  parcelas: number | null
  categoria_id: string | null
  marca?: Marca
  /** escolha da pessoa; sem ela, entra tudo o que ainda não foi lançado */
  entra?: boolean
}

export type Importacao = {
  id: string
  estado: 'lendo' | 'pronta' | 'falhou'
  erro: string | null
  arquivo_nome: string
  conta_id: string | null
  /** dia 1º do mês em que a fatura vence */
  fatura: string | null
  lido: { cartao?: string | null; vencimento?: string | null; dia_fechamento?: number | null; limite?: number | null; total?: number | null }
  itens: ItemFatura[]
  created_at: string
}

function ok<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

export async function contarImportacoes() {
  const { count, error } = await supabase.from('fin_importacoes').select('id', { count: 'exact', head: true })
  if (error) throw new Error(error.message)
  return count ?? 0
}

export async function carregarImportar() {
  const [linhas, contas, categorias, alterados, grupo, uso] = await Promise.all([
    supabase.from('fin_importacoes').select('*').order('created_at').then(ok) as Promise<Importacao[]>,
    listarContas(), listarCategorias(), listarFechamentos(), buscarGrupo(),
    supabase.rpc('hub_ia_uso').then(ok) as Promise<{ pronta: boolean }>,
  ])
  const importacoes = linhas.map((i) =>
    // passou do tempo: a função parou no meio da leitura
    i.estado === 'lendo' && Date.now() - Date.parse(i.created_at) > 180_000 ? { ...i, estado: 'falhou' as const, erro: 'A leitura parou no meio. Mande de novo.' } : i)
  return { importacoes, contas, categorias, alterados, grupo, iaPronta: uso.pronta }
}

/** Manda uma fatura para leitura. Devolve o id, para abrir quando ficar pronta. */
export function mandarFatura(arquivos: File[], nome: string, contaId: string | null): Promise<string> {
  const f = new FormData()
  f.append('acao', 'fatura')
  f.append('nome', nome)
  if (contaId) f.append('conta', contaId)
  for (const a of arquivos) f.append('arquivo', a)
  return chamar(f)
}

export const guardarImportacao = async (id: string, m: Partial<Pick<Importacao, 'conta_id' | 'fatura' | 'itens'>>) =>
  void ok(await supabase.from('fin_importacoes').update(m).eq('id', id))
export const descartarImportacao = async (id: string) => void ok(await supabase.from('fin_importacoes').delete().eq('id', id))

/** O que já está no cartão na fatura escolhida e nas vizinhas, onde a compra cai se o hub e o banco fecham em dias diferentes. */
export async function lancadasPerto(contaId: string, mes: string): Promise<Lancamento[]> {
  await gerarRecorrentes()
  const d = ok(
    await supabase.from('fin_lancamentos').select(COLUNAS_LANC).eq('conta_id', contaId)
      .gte('fatura', `${deslocaMes(mes, -1)}-01`).lte('fatura', `${deslocaMes(mes, 1)}-01`).order('data_compra').limit(1000),
  ) as LinhaLanc[]
  return d.map(lerLancamento)
}

const chave = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const mesmoNome = (a: string, b: string) => {
  const [x, y] = [chave(a), chave(b)]
  return x.length > 2 && y.length > 2 && (x.includes(y) || y.includes(x))
}
const dias = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5

/** Compras da fatura que já estão no hub. Cada lançamento responde por uma só: dois cafés iguais no mesmo dia continuam sendo dois. */
export function jaLancadas(itens: ItemFatura[], lancadas: Lancamento[], mes: string): Map<number, Lancamento> {
  const livres = new Set(lancadas)
  const achadas = new Map<number, Lancamento>()
  const procurar = (serve: (i: ItemFatura, l: Lancamento) => boolean) => {
    for (const i of itens) {
      if (achadas.has(i.id)) continue
      const l = [...livres].find((x) => x.tipo === i.tipo && serve(i, x))
      if (!l) continue
      achadas.set(i.id, l)
      livres.delete(l)
    }
  }
  const naFatura = (l: Lancamento) => l.fatura!.startsWith(mes)
  const mesmoValor = (i: ItemFatura, l: Lancamento) => Math.abs(valorCheio(l) - i.valor) < 0.02
  // sem o número da parcela dos dois lados, quem decide é a data
  const mesmaParcela = (i: ItemFatura, l: Lancamento) => (l.parcela_num ?? null) === (i.forma === 'parcelado' ? i.parcela : null)
  // primeiro as que têm também o mesmo nome, para duas de igual valor não trocarem de par
  for (const nome of [true, false]) {
    procurar((i, l) => (!nome || mesmoNome(i.descricao, l.descricao)) && naFatura(l) && mesmoValor(i, l)
      && (recorrente(l) ? nome || i.forma === 'recorrente' : mesmaParcela(i, l) && (i.forma === 'parcelado' || i.data == null || dias(i.data, l.data_compra!) <= 3)))
    procurar((i, l) => (!nome || mesmoNome(i.descricao, l.descricao)) && !naFatura(l) && !recorrente(l) && mesmoValor(i, l)
      && mesmaParcela(i, l) && i.data != null && dias(i.data, l.data_compra!) <= (i.forma === 'parcelado' ? 3 : 1))
  }
  // cobrança recorrente que mudou de preço
  procurar((i, l) => naFatura(l) && recorrente(l) && mesmoNome(i.descricao, l.descricao))
  return achadas
}

/**
 * De quem pode ser uma compra neste cartão. "terceiro": dividida em cartão de outra pessoa, sem o Nós.
 * "nos": a marca de compra compartilhada, que o banco leva para a outra pessoa.
 */
export function podeMarcar(c: Conta | undefined, grupo: Grupo | null): 'terceiro' | 'nos' | null {
  if (!c) return null
  if (c.de_terceiro) return 'terceiro'
  // sem a ligação, o banco apagaria a marca sem avisar
  return grupo && c.nos_cartao_id ? 'nos' : null
}

/** Lança as compras escolhidas, todas ou nenhuma, e tira a importação da lista. */
export async function lancarFatura(id: string, conta: Conta, mes: string, itens: ItemFatura[], marcas: 'terceiro' | 'nos' | null): Promise<number> {
  return ok(
    await supabase.rpc('fin_importar_fatura', {
      p_id: id,
      p_conta: conta.id,
      p_fatura: `${mes}-01`,
      p_itens: itens.map(({ tipo, descricao, valor, data, forma, parcela, parcelas, categoria_id, marca }) => ({
        tipo, descricao, data, forma, parcela, parcelas, categoria_id,
        ...(marcas === 'terceiro' && marca === 'metade' ? { valor: metade(valor), valor_compra: valor } : { valor }),
        nos_de_quem: marcas === 'nos' ? (marca ?? null) : null,
      })),
    }),
  ) as number
}

/** O que impede de lançar este item, ou nulo. */
export function problemaDe(i: ItemFatura): string | null {
  if (!i.descricao.trim()) return 'Informe a descrição.'
  if (!(i.valor > 0)) return 'Informe um valor maior que zero.'
  if (i.data && i.data > hoje()) return 'A data da compra está no futuro.'
  if (i.forma === 'parcelado') {
    if (!i.parcelas || !Number.isInteger(i.parcelas) || i.parcelas < 2 || i.parcelas > 360) return 'Informe o total de parcelas, de 2 a 360.'
    if (!i.parcela || !Number.isInteger(i.parcela) || i.parcela < 1 || i.parcela > i.parcelas) return `Informe qual parcela está nesta fatura, de 1 a ${i.parcelas}.`
  }
  return null
}
