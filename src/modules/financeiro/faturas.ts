import { deslocaMes, iso } from '../../lib/format'
import type { Conta, FechamentoAlterado, Lancamento, PagamentoCartao } from './types'

/*
 * Regras de fatura. As mesmas contas existem no banco (0002_cartoes.sql), que é quem grava;
 * aqui servem para mostrar a fatura antes de salvar. Mês de fatura = "YYYY-MM" do vencimento.
 */

export type Cartao = Conta & { dia_fechamento: number; dia_vencimento: number }

export const ehCartao = (c: Conta) => c.tipo === 'cartao_credito'
export const cartaoConfigurado = (c: Conta): c is Cartao => ehCartao(c) && c.dia_fechamento != null && c.dia_vencimento != null

function diaNoMes(mes: string, dia: number): string {
  const [y, m] = mes.split('-').map(Number)
  return iso(y, m, Math.min(dia, new Date(y, m, 0).getDate()))
}

export const vencimentoDa = (c: Cartao, mes: string) => diaNoMes(mes, c.dia_vencimento)

export const fechamentoNormal = (c: Cartao, mes: string) =>
  diaNoMes(c.dia_fechamento < c.dia_vencimento ? mes : deslocaMes(mes, -1), c.dia_fechamento)

export function fechamentoDa(c: Cartao, mes: string, alterados: FechamentoAlterado[]): string {
  const a = alterados.find((f) => f.conta_id === c.id && f.fatura.startsWith(mes))
  return a?.data_fechamento ?? fechamentoNormal(c, mes)
}

/** Fatura em que cai uma compra: a primeira que fecha no dia da compra ou depois. */
export function faturaDaCompra(c: Cartao, data: string, alterados: FechamentoAlterado[]): string {
  let mes = deslocaMes(data.slice(0, 7), -1)
  while (fechamentoDa(c, mes, alterados) < data) mes = deslocaMes(mes, 1)
  return mes
}

/**
 * Compra antiga lançada só pelo número da parcela. O banco exige uma data, então cada parcela guarda
 * o vencimento da fatura, que cai depois do fechamento: assim ela é reconhecida aqui e não muda de
 * fatura quando o fechamento é antecipado.
 */
export const semDataDeCompra = (l: Lancamento, c: Cartao, alterados: FechamentoAlterado[]) =>
  l.parcela_num != null && l.fatura != null && l.data_compra! > fechamentoDa(c, l.fatura.slice(0, 7), alterados)

/** O valor que aparece na fatura do banco. */
export const valorCheio = (l: Lancamento) => l.valor_compra ?? l.valor

/** cheio = o que vai para o banco, em cartão meu; sem ele, só a minha parte. */
const comSinal = (l: Lancamento, cheio: boolean) => (l.tipo === 'saida' ? 1 : -1) * (cheio ? valorCheio(l) : l.valor)
export const somaFatura = (ls: Lancamento[], cheio = false) => Math.round(ls.reduce((a, l) => a + comSinal(l, cheio), 0) * 100) / 100

/** O que ainda falta pagar, já descontados os pagamentos parciais a donos de outros cartões. */
export const somaFalta = (ls: Lancamento[], cheio = false) =>
  Math.round(ls.filter((l) => !l.data_pagamento).reduce((a, l) => a + comSinal(l, cheio) - l.valor_pago, 0) * 100) / 100

/** Cobrança recorrente que ainda não aconteceu: aparece na fatura, mas não ocupa limite nem conta como dívida futura. */
export const recorrente = (l: Lancamento) => l.assinatura_id != null || l.nos_recorrente
export const aCobrar = (l: Lancamento, hoje: string) => recorrente(l) && l.data_compra! > hoje

/** Quanto se deve ao dono do cartão: até a fatura aberta e nas parcelas seguintes. Negativo = pagou a mais. */
export function dividaCom(c: Conta, aberta: string, compras: Lancamento[], pagamentos: PagamentoCartao[]) {
  // recorrente não tem fim: só conta quando entra na fatura aberta
  const minhas = compras.filter((l) => l.conta_id === c.id && !(l.assinatura_id && l.fatura!.slice(0, 7) > aberta))
  const pago = pagamentos.filter((p) => p.conta_id === c.id).reduce((a, p) => a + p.valor, 0)
  const depois = somaFalta(minhas.filter((l) => l.fatura!.slice(0, 7) > aberta))
  const total = Math.round((somaFatura(minhas) - c.saldo_inicial - pago) * 100) / 100
  return { agora: Math.round((total - depois) * 100) / 100, depois }
}

