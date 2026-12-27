// Monta os e-mails a partir de fin_email_dados. Não acessa rede nem banco.

export type TipoEmail = 'diario' | 'semanal' | 'mensal' | 'conferir' | 'lancar'
export const TIPOS: TipoEmail[] = ['diario', 'semanal', 'mensal', 'conferir', 'lancar']

export type Config = {
  user_id: string
  ativo: boolean
  /** nomes de contas e valores no texto; sem isso, o e-mail só diz quantos itens há */
  detalhes: boolean
  para: string[]
  hora: number
  vencer: boolean
  dias_antes: number[]
  atrasadas: boolean
  receber: boolean
  fatura_fechou: boolean
  limite: boolean
  limite_pct: number
  semanal: boolean
  semanal_dia: number
  mensal: boolean
  mensal_planilha: boolean
  conferir: boolean
  conferir_dia: number
  lancar: boolean
  lancar_dias: number
  limite_avisado: Record<string, string>
}

type Linha = {
  descricao: string
  tipo: 'entrada' | 'saida'
  valor: number
  falta: number
  vencimento: string
  terceiro: boolean
  conta_id: string | null
  fatura: string | null
}
type Mes = { mes: string; entradas: number; saidas: number; categorias: Record<string, number> }
export type Dados = {
  hoje: string
  abertas: Linha[]
  fechadas: Linha[]
  limites: { id: string; nome: string; limite: number; usado: number }[]
  contas: { nome: string; saldo: number }[]
  conferir: { id: string; nome: string; compras: number }[]
  ultimo: string | null
  mes: Mes
  anterior: Mes
  planilha: (string | number | null)[][]
}
export type Email = {
  assunto: string
  html: string
  text: string
  anexo?: { filename: string; content: string }
  /** cartões avisados do limite, para não repetir no mesmo mês */
  avisados?: string[]
  /** quantos itens há em cada parte, para a versão sem detalhes */
  partes?: { titulo: string; itens: number }[]
}

const SITE = 'https://financeiro.wagnergobbi.com.br'
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const moeda = (v: number) => brl.format(v).replace(/\u00a0/g, ' ')
const emDias = (data: string) => Date.parse(`${data}T00:00:00Z`) / 86_400_000
const diaSemana = (data: string) => new Date(`${data}T00:00:00Z`).getUTCDay()
const diaMes = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}`
const nomeMes = (data: string) => MESES[Number(data.slice(5, 7)) - 1]
const maiuscula = (s: string) => s[0].toUpperCase() + s.slice(1)
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function quando(venc: string, hoje: string): string {
  const d = emDias(venc) - emDias(hoje)
  if (d < 0) return `venceu ${diaMes(venc)}, há ${-d} ${d === -1 ? 'dia' : 'dias'}`
  if (d === 0) return 'vence hoje'
  if (d === 1) return `vence amanhã, ${diaMes(venc)}`
  return `vence ${DIAS[diaSemana(venc)]}, ${diaMes(venc)}`
}

type Item = { nome: string; detalhe?: string; valor?: string }
type Bloco = { titulo: string; cor: string; itens: Item[]; nota?: string }
const MANGA = '#ffc43d', ROSA = '#ffd2e0', CLARO = '#dce4ff', CEU = '#b4c5f8'

/** Tabelas e estilo embutido, porque é o que os leitores de e-mail entendem. */
function montar(assunto: string, titulo: string, blocos: Bloco[], link: { texto: string; url: string }, extra: Partial<Email> = {}): Email {
  const linha = (i: Item) => `<tr>
