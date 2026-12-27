import type { Cofrinho, MovCofrinho } from './types'

/*
 * Rendimento do cofrinho. Cada depósito é uma aplicação separada (no Itaú, um CDB): rende o CDI de
 * cada dia útil a partir do dia do depósito, e o imposto depende da idade dela. É uma estimativa:
 * o banco arredonda de outro jeito, e um "acerto" traz o saldo de volta para o valor do banco.
 */

/** CDI de um dia útil, em % ao dia, como o Banco Central publica. */
export type TaxaCdi = { data: string; taxa: number }

/** % do rendimento que o IOF leva conforme os dias desde o depósito; do 30º em diante, zero. */
const IOF = [96, 96, 93, 90, 86, 83, 80, 76, 73, 70, 66, 63, 60, 56, 53, 50, 46, 43, 40, 36, 33, 30, 26, 23, 20, 16, 13, 10, 6, 3]

export const aliquotaIR = (dias: number) => (dias <= 180 ? 0.225 : dias <= 360 ? 0.2 : dias <= 720 ? 0.175 : 0.15)

const diasEntre = (de: string, ate: string) => Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000)

type Aplicacao = { data: string; principal: number; bruto: number; semIof: boolean }

function liquidoDe(a: Aplicacao, data: string): number {
  const rendeu = a.bruto - a.principal
  if (rendeu <= 0) return a.bruto
  const dias = diasEntre(a.data, data)
  const iof = a.semIof ? 0 : (IOF[dias] ?? 0) / 100
  return a.principal + rendeu * (1 - iof) * (1 - aliquotaIR(dias))
}

const centavos = (v: number) => Math.round(v * 100) / 100

export type SituacaoCofrinho = {
  /** o que cairia na conta se resgatasse tudo; é o "valor guardado" do app do Itaú */
  liquido: number
  bruto: number
  /** quanto já rendeu desde o começo, sem os impostos, incluindo o que já foi resgatado */
  rendimento: number
}

/** Situação no dia `ate`, com os movimentos até essa data (inclusive) e o CDI dos dias anteriores a ela. */
export function calcularCofrinho(c: Pick<Cofrinho, 'pct_cdi'>, movs: MovCofrinho[], taxas: TaxaCdi[], ate: string): SituacaoCofrinho {
  const cdi = [...taxas].sort((a, b) => a.data.localeCompare(b.data))
  const emOrdem = movs.filter((m) => m.data <= ate).sort((a, b) => a.data.localeCompare(b.data) || a.created_at.localeCompare(b.created_at))
  let aplicacoes: Aplicacao[] = []
  let guardado = 0
  let resgatado = 0
  let i = 0

  const renderAte = (data: string) => {
    for (; i < cdi.length && cdi[i].data < data; i++) {
      const fator = 1 + (cdi[i].taxa / 100) * (c.pct_cdi / 100)
      for (const a of aplicacoes) a.bruto *= fator
    }
  }
  const total = (data: string) => aplicacoes.reduce((s, a) => s + liquidoDe(a, data), 0)

  for (const m of emOrdem) {
    renderAte(m.data)
    if (m.tipo === 'inicial' || m.tipo === 'guardar') {
      // o que já estava lá provavelmente passou dos 30 dias de IOF
      aplicacoes.push({ data: m.data, principal: m.valor, bruto: m.valor, semIof: m.tipo === 'inicial' })
      guardado += m.valor
    } else if (m.tipo === 'resgatar') {
      resgatado += m.valor
      let falta = m.valor
      for (const a of aplicacoes) {
        const liquido = liquidoDe(a, m.data)
        const fica = liquido > falta ? 1 - falta / liquido : 0
        falta = Math.max(0, falta - liquido)
        a.principal *= fica
        a.bruto *= fica
      }
      // sobra de menos de um centavo é só arredondamento
      aplicacoes = aplicacoes.filter((a) => a.bruto >= 0.005)
    } else {
      const antes = total(m.data)
      if (antes > 0) {
        for (const a of aplicacoes) {
          a.principal *= m.valor / antes
          a.bruto *= m.valor / antes
        }
        aplicacoes = aplicacoes.filter((a) => a.bruto > 0)
      } else aplicacoes = [{ data: m.data, principal: m.valor, bruto: m.valor, semIof: true }]
    }
  }
  renderAte(ate)

  const liquido = centavos(total(ate))
  return {
    liquido,
    bruto: centavos(aplicacoes.reduce((s, a) => s + a.bruto, 0)),
    rendimento: centavos(liquido + resgatado - guardado),
  }
}

/** Guardado menos resgatado no mês ("2026-12"). O que já estava lá e os acertos não contam. */
export function guardadoNoMes(movs: MovCofrinho[], mes: string): number {
  return centavos(
    movs.filter((m) => m.data.startsWith(mes)).reduce((s, m) => s + (m.tipo === 'guardar' ? m.valor : m.tipo === 'resgatar' ? -m.valor : 0), 0),
  )
}
