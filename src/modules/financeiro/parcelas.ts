import type { Lancamento, Parcelamento } from './types'

export type ResumoParcelamento = {
  p: Parcelamento
  parcelas: Lancamento[]
  pagas: number
  total: number
  falta: number
  /** primeira parcela em aberto; ausente quando está tudo quitado */
  proxima?: Lancamento
}

export function resumirParcelamentos(ps: Parcelamento[], todas: Lancamento[]): ResumoParcelamento[] {
  return ps.map((p) => {
    const parcelas = todas.filter((l) => l.parcelamento_id === p.id)
    const restantes = parcelas.filter((l) => !l.data_pagamento)
    // compra lançada já em andamento (ex.: a partir da 3ª parcela): as anteriores contam como pagas
    const anteriores = p.modo === 'parcelado' && parcelas.length > 0 ? Math.min(...parcelas.map((l) => l.parcela_num ?? 1)) - 1 : 0
    return {
      p,
      parcelas,
      pagas: anteriores + parcelas.length - restantes.length,
      total: anteriores + parcelas.length,
      falta: restantes.reduce((a, l) => a + l.valor - l.valor_pago, 0),
      proxima: restantes[0],
    }
  })
}