<td style="padding:10px 0;border-bottom:1px solid ${CLARO};font-size:16px;line-height:1.35"><strong>${esc(i.nome)}</strong>${i.detalhe ? `<br><span style="font-size:14px;color:#4d5880">${esc(i.detalhe)}</span>` : ''}</td>
<td align="right" style="padding:10px 0 10px 12px;border-bottom:1px solid ${CLARO};font-size:16px;font-weight:bold;white-space:nowrap">${i.valor ? esc(i.valor) : ''}</td></tr>`
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(assunto)}</title></head>
<body style="margin:0;padding:0;background:#eef1fa;color:#14204a;font-family:'Segoe UI',Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff">
<tr><td style="background:#1d3fbb;color:#ffffff;padding:24px"><div style="font-size:15px;font-weight:bold">Hub Pessoal</div><h1 style="margin:8px 0 0;font-size:30px;line-height:1.1">${esc(titulo)}</h1></td></tr>
<tr><td style="padding:24px">${blocos.map((b) => `<h2 style="margin:0 0 6px;padding:8px 12px;background:${b.cor};font-size:17px;line-height:1.3">${esc(b.titulo)}</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${b.itens.map(linha).join('')}</table>
${b.nota ? `<p style="margin:10px 0 0;font-size:15px;line-height:1.45">${esc(b.nota)}</p>` : ''}<div style="height:24px;line-height:24px">&nbsp;</div>`).join('')}
<a href="${esc(link.url)}" style="display:inline-block;background:${MANGA};color:#14204a;padding:13px 20px;font-size:16px;font-weight:bold;text-decoration:none">${esc(link.texto)}</a></td></tr>
<tr><td style="padding:0 24px 24px;font-size:13px;color:#4d5880">Para mudar ou desligar, abra <a href="${SITE}/financeiro/emails" style="color:#1d3fbb">E-mails no hub</a>.</td></tr>
</table></td></tr></table></body></html>`
  const text = [
    titulo,
    ...blocos.map((b) => [b.titulo, ...b.itens.map((i) => `- ${i.nome}${i.valor ? `: ${i.valor}` : ''}${i.detalhe ? ` (${i.detalhe})` : ''}`), b.nota].filter(Boolean).join('\n')),
    `${link.texto}: ${link.url}`,
    `Para mudar ou desligar: ${SITE}/financeiro/emails`,
  ].join('\n\n')
  // o que vem depois de ":" no título é valor
  const partes = blocos.map((b) => ({ titulo: b.titulo.split(':')[0], itens: b.itens.length }))
  return { assunto, html, text, partes, ...extra }
}

const total = (ls: Linha[]) => ls.reduce((a, l) => a + l.falta, 0)
const pagar = (d: Dados) => d.abertas.filter((l) => l.tipo === 'saida' && l.falta > 0)
const itemConta = (hoje: string) => (l: Linha): Item => ({
  nome: l.descricao,
  detalhe: l.tipo === 'entrada' ? quando(l.vencimento, hoje).replace('venceu', 'prevista para').replace(/^vence(?= )/, 'prevista para') : quando(l.vencimento, hoje),
  valor: moeda(l.falta),
})

/**
 * Aviso do dia: um e-mail só, e só quando há novidade. O que está atrasado avisa no dia seguinte ao
 * vencimento e depois uma vez por semana; quando avisa, lista todos os atrasados.
 */
