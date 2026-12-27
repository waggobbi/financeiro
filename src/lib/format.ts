const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
export const moeda = (v: number) => brl.format(v)

/** Data local de hoje no formato YYYY-MM-DD. */
export function hoje(): string {
  const d = new Date()
  return iso(d.getFullYear(), d.getMonth() + 1, d.getDate())
}

export function iso(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** Soma meses a uma data YYYY-MM-DD, ajustando o dia ao fim do mês (31/01 + 1 = 28/02). */
export function somaMeses(data: string, n: number): string {
  const [y, m, d] = data.split('-').map(Number)
  const total = y * 12 + (m - 1) + n
  const ny = Math.floor(total / 12)
  const nm = (total % 12) + 1
  const ultimo = new Date(ny, nm, 0).getDate()
  return iso(ny, nm, Math.min(d, ultimo))
}

export function dataBR(data: string | null | undefined): string {
  if (!data) return ''
  const [y, m, d] = data.split('-')
  return `${d}/${m}/${y}`
}

/** "2026-12" -> { inicio: "2026-12-01", fim: "2026-12-31" } */
export function limitesMes(mes: string) {
  const [y, m] = mes.split('-').map(Number)
  return { inicio: iso(y, m, 1), fim: iso(y, m, new Date(y, m, 0).getDate()) }
}

export function nomeMes(mes: string): string {
  const [y, m] = mes.split('-').map(Number)
  const s = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function mesAtual(): string {
  return hoje().slice(0, 7)
}

export function deslocaMes(mes: string, n: number): string {
  return somaMeses(`${mes}-01`, n).slice(0, 7)
}

/** Divide um total em n parcelas em centavos, jogando a diferença de arredondamento na 1ª. */
export function divideParcelas(total: number, n: number): number[] {
  const cents = Math.round(total * 100)
  const base = Math.floor(cents / n)
  const resto = cents - base * n
  return Array.from({ length: n }, (_, i) => (base + (i === 0 ? resto : 0)) / 100)
}

/** Metade em centavos; o centavo que sobra fica na sua parte. */
export const metade = (v: number) => Math.round(Math.round(v * 100) / 2) / 100

/** Aceita "1.234,56", "1234,56" ou "1234.56". */
export function parseValor(s: string): number {
  const t = s.trim().replace(/\s|R\$/g, '')
  let norm: string
  if (t.includes(',')) norm = t.replace(/\./g, '').replace(',', '.') // 1.234,56
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) norm = t.replace(/\./g, '') // 8.000 = oito mil
  else norm = t // 1234.56
  const v = Number(norm)
  return Number.isFinite(v) ? v : NaN
}
