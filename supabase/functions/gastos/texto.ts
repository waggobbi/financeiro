// Entende o que chega escrito: o valor do Apple Pay e frases como "mercado 82,50 dividido". Não acessa rede nem banco.

export const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

/** "1.234,56", "1,234.56", "1234.5" ou "8.000": o último separador só é decimal se vier com 1 ou 2 casas. */
function numero(s: string): number | null {
  const partes = s.split(/[.,]/)
  const fim = partes.length > 1 && partes.at(-1)!.length <= 2 ? partes.pop()! : ''
  const v = Number(`${partes.join('')}.${fim || 0}`)
  return Number.isFinite(v) && v > 0 && v < 1e9 ? v : null
}

/** Valor que o iPhone manda, como "R$ 12,50". Em outra moeda não dá para saber quanto será cobrado em reais. */
export function lerDinheiro(s: string): { valor: number | null; outraMoeda: boolean } {
  const n = s.match(/\d[\d.,]*\d|\d/)?.[0]
  const moeda = s.replace(/[\d.,\s-]/g, '').toUpperCase()
  const outraMoeda = moeda !== '' && moeda !== 'R$' && moeda !== 'BRL'
  return { valor: n && !outraMoeda ? numero(n) : null, outraMoeda }
}

export type Frase = { descricao: string | null; valor: number | null; parcelas: number | null; dividir: boolean; ontem: boolean; conta: string | null }

/** contas: nomes que a frase pode citar, como em "almoço 45 no Nubank". */
export function lerFrase(texto: string, contas: string[] = []): Frase {
  let t = ` ${texto.replace(/\s+/g, ' ').trim()} `
  const tirar = (re: RegExp) => {
    const m = t.match(re)
    if (m) t = t.replace(re, ' ')
    return m
  }
  // a voz às vezes escreve "82 reais e 50 centavos"
  t = t.replace(/(\d+) (?:reais|real) e (\d{1,2})(?: centavos)?(?=\s)/i, (_, r, c) => `R$ ${r},${c.padStart(2, '0')}`)

  let conta: string | null = null
  for (const nome of [...contas].sort((a, b) => b.length - a.length)) {
    const alvo = nome.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (alvo && tirar(new RegExp(`\\s(?:(?:no|na|com|pelo|pela)\\s)?(?:(?:o|a)\\s)?(?:cart[ãa]o\\s)?${alvo}(?=[\\s,.])`, 'i'))) {
      conta = nome
      break
    }
  }
  const dividir = tirar(/\s(?:dividid[oa]|dividir|metade|meio a meio|(?:de|para) n[óo]s(?: dois)?|dos dois)(?=[\s,.])/i) != null
  const ontem = tirar(/\sontem(?=[\s,.])/i) != null
  tirar(/\shoje(?=[\s,.])/i)

  let valor: number | null = null
  const vezes = tirar(/\s(?:em )?(\d{1,2}) ?(?:x|vezes)(?: de (?:R\$ ?)?(\d[\d.,]*\d|\d))?(?=[\s,.])/i)
  const parcelas = vezes && Number(vezes[1]) >= 2 ? Number(vezes[1]) : null
  if (vezes?.[2]) valor = Math.round((numero(vezes[2]) ?? 0) * Number(vezes[1]) * 100) / 100 || null
  // na dúvida entre dois números, vale o que tem R$, depois o que tem centavos, depois o último
  if (valor == null) {
    const achados = [...t.matchAll(/(R\$ ?)?(?<![\d.,])(\d[\d.,]*\d|\d)( (?:reais|real))?(?=[\s,.])/gi)]
    const m = achados.find((a) => a[1] || a[3]) ?? achados.find((a) => /[.,]\d{2}$/.test(a[2])) ?? achados.at(-1)
    if (m) {
      valor = numero(m[2])
      t = t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)
    }
  }
  const limpa = t.replace(/\s+/g, ' ').replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, '').replace(/\s(?:de|por|no|na|em)$/i, '')
  return { descricao: limpa ? limpa[0].toUpperCase() + limpa.slice(1) : null, valor, parcelas, dividir, ontem, conta }
}
