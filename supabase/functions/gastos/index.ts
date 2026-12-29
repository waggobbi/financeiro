// Recebe gastos e os deixa em "Para conferir". Nada vira lançamento aqui: quem lança é a pessoa, no site.
// Do iPhone: um formulário com "chave" (criada na tela Atalhos do iPhone) e
//   valor, loja, cartao: aviso do Apple Pay
//   arquivo: print, foto ou PDF, lido por IA
//   texto: "mercado 82,50 dividido"
//   O arquivo também pode ser o corpo inteiro do pedido, com a chave no cabeçalho "chave": é mais fácil de montar no iPhone.
//   A resposta é um texto curto, que o atalho mostra como notificação.
// Do site, com o login: o mesmo formulário sem a chave, {acao: "ler", id, caminho?}, {acao: "testar"} e
//   {acao: "ligar_email", dominio, chaveResend} e
//   acao "fatura" com os arquivos de uma fatura de cartão: vai para fin_importacoes, e o arquivo não é guardado.
// Do Resend: o aviso de que chegou um e-mail, com assinatura (ver email.ts).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { encodeBase64 } from 'jsr:@std/encoding@1/base64'
import { ErroLeitura, lerArquivo, lerConta, lerFatura, testar, type Opcao, type Uso } from './ia.ts'
import { anexosDe, baixar, destinos, ligar, remetenteCerto, remetenteDe, textoDe, textoDoPdf, vemDoResend, buscarEmail, type AvisoResend } from './email.ts'
import { lerDinheiro, lerFrase, semAcento } from './texto.ts'

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void }
const chaves = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>
const banco = createClient(Deno.env.get('SUPABASE_URL')!, chaves.default ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const BALDE = 'comprovantes'
const MAX = 10 * 1024 * 1024
/** A API aceita até 10 MB já em base64, que cresce um terço. */
const MAX_LER = 7 * 1024 * 1024
/** Uma chave que vazasse não encheria a lista nem o espaço. */
const MAX_ESPERANDO = 100
const MAX_FATURAS = 30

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
type Recebido = { id: string; user_id: string; origem: string; descricao: string | null; valor: number | null; caminho: string | null; email_texto: string | null }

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
  try {
    // só o navegador do iPhone abre HEIC: o site converte e pede a leitura
    if (tipo === 'image/heic') {
      await mudar({ estado: 'converter', erro: null })
      return 'Guardei a foto. Abra o hub no iPhone para ela ser lida.'
    }
    if (bytes.length > MAX_LER) return await falhou('O arquivo é grande demais para a IA ler.')
    const [contas, categorias] = await Promise.all([
      contasDe(r.user_id),
      banco.from('fin_categorias').select('id, nome').eq('user_id', r.user_id).eq('tipo', 'saida').order('nome').then(ok) as Promise<Opcao[]>,
    ])
    const { leitura } = await comIA(r.user_id, (chave) => lerArquivo(chave, { tipo, base64: encodeBase64(bytes) }, hojeBR(), contas, categorias))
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
    if (!(e instanceof ErroLeitura)) console.error('ler:', (e as Error).message)
    return await falhou(e instanceof ErroLeitura ? e.message : 'Não consegui ler. Tente de novo.')
  }
}

/** Conta a leitura no limite do mês e acerta o custo no fim. O que não foi cobrado não conta. */
async function comIA<T>(user: string, f: (chave: string) => Promise<{ uso: Uso } & T>): Promise<T> {
  const chave = ok(await banco.rpc('hub_ia_chave')) as string | null
  if (!chave) throw new ErroLeitura('A leitura por IA ainda não foi ligada.')
  const reserva = ok(await banco.rpc('hub_ia_reservar', { p_user: user })) as string | null
  if (!reserva) throw new ErroLeitura('O limite de leituras deste mês acabou.')
  try {
    const r = await f(chave)
    ok(await banco.from('hub_ia_leituras').update(r.uso).eq('id', reserva))
    return r
  } catch (e) {
    const uso = e instanceof ErroLeitura ? e.uso : undefined
    await (uso ? banco.from('hub_ia_leituras').update(uso).eq('id', reserva) : banco.from('hub_ia_leituras').delete().eq('id', reserva))
    throw e
  }
}