/** Fatura que está recebendo compras hoje. Se o fechamento foi antecipado para hoje, já é a seguinte. */
export function faturaAberta(c: Cartao, hoje: string, alterados: FechamentoAlterado[]): string {
  const mes = faturaDaCompra(c, hoje, alterados)
  return fechamentoDa(c, mes, alterados) === hoje && fechamentoNormal(c, mes) !== hoje ? deslocaMes(mes, 1) : mes
}

/**
 * Troca as compras de cartão por uma linha por fatura, para telas que mostram o que há a pagar.
 * Com soFalta, o valor da linha é o que resta pagar. Cartão de outra pessoa tem sempre uma linha só
 * por fatura: os pagamentos parciais aparecem em valor_pago. Se for um cartão dos dois, não há o que pagar
 * ao banco: a minha parte está na soma do Nós.
 */
export function agruparFaturas(itens: Lancamento[], contas: Conta[], soFalta = false): Lancamento[] {
  const terceiros = new Set(contas.filter((c) => c.de_terceiro).map((c) => c.id))
  const doNos = new Set(contas.filter((c) => c.de_terceiro && c.nos_cartao_id).map((c) => c.id))
  const grupos = new Map<string, Lancamento[]>()
  const saida: Lancamento[] = []
  for (const l of itens) {
    if (soFalta && l.conta_id && doNos.has(l.conta_id)) continue
    if (l.nos_gasto_id && !l.fatura && soFalta) {
      // quem paga desembolsa o valor cheio; para o outro, não há o que pagar ao banco
      if (l.valor_compra != null) saida.push({ ...l, valor: l.valor_compra, valor_compra: null })
    } else if (!l.fatura) saida.push(l)
    else {
      const k = `fatura:${l.conta_id}:${l.fatura}:${l.data_pagamento && !terceiros.has(l.conta_id!) ? 'paga' : 'aberta'}`
      grupos.set(k, [...(grupos.get(k) ?? []), l])
    }
  }
  for (const [id, ls] of grupos) {
    const cheio = somaFatura(ls, true)
    const total = soFalta ? somaFalta(ls, !terceiros.has(ls[0].conta_id!)) : somaFatura(ls)
    const quitada = ls.every((l) => l.data_pagamento)
    if (total === 0) continue
    saida.push({
      ...ls[0],
      id,
      tipo: total > 0 ? 'saida' : 'entrada',
      valor: Math.abs(total),
      valor_compra: !soFalta && !terceiros.has(ls[0].conta_id!) && cheio !== total ? Math.abs(cheio) : null,
      valor_pago: !soFalta && terceiros.has(ls[0].conta_id!) ? Math.round((somaFatura(ls) - somaFalta(ls)) * 100) / 100 : 0,
      data_pagamento: quitada ? ls.map((l) => l.data_pagamento!).sort().at(-1)! : null,
      descricao: `Fatura ${contas.find((c) => c.id === ls[0].conta_id)?.nome ?? 'do cartão'}`,
      categoria_id: null,
      parcelamento_id: null,
      parcela_num: null,
      assinatura_id: null,
      observacao: null,
      data_compra: null,
      etiquetas: [],
      nos_gasto_id: null,
      nos_de_quem: null,
      nos_espelho: false,
      nos_recorrente: false,
      anexos: 0,
    })
  }
  return saida.sort((a, b) => a.data_vencimento.localeCompare(b.data_vencimento))
}

export const linkFatura = (l: Lancamento) => `/financeiro/cartoes?cartao=${l.conta_id}&fatura=${l.fatura!.slice(0, 7)}`

export const linkGasto = (l: Lancamento) => `/nos?mes=${(l.data_pagamento ?? l.data_vencimento).slice(0, 7)}&gasto=${l.nos_gasto_id}`

export type StatusFatura = 'aberta' | 'futura' | 'fechada' | 'vencida' | 'paga' | 'vazia'

export function statusFatura(c: Cartao, mes: string, itens: Lancamento[], alterados: FechamentoAlterado[], hoje: string): StatusFatura {
  if (itens.length > 0 && itens.every((l) => l.data_pagamento)) return 'paga'
  const atual = faturaAberta(c, hoje, alterados)
  if (mes === atual) return 'aberta'
  if (mes > atual) return 'futura'
  if (itens.length === 0) return 'vazia'
  return vencimentoDa(c, mes) < hoje ? 'vencida' : 'fechada'
}
