// Conversa com o Resend, que recebe os e-mails, e abre os PDFs das contas. Não acessa o banco.
import { decodeBase64 } from 'jsr:@std/encoding@1/base64'

const RESEND = Deno.env.get('RESEND_API_URL') ?? 'https://api.resend.com'

export type AvisoResend = { type: string; data: { email_id: string; to?: string[]; cc?: string[]; bcc?: string[]; received_for?: string[] } }
type Email = { from: string; subject: string | null; text: string | null; html: string | null; authentication?: { dmarc?: string } | null }
type Anexo = { id: string; filename: string | null; content_type: string | null; content_disposition: string | null; size: number; download_url: string }

/** Confere a assinatura do aviso (padrão Svix), para ninguém de fora inventar e-mails. */
export async function vemDoResend(h: Headers, corpo: string, segredo: string): Promise<boolean> {
  const [id, quando, assinaturas] = ['svix-id', 'svix-timestamp', 'svix-signature'].map((n) => h.get(n) ?? '')
  if (!id || !(Math.abs(Date.now() / 1000 - Number(quando)) < 300)) return false
  const chave = await crypto.subtle.importKey('raw', decodeBase64(segredo.replace(/^whsec_/, '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  const dado = new TextEncoder().encode(`${id}.${quando}.${corpo}`)
  for (const a of assinaturas.split(' ')) {
    if (!a.startsWith('v1,')) continue
    try {
      if (await crypto.subtle.verify('HMAC', chave, decodeBase64(a.slice(3)), dado)) return true
    } catch { /* base64 inválido: tenta a próxima */ }
  }
  return false
}

const soEndereco = (s: string) => (s.match(/<([^<>]+)>\s*$/)?.[1] ?? s).trim().toLowerCase()
export const remetenteDe = (from: string) => soEndereco(from).slice(0, 200)

/** O que vem antes do @ nos endereços do hub. */
export function destinos({ data: d }: AvisoResend, dominio: string | null): string[] {
  const todos = [d.to, d.cc, d.bcc, d.received_for].flatMap((x) => x ?? []).map(soEndereco)
  return [...new Set(todos.filter((e) => dominio && e.endsWith(`@${dominio}`)).map((e) => e.slice(0, e.lastIndexOf('@'))))]
}

/** DMARC aprovado = veio mesmo do domínio do remetente. Nulo = o Resend não soube dizer. */
export function remetenteCerto(e: Email): boolean | null {
  const d = e.authentication?.dmarc
  return d === 'pass' ? true : d === 'fail' ? false : null
}

async function pedir<T>(chave: string, caminho: string, init: RequestInit = {}): Promise<{ status: number; corpo: T & { message?: string } }> {
  const r = await fetch(`${RESEND}${caminho}`, { ...init, headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000) })
  return { status: r.status, corpo: await r.json().catch(() => ({})) }
}
async function exigir<T>(chave: string, caminho: string): Promise<T> {
  const { status, corpo } = await pedir<T>(chave, caminho)
  if (status !== 200) throw new Error(`Resend ${status}: ${corpo.message ?? caminho}`)
  return corpo
}

export const buscarEmail = (chave: string, id: string) => exigir<Email>(chave, `/emails/receiving/${encodeURIComponent(id)}`)

/** Os anexos que podem ser a conta: os PDFs ou, se não houver nenhum, as fotos. Logotipos do corpo ficam de fora. */
export async function anexosDe(chave: string, id: string): Promise<Anexo[]> {
  const { data } = await exigir<{ data: Anexo[] }>(chave, `/emails/receiving/${encodeURIComponent(id)}/attachments`)
  const pdfs = data.filter((a) => a.content_type?.includes('pdf') || /\.pdf$/i.test(a.filename ?? ''))
  const fotos = data.filter((a) => a.content_type?.startsWith('image/') && a.content_disposition !== 'inline' && a.size > 30_000)
  return (pdfs.length > 0 ? pdfs : fotos).slice(0, 5)
}

export async function baixar(url: string, max: number): Promise<Uint8Array | null> {
  const r = await fetch(url, { signal: AbortSignal.timeout(30_000) })
  if (!r.ok) throw new Error(`anexo: ${r.status}`)
  if (Number(r.headers.get('content-length') ?? 0) > max) return null
  const bytes = new Uint8Array(await r.arrayBuffer())
  return bytes.length > max ? null : bytes
}

/** O texto do e-mail, sem o HTML. */
export function textoDe(e: Email): string {
  const corpo = e.text?.trim() || (e.html ?? '').replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&#(\d{2,6});/g, (t, n) => (Number(n) <= 0x10ffff ? String.fromCodePoint(Number(n)) : t)).replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&amp;/gi, '&')
  return `Assunto: ${e.subject ?? ''}\n\n${corpo.replace(/[^\S\n]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim()}`.replaceAll('\0', '').slice(0, 10_000)
}

/** O que está escrito no PDF. senha = nenhuma das guardadas abriu. */
export async function textoDoPdf(bytes: Uint8Array, senhas: string[]): Promise<{ texto: string; protegido: boolean; senha: boolean }> {
  // só é baixado quando chega um PDF, para não atrasar os outros pedidos
  const { extractText, getDocumentProxy } = await import('npm:unpdf@3.1.0')
  for (const password of [undefined, ...senhas]) {
    try {
      const pdf = await getDocumentProxy(bytes.slice(), { password })
      const { text } = await extractText(pdf)
      return { texto: (text as string[]).slice(0, 10).join('\n\n').replaceAll('\0', ''), protegido: password != null, senha: false }
    } catch (e) {
      if ((e as Error).name !== 'PasswordException') {
        console.error('pdf:', (e as Error).message)
        return { texto: '', protegido: false, senha: false }
      }
    }
  }
  return { texto: '', protegido: true, senha: true }
}

/** Confere a chave e o domínio e pede ao Resend para avisar a função a cada e-mail que chegar. */
export async function ligar(chave: string, dominio: string, endpoint: string): Promise<{ erro: string } | { id: string; segredo: string; apagar: (id: string) => Promise<unknown> }> {
  if (!/^re_[A-Za-z0-9_]{10,}$/.test(chave)) return { erro: 'A chave do Resend começa com re_. Confira se copiou inteira.' }
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(dominio)) return { erro: 'Informe só o domínio, como contas.wagnergobbi.com.br.' }
  const { status, corpo } = await pedir<{ data?: { name: string; capabilities?: { receiving?: string } }[] }>(chave, '/domains')
  if (status === 401 || status === 403) return { erro: 'O Resend recusou a chave. Para receber e-mails, ela precisa da permissão “Full access”.' }
  if (status !== 200) return { erro: `O Resend respondeu: ${corpo.message ?? `erro ${status}`}` }
  if (!dominio.endsWith('.resend.app') && !corpo.data?.some((d) => d.name === dominio && d.capabilities?.receiving === 'enabled'))
    return { erro: `O recebimento de ${dominio} ainda não está ligado no Resend.` }
  const novo = await pedir<{ id?: string; signing_secret?: string }>(chave, '/webhooks', { method: 'POST', body: JSON.stringify({ endpoint, events: ['email.received'] }) })
  if (!novo.corpo.id || !novo.corpo.signing_secret) return { erro: `O Resend não criou o aviso: ${novo.corpo.message ?? `erro ${novo.status}`}` }
  return { id: novo.corpo.id, segredo: novo.corpo.signing_secret, apagar: (id) => pedir(chave, `/webhooks/${id}`, { method: 'DELETE' }).catch(() => null) }
}
