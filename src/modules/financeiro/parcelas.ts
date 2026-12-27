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
    return {
      p,
      parcelas,
      pagas: parcelas.length - restantes.length,
      total: parcelas.length,
      falta: restantes.reduce((a, l) => a + l.valor, 0),
      proxima: restantes[0],
    }
  })
}
