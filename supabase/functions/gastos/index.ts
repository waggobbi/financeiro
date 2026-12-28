// Recebe gastos e os deixa em "Para conferir". Nada vira lançamento aqui: quem lança é a pessoa, no site.
// Do iPhone: um formulário com "chave" (criada na tela Atalhos do iPhone) e
//   valor, loja, cartao: aviso do Apple Pay
//   arquivo: print, foto ou PDF, lido por IA
//   texto: "mercado 82,50 dividido"
//   O arquivo também pode ser o corpo inteiro do pedido, com a chave no cabeçalho "chave": é mais fácil de montar no iPhone.
//   A resposta é um texto curto, que o atalho mostra como notificação.
// Do site, com o login: o mesmo formulário sem a chave, {acao: "ler", id, caminho?} e {acao: "testar"}.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { encodeBase64 } from 'jsr:@std/encoding@1/base64'
import { ErroLeitura, lerArquivo, testar, type Opcao } from './ia.ts'
import { lerDinheiro, lerFrase, semAcento } from './texto.ts'

const chaves = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>
const banco = createClient(Deno.env.get('SUPABASE_URL')!, chaves.default ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const BALDE = 'comprovantes'
const MAX = 10 * 1024 * 1024
/** A API aceita até 10 MB já em base64, que cresce um terço. */
const MAX_LER = 7 * 1024 * 1024
/** Uma chave que vazasse não encheria a lista nem o espaço. */
const MAX_ESPERANDO = 100

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const moeda = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v).replace(/\u00a0/g, ' ')

/** Problema que a pessoa pode entender e resolver. */
class Aviso extends Error {
  constructor(msg: string, readonly status = 400) {
    super(msg)
  }
}

function ok<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data
}

type Conta = Opcao & { tipo: string }
type Recebido = { id: string; user_id: string; origem: string; descricao: string | null; valor: number | null; caminho: string | null }

const hojeBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
const contasDe = async (user: string) => ok(await banco.from('fin_contas').select('id, nome, tipo').eq('user_id', user).eq('ativo', true).order('nome')) as Conta[]

/** A conta que a pessoa escolheu da última vez que viu este cartão; senão, a que tem nome parecido. */
async function contaDoCartao(user: string, cartao: string | null, contas: Conta[]): Promise<string | null> {
  if (!cartao) return null
  const visto = ok(await banco.from('fin_cartoes_vistos').select('conta_id').eq('user_id', user).eq('nome', cartao.toLowerCase()).maybeSingle()) as { conta_id: string } | null
  if (visto) return contas.find((c) => c.id === visto.conta_id)?.id ?? null
  const alvo = semAcento(cartao)
  const parecidas = contas.filter((c) => alvo.includes(semAcento(c.nome)) || (alvo.length > 3 && semAcento(c.nome).includes(alvo)))
  return parecidas.length === 1 ? parecidas[0].id : null
}

/** A categoria usada da última vez no mesmo lugar. */
async function categoriaDe(user: string, descricao: string | null): Promise<string | null> {
  if (!descricao) return null
  const l = ok(
    await banco.from('fin_lancamentos').select('categoria_id').eq('user_id', user).eq('tipo', 'saida').not('categoria_id', 'is', null)
      .ilike('descricao', descricao.replace(/[\\%_]/g, '\\$&')).order('created_at', { ascending: false }).limit(1),
  ) as { categoria_id: string }[]
  return l[0]?.categoria_id ?? null
}

async function guardar(linha: Record<string, unknown> & { user_id: string }): Promise<Recebido> {
  const { count, error } = await banco.from('fin_recebidos').select('id', { count: 'exact', head: true }).eq('user_id', linha.user_id)
  if (error) throw new Error(error.message)
  if ((count ?? 0) >= MAX_ESPERANDO) throw new Aviso(`Há ${count} gastos esperando. Confira alguns no hub antes de mandar mais.`)
  return ok(await banco.from('fin_recebidos').insert(linha).select().single()) as Recebido
}

const resumo = (r: Pick<Recebido, 'descricao' | 'valor'>) =>
  `${[r.descricao ?? 'Gasto', r.valor != null ? moeda(Number(r.valor)) : 'sem valor'].join(', ')}. Falta conferir no hub.`

async function applePay(user: string, f: { valor: string; loja: string; cartao: string }): Promise<string> {
  const { valor, outraMoeda } = lerDinheiro(f.valor)
  const descricao = f.loja.slice(0, 120) || null
  const cartao = f.cartao.slice(0, 60) || null
  const r = await guardar({
    user_id: user,
    origem: 'apple_pay',
    descricao,
    valor,
    data: hojeBR(),
    cartao,
    conta_id: await contaDoCartao(user, cartao, await contasDe(user)),
    categoria_id: await categoriaDe(user, descricao),
    observacao: outraMoeda ? `Pago em outra moeda: ${f.valor.slice(0, 40)}` : null,
  })
  return resumo(r)
}

