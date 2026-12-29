import { divideParcelas } from '../../lib/format'
import type { Grupo } from '../../lib/grupo'
import { salvarGasto } from '../nos/nos'
import { criarParcelamento, salvarLancamento } from './api'
import { criarAssinatura, criarCompra, faturaPara, repartir } from './cartoes'
import { cartaoConfigurado, ehCartao } from './faturas'
import type { Conta, DeQuem, Tipo } from './types'

export type Repetir = 'nao' | 'parcelado' | 'recorrente'

export type Novo = {
  tipo: Tipo
  descricao: string
  /** valor cheio; em "recorrente", o de cada mês */
  valor: number
  /** vencimento ou, no cartão, dia da compra */
  data: string
  /** fora do cartão: dia em que foi pago; nulo = ainda não */
  pagoEm: string | null
  conta: Conta | undefined
  categoria_id: string | null
  observacao: string | null
  etiquetas: string[]
  repetir: Repetir
  vezes: number
  /** gasto que o outro também vê, e de quem ele é; nulo = só eu vejo */
  dosDois: DeQuem | null
  /** cartão de outra pessoa: metade é minha */
  dividida: boolean
}

/** Lança pelo caminho certo para a conta escolhida. Devolve o id do (primeiro) lançamento; nulo = o gasto é todo do outro. */
export async function lancar(n: Novo): Promise<string | null> {
  const { conta, valor, repetir, vezes, dosDois } = n
  const comum = { tipo: n.tipo, descricao: n.descricao, categoria_id: n.categoria_id, etiquetas: n.etiquetas, observacao: n.observacao }
  if (conta && ehCartao(conta)) {
    if (!cartaoConfigurado(conta)) throw new Error(`Informe o fechamento e o vencimento do ${conta.nome} em Cartões antes de lançar.`)
    // no cartão, compartilhar o que é só meu não muda nada para o outro
    const marca = dosDois === 'eu' ? null : dosDois
    const minha = repartir(valor, marca ?? (n.dividida ? 'metade' : 'eu'))
    if (repetir === 'recorrente') {
      const { tipo: _, ...a } = comum
      return criarAssinatura({ ...a, conta_id: conta.id, valor, dividida: minha.valor_compra != null && minha.valor > 0, nos_de_quem: marca, data_inicio: n.data })
    }
    const partes = (v: number) => (repetir === 'parcelado' ? divideParcelas(v, vezes) : [v])
    return criarCompra({
      ...comum,
      conta_id: conta.id,
      data_compra: n.data,
      nos_de_quem: marca,
      fatura: await faturaPara(conta, n.data),
      valores: partes(minha.valor),
      valoresCompra: minha.valor_compra != null ? partes(valor) : null,
      parcelado: repetir === 'parcelado' ? { total: vezes, primeira: 1, valorTotal: minha.valor || valor } : null,
    })
  }
  const conta_id = conta?.id ?? null
  if (dosDois) return salvarGasto(null, { ...comum, conta_id, valor, data_vencimento: n.data, data_pagamento: n.pagoEm, deQuem: dosDois })
  if (repetir !== 'nao')
    return criarParcelamento({
      ...comum,
      conta_id,
      modo: repetir,
      valor_total: repetir === 'parcelado' ? valor : valor * vezes,
      valor_parcela: repetir === 'recorrente' ? valor : undefined,
      num_parcelas: vezes,
      data_primeira: n.data,
    })
  return salvarLancamento({ ...comum, conta_id, valor, data_vencimento: n.data, data_pagamento: n.pagoEm })
}

/** Dá para dividir um gasto desta conta com o outro? Em cartão de outra pessoa, sim, mesmo sem ninguém ligado. */
export const podeDividir = (conta: Conta, grupo: Grupo | null) => grupo != null || conta.de_terceiro

/** Os campos de "só meu" e "dividido" para lancar(), conforme a conta. */
export const divisaoDe = (conta: Conta, dividido: boolean): Pick<Novo, 'dosDois' | 'dividida'> =>
  conta.de_terceiro ? { dosDois: null, dividida: dividido } : { dosDois: dividido ? 'metade' : null, dividida: false }
