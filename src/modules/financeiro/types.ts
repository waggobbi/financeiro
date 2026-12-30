import type { TipoConta } from '../../../supabase/functions/gastos/codigos.ts'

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
  /** cartão de outra pessoa: o saldo_inicial negativo é o que já se devia a ela */
  de_terceiro: boolean
}

/** Dinheiro pago ao dono de um cartão de outra pessoa. Abate a dívida; não é um gasto novo. */
export type PagamentoCartao = {
  id: string
  conta_id: string | null
  valor: number
  data: string
  conta_pagamento_id: string | null
  observacao: string | null
}

/** Fatura que fechou em data diferente da normal. */
export type FechamentoAlterado = { conta_id: string; fatura: string; data_fechamento: string }

export type Categoria = { id: string; nome: string; tipo: Tipo; cor: string }

/** De quem é a compra, do ponto de vista de quem olha. */
export type DeQuem = 'metade' | 'eu' | 'outro'
/** Marca de compra compartilhada no cartão: dividida ou toda do outro. */
export type Marca = Exclude<DeQuem, 'eu'>

export type Lancamento = {
  id: string
  tipo: Tipo
  descricao: string
  /** só a sua parte, quando a compra é dividida */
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
  /** valor cheio da compra dividida; nulo = compra só sua */
  valor_compra: number | null
  /** em cartão de outra pessoa: quanto os pagamentos já cobriram (calculado no banco) */
  valor_pago: number
  /** já conferida com a fatura do banco */
  conferido: boolean
  /** cobrança de uma compra recorrente */
  assinatura_id: string | null
  etiquetas: string[]
  /** veio do Nós: valor é a minha parte, e valor_compra só existe se sou eu quem paga */
  nos_gasto_id: string | null
  /** compra compartilhada; nulo = só eu vejo. A minha parte pode ser zero, e aí valor_compra tem o valor cheio */
  nos_de_quem: Marca | null
  /** minha parte em uma compra que o outro lançou no cartão dele: só ele corrige */
  nos_espelho: boolean
  /** só no que o outro lançou: total de parcelas e se é cobrança recorrente */
  nos_parcelas: number | null
  nos_recorrente: boolean
  /** conta que chegou por e-mail: o serviço, a linha digitável (só números) e o Pix copia e cola */
  conta_tipo: TipoConta | null
  codigo_barras: string | null
  pix: string | null
  /** quantos comprovantes tem (contado na leitura) */
  anexos: number
}

/** Compra que se repete todo mês no cartão, sem data para acabar. O banco lança as cobranças. */
export type Assinatura = {
  id: string
  conta_id: string
  descricao: string
  /** valor cheio, mesmo quando dividida */
  valor: number
  dividida: boolean
  categoria_id: string | null
  observacao: string | null
  dia: number
  data_inicio: string
  etiquetas: string[]
  nos_de_quem: Marca | null
}

/** Dinheiro que mudou de conta. Não é entrada nem saída. Conta nula = foi excluída. */
export type Transferencia = {
  id: string
  origem_id: string | null
  destino_id: string | null
  valor: number
  data: string
  observacao: string | null
  /** veio do Nós: o que adiantei pelo outro, ou o dinheiro de um acerto */
  nos_gasto_id: string | null
  nos_acerto_id: string | null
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

/** Dinheiro guardado que rende um percentual do CDI. */
export type Cofrinho = { id: string; nome: string; pct_cdi: number }

/** Movimento do cofrinho. É transferência: não conta como entrada nem saída. */
export type MovCofrinho = {
  id: string
  cofrinho_id: string
  /** inicial = já estava lá; resgatar = valor líquido que caiu na conta; acerto = saldo que o banco mostrava */
  tipo: 'inicial' | 'guardar' | 'resgatar' | 'acerto'
  valor: number
  data: string
  conta_id: string | null
  observacao: string | null
  created_at: string
}

export const TIPOS_CONTA: Record<Conta['tipo'], string> = {
  corrente: 'Conta corrente',
  poupanca: 'Poupança',
  carteira: 'Carteira / dinheiro',
  cartao_credito: 'Cartão de crédito',
  investimento: 'Investimento',
  outro: 'Outro',
}

export const CONTA_NOVA: Partial<Conta> = { tipo: 'corrente', cor: '#12182b', ativo: true, saldo_inicial: 0 }