async function frase(user: string, texto: string): Promise<string> {
  const contas = await contasDe(user)
  const l = lerFrase(texto.slice(0, 300), contas.map((c) => c.nome))
  const hoje = hojeBR()
  const descricao = l.descricao?.slice(0, 120) ?? null
  const r = await guardar({
    user_id: user,
    origem: 'texto',
    descricao,
    valor: l.valor,
    parcelas: l.parcelas,
    dividir: l.dividir,
    data: l.ontem ? new Date(Date.parse(hoje) - 864e5).toISOString().slice(0, 10) : hoje,
    conta_id: contas.find((c) => c.nome === l.conta)?.id ?? null,
    categoria_id: await categoriaDe(user, descricao),
  })
  return resumo(r)
}

/** O tipo pelo conteúdo, porque o iPhone nem sempre informa. */
function tipoDe(b: Uint8Array): string | null {
  const letras = (de: number, ate: number) => String.fromCharCode(...b.subarray(de, ate))
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'
  if (letras(1, 4) === 'PNG') return 'image/png'
  if (letras(0, 4) === 'RIFF' && letras(8, 12) === 'WEBP') return 'image/webp'
  if (letras(0, 4) === '%PDF') return 'application/pdf'
  if (letras(4, 8) === 'ftyp' && /^(hei|hev|mif|msf)/.test(letras(8, 12))) return 'image/heic'
  return null
}

async function arquivo(user: string, a: File): Promise<string> {
  if (a.size > MAX) throw new Aviso('O arquivo passa de 10 MB.')
  const bytes = new Uint8Array(await a.arrayBuffer())
  const tipo = tipoDe(bytes)
  if (!tipo) throw new Aviso('Só consigo guardar foto, print ou PDF.')
  const caminho = `${user}/${crypto.randomUUID()}`
  ok(await banco.storage.from(BALDE).upload(caminho, bytes, { contentType: tipo }))
  let r: Recebido
  try {
    r = await guardar({ user_id: user, origem: 'arquivo', estado: 'lendo', data: hojeBR(), caminho, arquivo_nome: a.name.trim().slice(0, 120) || 'Comprovante' })
  } catch (e) {
    await banco.storage.from(BALDE).remove([caminho])
    throw e
  }
  return await ler(r, bytes, tipo)
}

/** Lê o arquivo e completa o item. Se não der, ele continua na lista, com o motivo. */
async function ler(r: Recebido, bytes: Uint8Array, tipo: string): Promise<string> {
  const mudar = async (m: Record<string, unknown>) => void ok(await banco.from('fin_recebidos').update(m).eq('id', r.id))
  const falhou = async (erro: string) => (await mudar({ estado: 'falhou', erro }), `Guardei o comprovante, mas falta preencher. ${erro}`)
  let reserva: string | null = null
  try {
    // só o navegador do iPhone abre HEIC: o site converte e pede a leitura
    if (tipo === 'image/heic') {
      await mudar({ estado: 'converter', erro: null })
      return 'Guardei a foto. Abra o hub no iPhone para ela ser lida.'
    }
    if (bytes.length > MAX_LER) return await falhou('O arquivo é grande demais para a IA ler.')
    const chave = ok(await banco.rpc('hub_ia_chave')) as string | null
    if (!chave) return await falhou('A leitura por IA ainda não foi ligada.')
    reserva = ok(await banco.rpc('hub_ia_reservar', { p_user: r.user_id })) as string | null
    if (!reserva) return await falhou('O limite de leituras deste mês acabou.')
    const [contas, categorias] = await Promise.all([
      contasDe(r.user_id),
      banco.from('fin_categorias').select('id, nome').eq('user_id', r.user_id).eq('tipo', 'saida').order('nome').then(ok) as Promise<Opcao[]>,
    ])
    const { leitura, uso } = await lerArquivo(chave, { tipo, base64: encodeBase64(bytes) }, hojeBR(), contas, categorias)
    ok(await banco.from('hub_ia_leituras').update(uso).eq('id', reserva))
    reserva = null
    const { data, ...lido } = leitura
    await mudar({
      ...lido,
      ...(data ? { data } : {}),
      conta_id: (await contaDoCartao(r.user_id, leitura.cartao, contas)) ?? leitura.conta_id,
      categoria_id: leitura.tipo === 'entrada' ? null : ((await categoriaDe(r.user_id, leitura.descricao)) ?? leitura.categoria_id),
      estado: 'pronto',
      erro: null,
    })
    return resumo(leitura)
  } catch (e) {
    const uso = e instanceof ErroLeitura ? e.uso : undefined
    // o que não foi cobrado não conta no limite
    if (reserva) await (uso ? banco.from('hub_ia_leituras').update(uso).eq('id', reserva) : banco.from('hub_ia_leituras').delete().eq('id', reserva))
    if (!(e instanceof ErroLeitura)) console.error('ler:', (e as Error).message)
    return await falhou(e instanceof ErroLeitura ? e.message : 'Não consegui ler. Tente de novo.')
  }
}

