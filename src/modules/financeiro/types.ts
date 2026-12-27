export type Tipo = 'entrada' | 'saida'

export type Conta = {
  id: string
  nome: string
  tipo: 'corrente' | 'poupanca' | 'carteira' | 'cartao_credito' | 'investimento' | 'outro'
  saldo_inicial: number
  cor: string
  ativo: boolean
  /** só para cartão de crédito */
  limite: number | null
  dia_fechamento: number | null
  dia_vencimento: number | null
}

/** Fatura que fechou em data diferente da normal. */
export type FechamentoAlterado = { conta_id: string; fatura: string; data_fechamento: string }

export type Categoria = { id: string; nome: string; tipo: Tipo; cor: string }

export type Lancamento = {
  id: string
  tipo: Tipo
  descricao: string
  valor: number
  data_vencimento: string
  data_pagamento: string | null
  conta_id: string | null
  categoria_id: string | null
  parcelamento_id: string | null
  parcela_num: number | null
  observacao: string | null
  /** só para compras no cartão: dia da compra, mês da fatura (dia 1º) e conta que pagou */
  data_compra: string | null
  fatura: string | null
  conta_pagamento_id: string | null
}

export type Parcelamento = {
  id: string
  descricao: string
  modo: 'parcelado' | 'recorrente'
  tipo: Tipo
  valor_total: number
  num_parcelas: number
  data_primeira: string
  conta_id: string | null
  categoria_id: string | null
}

export const TIPOS_CONTA: Record<Conta['tipo'], string> = {
  corrente: 'Conta corrente',
  poupanca: 'Poupança',
  carteira: 'Carteira / dinheiro',
  cartao_credito: 'Cartão de crédito',
  investimento: 'Investimento',
  outro: 'Outro',
}

export const CONTA_NOVA: Partial<Conta> = { tipo: 'corrente', cor: '#1d3fbb', ativo: true, saldo_inicial: 0 }
