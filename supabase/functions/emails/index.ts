// Envia os e-mails do hub pelo Resend.
// {acao: "rotina"}: chamada pelo banco de hora em hora, com o segredo do Vault em x-hub-cron.
// {acao: "teste", tipo}: chamada pela tela E-mails, com o login de quem está nela.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { deHoje, montarEmail, TIPOS, type Config, type Dados, type Email, type TipoEmail } from './conteudo.ts'

const chaves = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>
const banco = createClient(Deno.env.get('SUPABASE_URL')!, chaves.default ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const RESEND = Deno.env.get('RESEND_API_URL') ?? 'https://api.resend.com'

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const responder = (corpo: unknown, status = 200) => Response.json(corpo, { status, headers: CORS })

function ok<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data
}

function traduzir(status: number, msg: string): string {
  if (/domain is not verified/i.test(msg)) return 'O Resend ainda não reconhece esse domínio. Confira em resend.com/domains se ele aparece como verificado.'
  if (/only send testing emails/i.test(msg)) return 'Sem domínio verificado, o Resend só envia para o e-mail da sua própria conta.'
  if (/api key/i.test(msg)) return 'O Resend recusou a chave. Crie outra em resend.com/api-keys e salve de novo.'
  if (status === 429) return 'O limite de envios do Resend foi atingido. Tente mais tarde.'
  return `O Resend respondeu: ${msg}`
}

type Remetente = { nome: string; usuario: string; dominio: string; chave: string }

/** Remetente e chave são do hub, iguais para todos. Nulo enquanto o administrador não configurar. */
async function remetente(): Promise<Remetente | null> {
  const [linha, chave] = await Promise.all([banco.from('hub_email_remetente').select('nome, usuario, dominio').maybeSingle(), banco.rpc('hub_email_chave')])
  const r = ok(linha) as Omit<Remetente, 'chave'> | null
  const k = ok(chave) as string | null
  return r && k ? { ...r, chave: k } : null
}

async function enviar(c: Config, r: Remetente, e: Email, idempotencia: string) {
  const res = await fetch(`${RESEND}/emails`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${r.chave}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencia },
    body: JSON.stringify({
      from: `${r.nome} <${r.usuario}@${r.dominio}>`,
      to: c.para,
      subject: e.assunto,
      html: e.html,
      text: e.text,
      attachments: e.anexo ? [e.anexo] : undefined,
    }),
    signal: AbortSignal.timeout(20_000),
  })
  if (res.ok) return
  const corpo = (await res.json().catch(() => ({}))) as { name?: string; message?: string }
  // a tentativa anterior chegou ao Resend, só a resposta se perdeu
  if (corpo.name === 'invalid_idempotent_request') return
  throw new Error(traduzir(res.status, corpo.message ?? `erro ${res.status}`))
}

const dadosDe = async (user: string) => ok(await banco.rpc('fin_email_dados', { p_user: user })) as Dados

/** Envia o que for de hoje. Devolve true se deu tudo certo; senão, a rotina tenta de novo na hora seguinte. */
async function rotinaDe(c: Config, r: Remetente): Promise<boolean> {
  const d = await dadosDe(c.user_id)
  const feitos = ok(await banco.from('fin_email_envios').select('tipo').eq('user_id', c.user_id).eq('dia', d.hoje).neq('tipo', 'teste').is('erro', null)) as { tipo: string }[]
  let certo = true
  for (const tipo of deHoje(c, d)) {
    if (feitos.some((f) => f.tipo === tipo)) continue
    const email = montarEmail(tipo, c, d)
    if (!email) continue
    let erro: string | null = null
    try {
      // a chave de idempotência impede o Resend de mandar o mesmo e-mail duas vezes
      await enviar(c, r, email, `${c.user_id}/${tipo}/${d.hoje}`)
    } catch (e) {
      erro = (e as Error).message
      certo = false
    }
    ok(await banco.from('fin_email_envios').upsert({ user_id: c.user_id, tipo, dia: d.hoje, assunto: email.assunto, erro, created_at: new Date().toISOString() }, { onConflict: 'user_id,tipo,dia,unico' }))
    if (!erro && email.avisados?.length) {
      const limite_avisado = { ...c.limite_avisado, ...Object.fromEntries(email.avisados.map((id) => [id, d.hoje.slice(0, 7)])) }
      ok(await banco.from('fin_email_config').update({ limite_avisado }).eq('user_id', c.user_id))
    }
  }
  if (certo) ok(await banco.from('fin_email_config').update({ verificado_em: d.hoje }).eq('user_id', c.user_id))
  return certo
}

async function rotina() {
  const hora = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(new Date()))
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
  const configs = ok(
    await banco.from('fin_email_config').select('*').eq('ativo', true).lte('hora', hora).or(`verificado_em.is.null,verificado_em.lt.${hoje}`),
  ) as Config[]
  const r = await remetente()
  if (!r) return responder({ verificados: 0, falhas: 0 })
  let falhas = 0
  for (const c of configs) {
    try {
      if (!(await rotinaDe(c, r))) falhas++
    } catch (e) {
      falhas++
      console.error('rotina:', (e as Error).message)
    }
  }
  return responder({ verificados: configs.length, falhas })
}

async function teste(user: string, tipo: TipoEmail) {
  const c = ok(await banco.from('fin_email_config').select('*').eq('user_id', user).maybeSingle()) as Config | null
  if (!c) return responder({ erro: 'Salve as configurações antes de testar.' }, 400)
  const r = await remetente()
  if (!r) return responder({ erro: 'Falta salvar a chave do Resend. Quem administra o hub faz isso na tela E-mails.' }, 400)
  const d = await dadosDe(user)
  const email = montarEmail(tipo, { ...c, limite_avisado: {} }, d)
  if (!email) return responder({ vazio: true })
  email.assunto = `[Teste] ${email.assunto}`
  let erro: string | null = null
  try {
    await enviar(c, r, email, crypto.randomUUID())
  } catch (e) {
    erro = (e as Error).message
  }
  ok(await banco.from('fin_email_envios').insert({ user_id: user, tipo: 'teste', dia: d.hoje, assunto: email.assunto, erro }))
  return erro ? responder({ erro }, 400) : responder({ enviado: true, para: c.para })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
  try {
    const corpo = (await req.json().catch(() => ({}))) as { acao?: string; tipo?: TipoEmail }
    if (corpo.acao === 'rotina') {
      const segredo = req.headers.get('x-hub-cron')
      if (!segredo || !ok(await banco.rpc('fin_email_cron_ok', { p_segredo: segredo }))) return responder({ erro: 'Não autorizado.' }, 401)
      return await rotina()
    }
    if (corpo.acao === 'teste') {
      const token = req.headers.get('Authorization')?.replace(/^Bearer /, '') ?? ''
      const { data } = await banco.auth.getUser(token)
      if (!data.user) return responder({ erro: 'Entre no hub de novo para testar.' }, 401)
      if (!corpo.tipo || !TIPOS.includes(corpo.tipo)) return responder({ erro: 'Tipo de e-mail desconhecido.' }, 400)
      return await teste(data.user.id, corpo.tipo)
    }
    return responder({ erro: 'Ação desconhecida.' }, 400)
  } catch (e) {
    console.error((e as Error).message)
    return responder({ erro: 'Não consegui preparar o e-mail. Tente de novo.' }, 500)
  }
})