function diario(c: Config, d: Dados): Email | null {
  const dias = (l: Linha) => emDias(l.vencimento) - emDias(d.hoje)
  const avisar = (l: Linha) => dias(l) === -1 || dias(l) % 7 === 0
  const item = itemConta(d.hoje)
  const blocos: Bloco[] = []

  const vencendo = c.vencer ? pagar(d).filter((l) => c.dias_antes.includes(dias(l))) : []
  if (vencendo.length > 0) blocos.push({ titulo: `A pagar: ${moeda(total(vencendo))}`, cor: MANGA, itens: vencendo.map(item) })

  // cartão de outra pessoa é pago em partes, em datas livres: não atrasa
  const atrasadas = c.atrasadas ? pagar(d).filter((l) => dias(l) < 0 && !l.terceiro) : []
  if (atrasadas.some(avisar)) {
    blocos.push({ titulo: `Atrasadas: ${moeda(total(atrasadas))}`, cor: ROSA, itens: atrasadas.map(item), nota: 'Já pagou? Marque como paga no hub para o aviso parar.' })
  }

  const receber = c.receber ? d.abertas.filter((l) => l.tipo === 'entrada' && !l.fatura && dias(l) < 0) : []
  if (receber.some(avisar)) blocos.push({ titulo: `Ainda não marcadas como recebidas: ${moeda(total(receber))}`, cor: CEU, itens: receber.map(item) })

  const fechadas = c.fatura_fechou ? d.fechadas.filter((l) => l.falta > 0) : []
  if (fechadas.length > 0) blocos.push({ titulo: fechadas.length === 1 ? 'Fatura fechou' : 'Faturas fecharam', cor: CLARO, itens: fechadas.map(item) })

  const mes = d.hoje.slice(0, 7)
  const limites = c.limite ? d.limites.filter((l) => l.usado >= (l.limite * c.limite_pct) / 100 && c.limite_avisado[l.id] !== mes) : []
  if (limites.length > 0) {
    blocos.push({
      titulo: 'Cartão perto do limite',
      cor: ROSA,
      itens: limites.map((l) => ({
        nome: l.nome,
        detalhe: l.usado > l.limite ? `passou ${moeda(l.usado - l.limite)} do limite de ${moeda(l.limite)}` : `restam ${moeda(l.limite - l.usado)} de ${moeda(l.limite)}`,
        valor: `${Math.round((l.usado / l.limite) * 100)}%`,
      })),
    })
  }
  if (blocos.length === 0) return null

  const resumo = [
    vencendo.length > 0 && (vencendo.length === 1 ? `${vencendo[0].descricao} ${quando(vencendo[0].vencimento, d.hoje)}` : `${vencendo.length} contas a pagar`),
    atrasadas.some(avisar) && (atrasadas.length === 1 ? '1 conta atrasada' : `${atrasadas.length} contas atrasadas`),
    receber.some(avisar) && (receber.length === 1 ? '1 entrada a confirmar' : `${receber.length} entradas a confirmar`),
    fechadas.length > 0 && `${fechadas[0].descricao} fechou em ${moeda(fechadas[0].falta)}`,
    limites.length > 0 && `${limites[0].nome} perto do limite`,
  ].filter(Boolean) as string[]
  return montar(maiuscula(resumo.slice(0, 2).join(' e ')), `Aviso de ${diaMes(d.hoje)}`, blocos, { texto: 'Abrir contas a pagar', url: `${SITE}/financeiro/a-pagar` }, { avisados: limites.map((l) => l.id) })
}

function semanal(_c: Config, d: Dados): Email {
  const fim = emDias(d.hoje) + 6
  const naSemana = (l: Linha) => emDias(l.vencimento) >= emDias(d.hoje) && emDias(l.vencimento) <= fim
  const contas = pagar(d).filter(naSemana)
  const entradas = d.abertas.filter((l) => l.tipo === 'entrada' && !l.fatura && naSemana(l))
  const saldo = d.contas.reduce((a, x) => a + x.saldo, 0)
  const item = itemConta(d.hoje)
  const blocos: Bloco[] = [
    contas.length > 0
      ? { titulo: `A pagar: ${moeda(total(contas))}`, cor: MANGA, itens: contas.map(item) }
      : { titulo: 'Nada vence nesta semana', cor: MANGA, itens: [] },
  ]
  if (entradas.length > 0) blocos.push({ titulo: `A receber: ${moeda(total(entradas))}`, cor: CEU, itens: entradas.map(item) })
  if (d.contas.length > 0) {
    blocos.push({
      titulo: `Saldo em contas: ${moeda(saldo)}`,
      cor: CLARO,
      itens: d.contas.map((x) => ({ nome: x.nome, valor: moeda(x.saldo) })),
      nota: contas.length + entradas.length > 0 ? `Depois do que está previsto na semana, ficam ${moeda(saldo - total(contas) + total(entradas))}.` : undefined,
    })
  }
  return montar(contas.length > 0 ? `Sua semana: ${moeda(total(contas))} a pagar` : 'Sua semana: nada a pagar', 'Sua semana', blocos, { texto: 'Abrir o hub', url: SITE })
}

