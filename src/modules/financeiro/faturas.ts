import { deslocaMes, iso } from '../../lib/format'
import type { Conta, FechamentoAlterado, Lancamento } from './types'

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

export const comSinal = (l: Lancamento) => (l.tipo === 'saida' ? l.valor : -l.valor)
export const somaFatura = (ls: Lancamento[]) => Math.round(ls.reduce((a, l) => a + comSinal(l), 0) * 100) / 100

/** Fatura que está recebendo compras hoje. Se o fechamento foi antecipado para hoje, já é a seguinte. */
export function faturaAberta(c: Cartao, hoje: string, alterados: FechamentoAlterado[]): string {
  const mes = faturaDaCompra(c, hoje, alterados)
  return fechamentoDa(c, mes, alterados) === hoje && fechamentoNormal(c, mes) !== hoje ? deslocaMes(mes, 1) : mes
}

/** Troca as compras de cartão por uma linha por fatura, para telas que mostram o que há a pagar. */
export function agruparFaturas(itens: Lancamento[], contas: Conta[]): Lancamento[] {
  const grupos = new Map<string, Lancamento[]>()
  const saida: Lancamento[] = []
  for (const l of itens) {
    if (!l.fatura) saida.push(l)
    else {
      const k = `fatura:${l.conta_id}:${l.fatura}:${l.data_pagamento ? 'paga' : 'aberta'}`
      grupos.set(k, [...(grupos.get(k) ?? []), l])
    }
  }
  for (const [id, ls] of grupos) {
    const total = somaFatura(ls)
    if (total === 0) continue
    saida.push({
      ...ls[0],
      id,
      tipo: total > 0 ? 'saida' : 'entrada',
      valor: Math.abs(total),
      descricao: `Fatura ${contas.find((c) => c.id === ls[0].conta_id)?.nome ?? 'do cartão'}`,
      categoria_id: null,
      parcelamento_id: null,
      parcela_num: null,
      observacao: null,
      data_compra: null,
    })
  }
  return saida.sort((a, b) => a.data_vencimento.localeCompare(b.data_vencimento))
}

export const linkFatura = (l: Lancamento) => `/financeiro/cartoes?cartao=${l.conta_id}&fatura=${l.fatura!.slice(0, 7)}`

export type StatusFatura = 'aberta' | 'futura' | 'fechada' | 'vencida' | 'paga' | 'vazia'

export function statusFatura(c: Cartao, mes: string, itens: Lancamento[], alterados: FechamentoAlterado[], hoje: string): StatusFatura {
  if (itens.length > 0 && itens.every((l) => l.data_pagamento)) return 'paga'
  const atual = faturaAberta(c, hoje, alterados)
  if (mes === atual) return 'aberta'
  if (mes > atual) return 'futura'
  if (itens.length === 0) return 'vazia'
  return vencimentoDa(c, mes) < hoje ? 'vencida' : 'fechada'
}