async function lerDeNovo(user: string, id: string, novo: string | undefined): Promise<string> {
  const r = ok(await banco.from('fin_recebidos').select('*').eq('id', id).eq('user_id', user).maybeSingle()) as Recebido | null
  if (!r?.caminho) throw new Aviso('Este gasto não está mais na lista.', 404)
  const caminho = novo ?? r.caminho
  // o banco confere o dono de tudo, menos do caminho do arquivo
  if (!caminho.startsWith(`${user}/`) || caminho.includes('..')) throw new Aviso('Arquivo inválido.', 403)
  const bytes = new Uint8Array(await (ok(await banco.storage.from(BALDE).download(caminho)) as Blob).arrayBuffer())
  const tipo = tipoDe(bytes)
  if (!tipo) throw new Aviso('Só consigo ler foto, print ou PDF.')
  ok(await banco.from('fin_recebidos').update({ estado: 'lendo', lendo_desde: new Date().toISOString(), erro: null, caminho }).eq('id', id))
  if (caminho !== r.caminho) await banco.storage.from(BALDE).remove([r.caminho])
  return await ler({ ...r, caminho }, bytes, tipo)
}

async function usuarioDoSite(req: Request): Promise<string> {
  const { data } = await banco.auth.getUser(req.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '')
  if (!data.user) throw new Aviso('Entre no hub de novo.', 401)
  return data.user.id
}

async function atender(req: Request, campos: Map<string, string>, arquivos: File[]): Promise<string> {
  const chave = campos.get('chave')
  const user = chave ? (ok(await banco.rpc('fin_atalho_dono', { p_chave: chave })) as string | null) : await usuarioDoSite(req)
  if (!user) throw new Aviso('Esta chave não vale mais. Crie outra no hub, em Atalhos do iPhone.', 401)

  if (!chave && campos.get('acao') === 'ler') return await lerDeNovo(user, campos.get('id') ?? '', campos.get('caminho'))
  if (!chave && campos.get('acao') === 'testar') {
    if (!ok(await banco.from('hub_admins').select('user_id').eq('user_id', user).maybeSingle())) throw new Aviso('Só quem administra o hub pode testar a chave.', 403)
    const ia = ok(await banco.rpc('hub_ia_chave')) as string | null
    if (!ia) throw new Aviso('Salve a chave primeiro.')
    await testar(ia)
    return 'A chave funciona.'
  }
  if (arquivos.length > 10) throw new Aviso('Mande até 10 arquivos por vez.')
  if (arquivos.length > 0) {
    const respostas = await Promise.all(arquivos.map((a) => arquivo(user, a)))
    return respostas.length === 1 ? respostas[0] : `${respostas.length} comprovantes recebidos. Falta conferir no hub.`
  }
  if (campos.get('texto')) return await frase(user, campos.get('texto')!)
  if (['valor', 'loja', 'cartao'].some((c) => campos.has(c))) return await applePay(user, { valor: campos.get('valor') ?? '', loja: campos.get('loja') ?? '', cartao: campos.get('cartao') ?? '' })
  throw new Aviso('Não chegou nenhum gasto. Confira os campos do atalho.')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
  const campos = new Map<string, string>()
  const arquivos: File[] = []
  const responder = (mensagem: string, status = 200) =>
    campos.has('chave') ? new Response(mensagem, { status, headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8' } }) : Response.json(status < 400 ? { mensagem } : { erro: mensagem }, { status, headers: CORS })
  try {
    if (Number(req.headers.get('content-length') ?? 0) > 5 * MAX) throw new Aviso('Os arquivos passam de 50 MB.', 413)
    const tipo = req.headers.get('content-type') ?? ''
    const cabecalho = req.headers.get('chave')?.trim()
    let pares: [string, unknown][]
    if (/multipart|urlencoded/.test(tipo)) pares = [...(await req.formData()).entries()]
    else if (cabecalho && !/json/.test(tipo)) pares = [['arquivo', new File([await req.arrayBuffer()], '')]]
    else pares = Object.entries(((await req.json().catch(() => null)) ?? {}) as object)
    if (cabecalho) campos.set('chave', cabecalho)
    for (const [k, v] of pares) {
      if (v instanceof File) {
        if (v.size > 0) arquivos.push(v)
      } else if (v != null && String(v).trim()) campos.set(k.trim().toLowerCase(), String(v).trim())
    }
    return responder(await atender(req, campos, arquivos))
  } catch (e) {
    if (e instanceof Aviso) return responder(e.message, e.status)
    if (e instanceof ErroLeitura) return responder(e.message, 400)
    console.error((e as Error).message)
    return responder('Não consegui guardar o gasto. Tente de novo.', 500)
  }
})
