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

export type StatusFatura = 'aberta' | 'futura' | 'fechada' | 'vencida' | 'paga' | 'vazia'

export function statusFatura(c: Cartao, mes: string, itens: Lancamento[], alterados: FechamentoAlterado[], hoje: string): StatusFatura {
  if (itens.length > 0 && itens.every((l) => l.data_pagamento)) return 'paga'
  const atual = faturaDaCompra(c, hoje, alterados)
  if (mes === atual) return 'aberta'
  if (mes > atual) return 'futura'
  if (itens.length === 0) return 'vazia'
  return vencimentoDa(c, mes) < hoje ? 'vencida' : 'fechada'
}