function mensal(c: Config, d: Dados): Email {
  const m = d.mes, a = d.anterior
  const nome = nomeMes(m.mes), antes = nomeMes(a.mes)
  const havia = a.entradas > 0 || a.saidas > 0
  const comparar = (v: number, x: number) => {
    if (!havia) return undefined
    const dif = Math.round((v - x) * 100) / 100
    return dif === 0 ? `igual a ${antes}` : `${moeda(Math.abs(dif))} a ${dif > 0 ? 'mais' : 'menos'} que em ${antes}`
  }
  const sobra = m.entradas - m.saidas
  const categorias = Object.entries(m.categorias).sort((x, y) => y[1] - x[1]).slice(0, 6)
  const blocos: Bloco[] = [
    {
      titulo: sobra >= 0 ? `Sobraram ${moeda(sobra)}` : `Faltaram ${moeda(-sobra)}`,
      cor: sobra >= 0 ? MANGA : ROSA,
      itens: [
        { nome: 'Entradas', detalhe: comparar(m.entradas, a.entradas), valor: moeda(m.entradas) },
        { nome: 'Saídas', detalhe: comparar(m.saidas, a.saidas), valor: moeda(m.saidas) },
      ],
    },
  ]
  if (categorias.length > 0) {
    blocos.push({ titulo: 'Para onde foi o dinheiro', cor: CLARO, itens: categorias.map(([n, v]) => ({ nome: n, detalhe: comparar(v, a.categorias[n] ?? 0), valor: moeda(v) })) })
  }
  const planilha = c.mensal_planilha && d.planilha.length > 0
  if (planilha) blocos.at(-1)!.nota = `A planilha com os lançamentos de ${nome} está anexada.`
  return montar(
    `${maiuscula(nome)}: ${sobra >= 0 ? `sobraram ${moeda(sobra)}` : `faltaram ${moeda(-sobra)}`}`,
    `${maiuscula(nome)} de ${m.mes.slice(0, 4)}`,
    blocos,
    { texto: `Ver ${nome} no hub`, url: `${SITE}/financeiro?mes=${m.mes.slice(0, 7)}` },
    planilha ? { anexo: { filename: `lancamentos-${m.mes.slice(0, 7)}.csv`, content: base64(csv(d.planilha)) } } : {},
  )
}