/** Recebe a fatura e lê em segundo plano, porque leva até dois minutos: o site acompanha pela lista. */
async function fatura(user: string, arquivos: File[], nome: string, conta: string | undefined): Promise<string> {
  if (arquivos.length === 0 || arquivos.length > 30) throw new Aviso('Mande de 1 a 30 arquivos por fatura.')
  if (arquivos.reduce((a, f) => a + f.size, 0) > 2 * MAX) throw new Aviso('A fatura passa de 20 MB. Mande em partes.')
  const partes = await Promise.all(arquivos.map(async (a) => {
    const bytes = new Uint8Array(await a.arrayBuffer())
    const tipo = tipoDe(bytes)
    if (!tipo || tipo === 'image/heic') throw new Aviso('Só consigo ler PDF, foto ou print.')
    if (bytes.length > MAX_LER) throw new Aviso('O arquivo é grande demais para a IA ler.')
    return { tipo, base64: encodeBase64(bytes) }
  }))
  const cartoes = (await contasDe(user)).filter((c) => c.tipo === 'cartao_credito')
  const escolhido = cartoes.find((c) => c.id === conta)?.id ?? null
  const { count, error } = await banco.from('fin_importacoes').select('id', { count: 'exact', head: true }).eq('user_id', user)
  if (error) throw new Error(error.message)
  if ((count ?? 0) >= MAX_FATURAS) throw new Aviso(`Há ${count} faturas esperando. Lance ou descarte algumas antes.`)
  const { id } = ok(await banco.from('fin_importacoes').insert({ user_id: user, arquivo_nome: nome.slice(0, 120) || 'Fatura', conta_id: escolhido }).select('id').single()) as { id: string }

  EdgeRuntime.waitUntil((async () => {
    try {
      const [categorias, usadas] = await Promise.all([
        banco.from('fin_categorias').select('id, nome').eq('user_id', user).eq('tipo', 'saida').order('nome').then(ok) as Promise<Opcao[]>,
        banco.from('fin_lancamentos').select('descricao, categoria_id').eq('user_id', user).eq('tipo', 'saida').not('categoria_id', 'is', null)
          .order('created_at', { ascending: false }).limit(1000).then(ok) as Promise<{ descricao: string; categoria_id: string }[]>,
      ])
      const { fatura: f } = await comIA(user, (chave) => lerFatura(chave, partes, hojeBR(), cartoes, categorias))
      // o que a pessoa já escolheu para o mesmo lugar vale mais que o palpite da IA
      const habito = new Map(usadas.reverse().map((l) => [semAcento(l.descricao), l.categoria_id]))
      ok(await banco.from('fin_importacoes').update({
        estado: 'pronta',
        conta_id: escolhido ?? f.conta_id,
        fatura: f.fatura,
        lido: f.lido,
        itens: f.itens.map((i) => ({ ...i, categoria_id: habito.get(semAcento(i.descricao)) ?? i.categoria_id })),
      }).eq('id', id))
    } catch (e) {
      if (!(e instanceof ErroLeitura)) console.error('fatura:', (e as Error).message)
      await banco.from('fin_importacoes').update({ estado: 'falhou', erro: e instanceof ErroLeitura ? e.message : 'Não consegui ler. Mande de novo.' }).eq('id', id)
    }
  })())
  return id
}

const SEM_VENCIMENTO = 'Não encontrei o vencimento. Confira a data antes de guardar.'
const senhasDe = async (user: string) => (ok(await banco.from('fin_caixas').select('senhas').eq('user_id', user).maybeSingle()) as { senhas: string[] } | null)?.senhas ?? []

