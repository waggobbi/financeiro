// Código de barras e Pix das contas. Usado pela função e pelo site: não acessa rede, banco nem arquivo.
// Nada é aceito sem o dígito verificador bater, porque um número trocado paga a conta errada.

export type TipoConta = 'luz' | 'agua' | 'gas' | 'internet' | 'telefone' | 'condominio' | 'aluguel' | 'imposto' | 'outra'
export const TIPOS_DE_CONTA: Record<TipoConta, string> = {
  luz: 'Conta de luz', agua: 'Conta de água', gas: 'Conta de gás', internet: 'Internet', telefone: 'Telefone', condominio: 'Condomínio', aluguel: 'Aluguel', imposto: 'Imposto ou taxa', outra: 'Outra conta',
}

function dv10(s: string): number {
  let soma = 0
  for (let i = s.length - 1, peso = 2; i >= 0; i--, peso = 3 - peso) {
    const p = Number(s[i]) * peso
    soma += p > 9 ? p - 9 : p
  }
  return (10 - (soma % 10)) % 10
}
/** Resto da divisão por 11, com pesos de 2 a 9 da direita para a esquerda. */
function resto11(s: string): number {
  let soma = 0
  for (let i = s.length - 1, peso = 2; i >= 0; i--, peso = peso === 9 ? 2 : peso + 1) soma += Number(s[i]) * peso
  return soma % 11
}
const dvBoleto = (s: string) => {
  const d = 11 - resto11(s)
  return d > 9 ? 1 : d
}
/** Conta de consumo: o 3º número diz qual conta usar no dígito. */
const dvConsumo = (terceiro: string) => (/[67]/.test(terceiro) ? dv10 : (s: string) => (resto11(s) < 2 ? 0 : 11 - resto11(s)))

const semPosicao = (s: string, i: number) => s.slice(0, i) + s.slice(i + 1)

/** Os 44 números das barras, conferidos, viram a linha que se digita: 48 números na conta de consumo, 47 no boleto. */
export function linhaDasBarras(b: string): string | null {
  if (!/^\d{44}$/.test(b)) return null
  if (b[0] === '8') {
    if (!/[6-9]/.test(b[2])) return null
    const dv = dvConsumo(b[2])
    if (dv(semPosicao(b, 3)) !== Number(b[3])) return null
    return [0, 11, 22, 33].map((i) => b.slice(i, i + 11)).map((c) => c + dv(c)).join('')
  }
  if (b[3] !== '9' || dvBoleto(semPosicao(b, 4)) !== Number(b[4])) return null
  const campos = [b.slice(0, 4) + b.slice(19, 24), b.slice(24, 34), b.slice(34, 44)]
  return campos.map((c) => c + dv10(c)).join('') + b.slice(4, 19)
}

/** O caminho de volta: as barras de uma linha de 47 ou 48 números. */
export function barrasDaLinha(l: string): string {
  return l.length === 48 ? [0, 12, 24, 36].map((i) => l.slice(i, i + 11)).join('') : l.slice(0, 4) + l.slice(32) + l.slice(4, 9) + l.slice(10, 20) + l.slice(21, 31)
}

/** A linha sem pontos nem espaços, se todos os dígitos verificadores baterem. */
export function linhaCerta(texto: string | null | undefined): string | null {
  const l = (texto ?? '').replace(/\D/g, '')
  return (l.length === 47 || l.length === 48) && linhaDasBarras(barrasDaLinha(l)) === l ? l : null
}

/** Procura uma linha digitável no meio de um texto. */
export function acharLinha(texto: string): string | null {
  // primeiro na mesma linha; depois aceitando que o PDF tenha quebrado o número em pedaços
  for (const re of [/\d[\d .-]{45,}\d/g, /\d[\d\s.-]{45,}\d/g])
    for (const [trecho] of texto.matchAll(re)) {
      const n = trecho.replace(/\D/g, '')
      for (let i = 0; i + 47 <= n.length; i++) {
        const l = (n[i] === '8' && linhaCerta(n.slice(i, i + 48))) || linhaCerta(n.slice(i, i + 47))
        if (l) return l
      }
    }
  return null
}

const emReais = (s: string) => Number(s) / 100 || null
/** Valor escrito no código. Nulo quando ele não traz. */
export function valorDaLinha(l: string): number | null {
  const b = barrasDaLinha(l)
  if (b[0] === '8') return /[68]/.test(b[2]) ? emReais(b.slice(4, 15)) : null
  return emReais(b.slice(9, 19))
}

/** Vencimento do boleto. A contagem de dias recomeçou em 22/02/2025, então vale a data mais perto de hoje. */
export function vencimentoDaLinha(l: string, hoje: string): string | null {
  const fator = Number(barrasDaLinha(l).slice(5, 9))
  if (l.length !== 47 || fator < 1000) return null
  const datas = [Date.UTC(1997, 9, 7) + fator * 864e5, Date.UTC(2025, 1, 22) + (fator - 1000) * 864e5]
  const longe = (d: number) => Math.abs(d - Date.parse(hoje))
  return new Date(longe(datas[0]) < longe(datas[1]) ? datas[0] : datas[1]).toISOString().slice(0, 10)
}

/** 836200000012 345... em blocos, como vem impresso. */
export const linhaComEspacos = (l: string) =>
  l.length === 48 ? l.replace(/(\d{11})(\d)/g, '$1-$2 ').trim() : l.replace(/^(\d{5})(\d{5})(\d{5})(\d{6})(\d{5})(\d{6})(\d)(\d{14})$/, '$1.$2 $3.$4 $5.$6 $7 $8')

function crc16(s: string): string {
  let c = 0xffff
  for (const b of new TextEncoder().encode(s)) {
    c ^= b << 8
    for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff
  }
  return c.toString(16).toUpperCase().padStart(4, '0')
}

/** O copia e cola do Pix, se estiver inteiro e o código de conferência bater. */
export function pixCerto(texto: string | null | undefined): string | null {
  const p = (texto ?? '').trim()
  return p.length <= 1000 && /^000201.*6304[0-9a-f]{4}$/i.test(p) && /br\.gov\.bcb\.pix/i.test(p) && crc16(p.slice(0, -4)) === p.slice(-4).toUpperCase() ? p : null
}

export function acharPix(texto: string): string | null {
  // o PDF quebra o código em várias linhas, às vezes com um espaço a mais no fim de cada uma
  for (const t of [texto, texto.replace(/[\r\n]+/g, ''), texto.replace(/ *[\r\n]+ */g, ''), texto.replace(/\s+/g, '')])
    for (let i = t.indexOf('000201'); i >= 0; i = t.indexOf('000201', i + 1))
      for (const m of t.slice(i, i + 1000).matchAll(/6304[0-9a-f]{4}/gi)) {
        const p = pixCerto(t.slice(i, i + m.index + 8))
        if (p) return p
      }
  return null
}

/** Quem recebe e quanto, como está escrito no Pix. */
export function lerPix(p: string): { recebedor: string | null; valor: number | null } {
  const campos = new Map<string, string>()
  for (let i = 0; i + 4 <= p.length; ) {
    const n = Number(p.slice(i + 2, i + 4))
    if (!Number.isInteger(n)) break
    campos.set(p.slice(i, i + 2), p.slice(i + 4, i + 4 + n))
    i += 4 + n
  }
  const valor = Number(campos.get('54'))
  return { recebedor: campos.get('59')?.trim() || null, valor: valor > 0 ? valor : null }
}