const CABECALHO = ['Vencimento', 'Pago em', 'Data da compra', 'Tipo', 'Descrição', 'Categoria', 'Conta', 'Valor', 'Parcela', 'Etiquetas', 'Observação']
/** Formato que o Excel em português abre direto: ponto e vírgula, vírgula decimal e BOM. */
export function csv(linhas: Dados['planilha']): string {
  const celula = (v: string | number | null, i: number): string => {
    if (v == null) return ''
    if (i <= 2) return String(v).split('-').reverse().join('/')
    if (i === 3) return v === 'entrada' ? 'Entrada' : 'Saída'
    if (typeof v === 'number') return i === 7 ? v.toFixed(2).replace('.', ',') : String(v)
    const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v // o Excel trataria como fórmula
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return '\ufeff' + [CABECALHO.join(';'), ...linhas.map((l) => l.map(celula).join(';'))].join('\r\n')
}
function base64(s: string): string {
  let b = ''
  for (const x of new TextEncoder().encode(s)) b += String.fromCharCode(x)
  return btoa(b)
}

function conferir(_c: Config, d: Dados): Email | null {
  if (d.conferir.length === 0) return null
  return montar(
    'Hora de conferir o cartão de outra pessoa',
    'Conferir as compras',
    [{
      titulo: 'Cartão de outra pessoa',
      cor: MANGA,
      itens: d.conferir.map((x) => ({ nome: x.nome, detalhe: x.compras === 0 ? 'tudo conferido até hoje' : `${x.compras} ${x.compras === 1 ? 'compra' : 'compras'} por conferir` })),
      nota: 'Na tela Cartões, use “Conferir fatura” e marque as compras que batem.',
    }],
    { texto: 'Abrir Cartões', url: `${SITE}/financeiro/cartoes?cartao=${d.conferir[0].id}` },
  )
}

const semLancar = (d: Dados) => (d.ultimo ? emDias(d.hoje) - emDias(d.ultimo) : 0)
function lancar(_c: Config, d: Dados): Email {
  const n = semLancar(d)
  return montar(
    n > 0 ? `${n} ${n === 1 ? 'dia' : 'dias'} sem lançar nada` : 'Lembrete para lançar seus gastos',
    'Lance seus gastos',
    [{
      titulo: d.ultimo ? `Último lançamento em ${diaMes(d.ultimo)}` : 'Nenhum lançamento ainda',
      cor: MANGA,
      itens: [],
      nota: 'Aproveite para registrar o que gastou de lá para cá, enquanto ainda lembra.',
    }],
    { texto: 'Lançar agora', url: `${SITE}/financeiro/lancamentos` },
  )
}

const MONTAR: Record<TipoEmail, (c: Config, d: Dados) => Email | null> = { diario, semanal, mensal, conferir, lancar }
/** E-mail com os dados de hoje, seja ou não o dia dele. Nulo quando não há o que dizer. */
export function montarEmail(tipo: TipoEmail, c: Config, d: Dados): Email | null {
  const email = MONTAR[tipo](c, d)
  return email && !c.detalhes ? semDetalhes(tipo, email) : email
}

/** O mesmo aviso sem nomes de contas, valores ou planilha. */
function semDetalhes(tipo: TipoEmail, cheio: Email): Email {
  const nota = 'Os detalhes estão no hub.'
  const abrir = { texto: 'Abrir o hub', url: SITE }
  if (tipo === 'diario' || tipo === 'semanal') {
    const itens = cheio.partes!
      .filter((p) => p.titulo !== 'Saldo em contas')
      .map((p) => ({ nome: p.titulo, valor: p.itens > 0 ? `${p.itens} ${p.itens === 1 ? 'item' : 'itens'}` : undefined }))
    const titulo = tipo === 'diario' ? 'Você tem avisos no hub' : 'Sua semana'
    return montar(titulo, titulo, [{ titulo: 'Para ver no hub', cor: MANGA, itens, nota }], abrir, { avisados: cheio.avisados })
  }
  if (tipo === 'mensal') return montar('O resumo do mês está pronto', 'Resumo do mês', [{ titulo: 'O mês terminou', cor: MANGA, itens: [], nota }], abrir)
  if (tipo === 'conferir') return montar(cheio.assunto, 'Conferir as compras', [{ titulo: 'Cartão de outra pessoa', cor: MANGA, itens: [], nota }], { texto: 'Abrir Cartões', url: `${SITE}/financeiro/cartoes` })
  return cheio // o lembrete de lançar não tem nomes nem valores
}

/** Quais e-mails são de hoje. */
export function deHoje(c: Config, d: Dados): TipoEmail[] {
  const dia = Number(d.hoje.slice(8))
  const n = semLancar(d)
  return TIPOS.filter((t) => ({
    diario: true, // decide pelo conteúdo
    semanal: c.semanal && diaSemana(d.hoje) === c.semanal_dia,
    mensal: c.mensal && dia === 1,
    conferir: c.conferir && dia === c.conferir_dia,
    lancar: c.lancar && n > 0 && n % c.lancar_dias === 0,
  })[t])
}