/** Lê uma conta que chegou por e-mail. Se não der, ela continua na lista, com o motivo e o texto do e-mail. */
async function lerContaRecebida(r: Recebido, anexo: { bytes: Uint8Array; tipo: string } | null): Promise<string> {
  const mudar = async (m: Record<string, unknown>) => void ok(await banco.from('fin_recebidos').update(m).eq('id', r.id))
  try {
    const email = r.email_texto ?? ''
    let fonte: Parameters<typeof lerConta>[1] = { texto: email }
    if (anexo) {
      const pdf = anexo.tipo === 'application/pdf' ? await textoDoPdf(anexo.bytes, await senhasDe(r.user_id)) : null
      if (pdf?.senha) throw new ErroLeitura('Este PDF tem senha. Guarde a senha em Contas por e-mail e toque em Ler de novo.')
      if (pdf && pdf.texto.replace(/\s/g, '').length > 200) fonte = { texto: pdf.texto }
      else if (pdf?.protegido) throw new ErroLeitura('A IA não consegue ler este PDF, porque ele é protegido e só tem imagens.')
      else if (anexo.bytes.length > MAX_LER) throw new ErroLeitura('O arquivo é grande demais para a IA ler.')
      else fonte = { arquivo: { tipo: anexo.tipo, base64: encodeBase64(anexo.bytes) } }
    }
    const categorias = ok(await banco.from('fin_categorias').select('id, nome').eq('user_id', r.user_id).eq('tipo', 'saida').order('nome')) as Opcao[]
    const { conta } = await comIA(r.user_id, (chave) => lerConta(chave, fonte, email, hojeBR(), categorias))
    const { vencimento, ...lida } = conta
    await mudar({
      ...lida,
      ...(vencimento ? { data: vencimento } : {}),
      categoria_id: (await categoriaDe(r.user_id, conta.descricao)) ?? conta.categoria_id,
      estado: 'pronto',
      erro: vencimento ? null : SEM_VENCIMENTO,
      codigos_vistos: false,
    })
    return resumo(conta)
  } catch (e) {
    if (!(e instanceof ErroLeitura)) console.error('conta:', (e as Error).message)
    await mudar({ estado: 'falhou', erro: e instanceof ErroLeitura ? e.message : 'Não consegui ler. Tente de novo.' })
    return 'Guardei a conta, mas falta preencher.'
  }
}

/** Guarda o que chegou antes de responder ao Resend, que repete o aviso se algo falhar, e lê em segundo plano. */
async function receberEmail(req: Request): Promise<Response> {
  const segredos = ok(await banco.rpc('hub_receber_segredos')) as { resend_receber?: string; resend_webhook?: string } | null
  const corpo = await req.text()
  if (!segredos?.resend_receber || !segredos.resend_webhook || !(await vemDoResend(req.headers, corpo, segredos.resend_webhook))) return new Response('assinatura inválida', { status: 401 })
  const aviso = JSON.parse(corpo) as AvisoResend
  const dominio = ok(await banco.rpc('hub_receber_dominio')) as string | null
  const enderecos = aviso.type === 'email.received' ? destinos(aviso, dominio) : []
  if (enderecos.length === 0) return new Response('ok')
  const caixas = ok(await banco.from('fin_caixas').select('user_id').in('endereco', enderecos)) as { user_id: string }[]
  if (caixas.length === 0) return new Response('ok')

  const chave = segredos.resend_receber
  const id = aviso.data.email_id
  const [email, anexos] = await Promise.all([buscarEmail(chave, id), anexosDe(chave, id)])
  const arquivos: { ref: string; nome: string; bytes: Uint8Array; tipo: string }[] = []
  for (const a of anexos) {
    const bytes = await baixar(a.download_url, MAX)
    const tipo = bytes && tipoDe(bytes)
    if (bytes && tipo && tipo !== 'image/heic') arquivos.push({ ref: `${id}/${a.id}`, nome: a.filename ?? '', bytes, tipo })
  }
  for (const { user_id } of caixas)
    for (const a of arquivos.length > 0 ? arquivos : [null]) {
      const ref = a?.ref ?? id
      const novo = ok(await banco.from('fin_emails_vistos').upsert({ user_id, email_ref: ref }, { onConflict: 'user_id,email_ref', ignoreDuplicates: true }).select()) as unknown[]
      if (novo.length === 0) continue
      const caminho = a && `${user_id}/${crypto.randomUUID()}`
      let r: Recebido
      try {
        if (caminho) ok(await banco.storage.from(BALDE).upload(caminho, a.bytes, { contentType: a.tipo }))
        r = await guardar({
          user_id,
          origem: 'email',
          estado: 'lendo',
          descricao: email.subject?.trim().slice(0, 120) || null,
          data: hojeBR(),
          caminho,
          arquivo_nome: a && (a.nome.trim().slice(0, 120) || 'Conta'),
          remetente: remetenteDe(email.from),
          remetente_ok: remetenteCerto(email),
          email_ref: ref,
          email_texto: textoDe(email),
        })
      } catch (e) {
        if (caminho) await banco.storage.from(BALDE).remove([caminho])
        await banco.from('fin_emails_vistos').delete().eq('user_id', user_id).eq('email_ref', ref)
        throw e
      }
      EdgeRuntime.waitUntil(lerContaRecebida(r, a))
    }
  return new Response('ok')
}

async function lerDeNovo(user: string, id: string, novo: string | undefined): Promise<string> {
  const r = ok(await banco.from('fin_recebidos').select('*').eq('id', id).eq('user_id', user).maybeSingle()) as Recebido | null
  if (r?.origem === 'email' && !r.caminho) {
    ok(await banco.from('fin_recebidos').update({ estado: 'lendo', lendo_desde: new Date().toISOString(), erro: null }).eq('id', id))
    return await lerContaRecebida(r, null)
  }
  if (!r?.caminho) throw new Aviso('Este gasto não está mais na lista.', 404)
  const caminho = novo ?? r.caminho
  // o banco confere o dono de tudo, menos do caminho do arquivo
  if (!caminho.startsWith(`${user}/`) || caminho.includes('..')) throw new Aviso('Arquivo inválido.', 403)
  const bytes = new Uint8Array(await (ok(await banco.storage.from(BALDE).download(caminho)) as Blob).arrayBuffer())
  const tipo = tipoDe(bytes)
  if (!tipo) throw new Aviso('Só consigo ler foto, print ou PDF.')
  ok(await banco.from('fin_recebidos').update({ estado: 'lendo', lendo_desde: new Date().toISOString(), erro: null, caminho }).eq('id', id))
  if (caminho !== r.caminho) await banco.storage.from(BALDE).remove([r.caminho])
  return r.origem === 'email' ? await lerContaRecebida(r, { bytes, tipo }) : await ler({ ...r, caminho }, bytes, tipo)
}

async function usuarioDoSite(req: Request): Promise<string> {
  const { data } = await banco.auth.getUser(req.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '')
  if (!data.user) throw new Aviso('Entre no hub de novo.', 401)
  return data.user.id
}

async function exigirAdmin(user: string) {
  if (!ok(await banco.from('hub_admins').select('user_id').eq('user_id', user).maybeSingle())) throw new Aviso('Só quem administra o hub pode fazer isso.', 403)
}

async function atender(req: Request, campos: Map<string, string>, arquivos: File[]): Promise<string> {
  const chave = campos.get('chave')
  const user = chave ? (ok(await banco.rpc('fin_atalho_dono', { p_chave: chave })) as string | null) : await usuarioDoSite(req)
  if (!user) throw new Aviso('Esta chave não vale mais. Crie outra no hub, em Atalhos do iPhone.', 401)

  if (!chave && campos.get('acao') === 'ler') return await lerDeNovo(user, campos.get('id') ?? '', campos.get('caminho'))
  if (!chave && campos.get('acao') === 'fatura') return await fatura(user, arquivos, campos.get('nome') ?? '', campos.get('conta'))
  if (!chave && campos.get('acao') === 'ligar_email') {
    await exigirAdmin(user)
    const antigo = (ok(await banco.from('hub_receber').select('webhook_id').maybeSingle()) as { webhook_id: string } | null)?.webhook_id
    const dominio = (campos.get('dominio') ?? '').toLowerCase()
    const chaveResend = campos.get('chaveresend') ?? ''
    const r = await ligar(chaveResend, dominio, `${Deno.env.get('SUPABASE_URL')}/functions/v1/gastos`)
    if ('erro' in r) throw new Aviso(r.erro)
    ok(await banco.rpc('hub_receber_guardar', { p_dominio: dominio, p_chave: chaveResend, p_segredo: r.segredo, p_webhook: r.id }))
    if (antigo) await r.apagar(antigo)
    return 'Recebimento ligado.'
  }
  if (!chave && campos.get('acao') === 'testar') {
    await exigirAdmin(user)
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
  if (req.headers.has('svix-signature'))
    return await receberEmail(req).catch((e: Error) => (console.error('email:', e.message), new Response('tente de novo', { status: 500 })))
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
