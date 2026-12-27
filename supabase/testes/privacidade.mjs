// Teste de privacidade: a Bia tenta ler, mudar, apagar e usar tudo o que é da Ana. Só passa se nada funcionar.
// Roda contra o Supabase local, nunca contra o de verdade:
//   npx supabase start && npm run teste:privacidade
// Tabela nova no banco sem dados de teste aqui faz o teste falhar, para ninguém esquecer dela.
import { execFileSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'

const env = JSON.parse(execFileSync('npx', ['supabase', 'status', '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
const URL_API = env.API_URL
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(URL_API)) throw new Error('Só rode contra o Supabase local.')
const semSessao = { auth: { persistSession: false } }
const chefe = createClient(URL_API, env.SECRET_KEY ?? env.SERVICE_ROLE_KEY, semSessao)

const falhas = []
let feitos = 0
const conferir = (certo, oque) => (feitos++, certo || falhas.push(oque))
const ok = ({ data, error }, oque) => {
  if (error) throw new Error(`${oque}: ${error.message}`)
  return data
}

async function pessoa(nome) {
  const email = `${nome}-${Date.now()}@exemplo.test`
  const { user } = ok(await chefe.auth.admin.createUser({ email, password: 'senha-de-teste-123', email_confirm: true }), nome)
  const c = createClient(URL_API, env.PUBLISHABLE_KEY ?? env.ANON_KEY, semSessao)
  ok(await c.auth.signInWithPassword({ email, password: 'senha-de-teste-123' }), nome)
  return { id: user.id, email, c }
}

/** Uma linha de cada tabela, como o site grava. */
async function preencher(c) {
  const linhas = {}
  const por = async (tabela, linha) => (linhas[tabela] = ok(await c.from(tabela).insert(linha).select().single(), tabela))
  const conta = await por('fin_contas', { nome: 'Banco', tipo: 'corrente', saldo_inicial: 1000 })
  const outra = ok(await c.from('fin_contas').insert({ nome: 'Reserva', tipo: 'poupanca' }).select().single(), 'reserva')
  const cartao = ok(await c.from('fin_contas').insert({ nome: 'Cartão', tipo: 'cartao_credito', dia_fechamento: 3, dia_vencimento: 10, de_terceiro: true }).select().single(), 'cartão')
  const categoria = await por('fin_categorias', { nome: 'Mercado', tipo: 'saida' })
  const parc = await por('fin_parcelamentos', { descricao: 'Geladeira', valor_total: 100, num_parcelas: 2, data_primeira: '2026-01-10' })
  await por('fin_assinaturas', { conta_id: cartao.id, descricao: 'Música', valor: 20, dia: 5, data_inicio: '2026-01-05' })
  const lanc = await por('fin_lancamentos', { tipo: 'saida', descricao: 'Feira', valor: 50, data_vencimento: '2026-01-10', data_pagamento: '2026-01-10', conta_id: conta.id, categoria_id: categoria.id, parcelamento_id: parc.id })
  await por('fin_faturas', { conta_id: cartao.id, fatura: '2026-02-01', data_fechamento: '2026-02-01' })
  await por('fin_pagamentos_cartao', { conta_id: cartao.id, valor: 10, data: '2026-01-20', conta_pagamento_id: conta.id })
  const cofre = await por('fin_cofrinhos', { nome: 'Viagem' })
  await por('fin_cofrinho_movs', { cofrinho_id: cofre.id, tipo: 'guardar', valor: 30, data: '2026-01-11', conta_id: conta.id })
  await por('fin_transferencias', { origem_id: conta.id, destino_id: outra.id, valor: 5, data: '2026-01-12' })
  ok(await c.from('fin_email_config').insert({ para: ['ana@exemplo.test'] }), 'fin_email_config')
  linhas.fin_email_config = ok(await c.from('fin_email_config').select().single(), 'fin_email_config')
  const lista = await por('compras_listas', { nome: 'Só minha' })
  await por('compras_itens', { lista_id: lista.id, nome: 'Presente' })
  return { linhas, lista, conta, outra, cartao, categoria, parc, lanc, cofre }
}

const ana = await pessoa('ana')
const bia = await pessoa('bia')
const da = await preencher(ana.c)
const db = await preencher(bia.c)

// comprovante da Ana, com arquivo
const caminho = `${ana.id}/${crypto.randomUUID()}`
const png = new Blob([Uint8Array.from([137, 80, 78, 71])], { type: 'image/png' })
ok(await ana.c.storage.from('comprovantes').upload(caminho, png), 'arquivo')
da.linhas.fin_comprovantes = ok(await ana.c.from('fin_comprovantes').insert({ lancamento_id: da.lanc.id, nome: 'nota.png', caminho }).select().single(), 'fin_comprovantes')
// linhas que só o banco grava
da.linhas.fin_email_envios = ok(await chefe.from('fin_email_envios').insert({ user_id: ana.id, tipo: 'teste', dia: '2026-01-10', assunto: 'segredo' }).select().single(), 'fin_email_envios')

// 1. toda tabela e view publicada pela API: a Bia só vê o que é dela, e quem não entrou não vê nada
const api = await (await fetch(`${URL_API}/rest/v1/`, { headers: { apikey: env.SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SERVICE_ROLE_KEY}` } })).json()
const DO_HUB = ['hub_admins', 'hub_email_remetente', 'hub_grupos', 'hub_membros', 'hub_convites'] // testadas à parte, nos itens 5 e 6
const tabelas = Object.keys(api.definitions)
conferir(tabelas.length > 10, 'a lista de tabelas da API veio vazia')
const visitante = createClient(URL_API, env.PUBLISHABLE_KEY ?? env.ANON_KEY, semSessao)
for (const t of tabelas) {
  const anonimo = await visitante.from(t).select('*')
  conferir(anonimo.error || anonimo.data.length === 0, `${t}: visível sem login`)
  if (DO_HUB.includes(t)) continue
  if (t === 'fin_saldos') {
    const saldos = ok(await bia.c.from(t).select('*'), t)
    conferir(saldos.length === 3 && !saldos.some((s) => [da.conta.id, da.outra.id, da.cartao.id].includes(s.conta_id)), `${t}: saldo da Ana visível`)
    continue
  }
  const linha = da.linhas[t]
  if (!linha) {
    falhas.push(`${t}: tabela sem dados neste teste; inclua em preencher()`)
    continue
  }
  const vistas = ok(await bia.c.from(t).select('*'), t)
  conferir(vistas.every((l) => l.user_id === bia.id), `${t}: a Bia lê linhas da Ana`)
  // 2. mudar e apagar
  await bia.c.from(t).update({ user_id: bia.id }).eq('user_id', ana.id)
  await bia.c.from(t).delete().eq('user_id', ana.id)
  // 3. gravar em nome da Ana
  const { user_id: _, ...resto } = linha
  if ('id' in resto) resto.id = crypto.randomUUID()
  const falsa = await bia.c.from(t).insert({ ...resto, user_id: ana.id })
  conferir(falsa.error, `${t}: a Bia grava em nome da Ana`)
  // dar uma linha própria para a Ana
  const dada = await bia.c.from(t).update({ user_id: ana.id }).eq('user_id', bia.id).select()
  conferir(dada.error || dada.data.length === 0, `${t}: a Bia passa uma linha para a Ana`)
}
for (const [t, linha] of Object.entries(da.linhas)) {
  let q = chefe.from(t).select('*').eq('user_id', ana.id)
  if (linha.id) q = q.eq('id', linha.id)
  const depois = ok(await q, t)
  conferir(depois.length >= 1, `${t}: a linha da Ana sumiu ou mudou de dono`)
}

// 4. usar coisas da Ana nas próprias linhas
const nega = async (oque, consulta) => conferir((await consulta).error, oque)
const lanc = { tipo: 'saida', descricao: 'x', valor: 1, data_vencimento: '2026-01-10' }
await nega('lançamento na conta da Ana', bia.c.from('fin_lancamentos').insert({ ...lanc, conta_id: da.conta.id }))
await nega('lançamento na categoria da Ana', bia.c.from('fin_lancamentos').insert({ ...lanc, categoria_id: da.categoria.id }))
await nega('lançamento no parcelamento da Ana', bia.c.from('fin_lancamentos').insert({ ...lanc, parcelamento_id: da.parc.id }))
await nega('compra recorrente no cartão da Ana', bia.c.from('fin_assinaturas').insert({ conta_id: da.cartao.id, descricao: 'x', valor: 1, dia: 1, data_inicio: '2026-01-01' }))
await nega('fatura no cartão da Ana', bia.c.from('fin_faturas').insert({ conta_id: da.cartao.id, fatura: '2026-03-01', data_fechamento: '2026-03-01' }))
await nega('pagamento no cartão da Ana', bia.c.from('fin_pagamentos_cartao').insert({ conta_id: da.cartao.id, valor: 1, data: '2026-01-01' }))
await nega('pagamento pela conta da Ana', bia.c.from('fin_pagamentos_cartao').insert({ conta_id: db.cartao.id, conta_pagamento_id: da.conta.id, valor: 1, data: '2026-01-01' }))
await nega('cofrinho da Ana', bia.c.from('fin_cofrinho_movs').insert({ cofrinho_id: da.cofre.id, tipo: 'inicial', valor: 1, data: '2026-01-01' }))
await nega('cofrinho com a conta da Ana', bia.c.from('fin_cofrinho_movs').insert({ cofrinho_id: db.cofre.id, conta_id: da.conta.id, tipo: 'guardar', valor: 1, data: '2026-01-01' }))
await nega('transferência para a Ana', bia.c.from('fin_transferencias').insert({ origem_id: db.conta.id, destino_id: da.conta.id, valor: 1, data: '2026-01-01' }))
await nega('item na lista da Ana', bia.c.from('compras_itens').insert({ lista_id: da.lista.id, nome: 'x' }))
await nega('item na lista da Ana pela função', bia.c.rpc('compras_adicionar', { p_lista: da.lista.id, p_nome: 'Presente' }))
await nega('comprovante no lançamento da Ana', bia.c.from('fin_comprovantes').insert({ lancamento_id: da.lanc.id, nome: 'x', caminho: `${bia.id}/x` }))
// funções do banco
await bia.c.rpc('fin_mudar_fechamento', { p_conta: da.cartao.id, p_fatura: '2026-02-01', p_data: null })
await bia.c.rpc('fin_cancelar_assinatura', { p_id: da.linhas.fin_assinaturas.id, p_desde: '2026-01-01' })
conferir(ok(await chefe.from('fin_faturas').select('*').eq('conta_id', da.cartao.id), 'faturas').length === 1, 'a Bia mudou o fechamento do cartão da Ana')
conferir(ok(await chefe.from('fin_assinaturas').select('cancelada_em').eq('id', da.linhas.fin_assinaturas.id).single(), 'assinatura').cancelada_em === null, 'a Bia cancelou a compra recorrente da Ana')
for (const [f, args] of [['fin_email_dados', { p_user: ana.id }], ['fin_email_mes', { p_user: ana.id, p_mes: '2026-01-01' }], ['fin_email_linhas', { p_user: ana.id, p_de: '2026-01-01', p_ate: '2026-12-31' }], ['hub_email_chave', {}], ['fin_email_cron_ok', { p_segredo: 'x' }], ['fin_email_disparar', {}]])
  await nega(`função ${f} liberada`, bia.c.rpc(f, args))
// arquivos
const pasta = bia.c.storage.from('comprovantes')
await nega('baixar o comprovante da Ana', pasta.download(caminho))
await nega('criar link do comprovante da Ana', pasta.createSignedUrl(caminho, 60))
await nega('enviar arquivo para a pasta da Ana', pasta.upload(`${ana.id}/invasor`, png))
await pasta.remove([caminho])
conferir(!(await ana.c.storage.from('comprovantes').download(caminho)).error, 'a Bia apagou o comprovante da Ana')
conferir((ok(await pasta.list(ana.id), 'lista')).length === 0, 'a Bia lista os arquivos da Ana')

// 5. administração do hub: a Bia não é administradora nem consegue virar
conferir(ok(await bia.c.rpc('hub_sou_admin'), 'admin') === false, 'usuário novo nasceu administrador')
await nega('a Bia virou administradora', bia.c.from('hub_admins').insert({ user_id: bia.id }))
await nega('a Bia trocou a chave do Resend', bia.c.rpc('fin_email_salvar_chave', { p_chave: 're_1234567890abc' }))
await nega('a Bia gravou o remetente', bia.c.from('hub_email_remetente').insert({ dominio: 'exemplo.test' }))
for (const t of ['hub_admins', 'hub_email_remetente']) conferir(ok(await bia.c.from(t).select('*'), t).length === 0, `${t}: visível para quem não administra`)

// 6. grupo: a Ana e o Caio ligam as contas; a Bia fica de fora
const caio = await pessoa('caio')
ok(await ana.c.rpc('hub_convidar', { p_email: caio.email, p_nome: 'Ana' }), 'convidar')
const [convite] = ok(await caio.c.from('hub_convites').select('*'), 'convite')
conferir(convite?.de_nome === 'Ana', 'o convite não chegou ao Caio')
conferir(ok(await bia.c.from('hub_convites').select('*'), 'convites').length === 0, 'a Bia vê o convite do Caio')
await nega('a Bia aceitou o convite do Caio', bia.c.rpc('hub_aceitar_convite', { p_id: convite.id, p_nome: 'Bia' }))
await nega('a Ana aceitou o próprio convite', ana.c.rpc('hub_aceitar_convite', { p_id: convite.id, p_nome: 'Ana' }))
await bia.c.rpc('hub_apagar_convite', { p_id: convite.id })
ok(await caio.c.rpc('hub_aceitar_convite', { p_id: convite.id, p_nome: 'Caio' }), 'aceitar')
const grupo = ok(await ana.c.rpc('hub_meu_grupo'), 'grupo')
conferir(grupo && grupo === ok(await caio.c.rpc('hub_meu_grupo'), 'grupo'), 'a Ana e o Caio não ficaram no mesmo grupo')
conferir(ok(await bia.c.rpc('hub_meu_grupo'), 'grupo') === null, 'a Bia tem grupo')
for (const t of ['hub_grupos', 'hub_membros', 'hub_convites']) {
  conferir(ok(await bia.c.from(t).select('*'), t).length === 0, `${t}: a Bia vê o grupo dos outros`)
  await nega(`${t}: gravação direta liberada`, bia.c.from(t).insert(t === 'hub_membros' ? { grupo_id: grupo, user_id: bia.id, nome: 'Bia' } : {}))
}
await nega('a Ana entrou em dois grupos', ana.c.rpc('hub_convidar', { p_email: bia.email, p_nome: 'Ana' }))
// estar no grupo não abre o financeiro
for (const t of tabelas.filter((t) => t.startsWith('fin_')))
  conferir(ok(await caio.c.from(t).select('*'), t).length === 0, `${t}: o Caio vê o que é só da Ana`)

// 7. listas de compras: a compartilhada é dos dois; a outra continua só da Ana
const dosDois = ok(await ana.c.from('compras_listas').insert({ nome: 'Mercado', grupo_id: grupo }).select().single(), 'lista dos dois')
await nega('a Bia criou lista no grupo dos outros', bia.c.from('compras_listas').insert({ nome: 'x', grupo_id: grupo }))
await nega('a Bia pôs item na lista dos dois', bia.c.rpc('compras_adicionar', { p_lista: dosDois.id, p_nome: 'x' }))
ok(await ana.c.rpc('compras_adicionar', { p_lista: dosDois.id, p_nome: 'Leite', p_quantidade: '2' }), 'item')
const listasDoCaio = ok(await caio.c.from('compras_listas').select('*'), 'listas')
conferir(listasDoCaio.length === 1 && listasDoCaio[0].id === dosDois.id, 'o Caio não vê só a lista dos dois')
const itensDoCaio = ok(await caio.c.from('compras_itens').select('*'), 'itens')
conferir(itensDoCaio.length === 1 && itensDoCaio[0].nome === 'Leite', 'o Caio não vê só os itens da lista dos dois')
ok(await caio.c.from('compras_itens').update({ estado: 'carrinho' }).eq('id', itensDoCaio[0].id), 'marcar')
await bia.c.rpc('compras_terminar', { p_itens: [itensDoCaio[0].id] })
const leite = async () => ok(await ana.c.from('compras_itens').select('*').eq('lista_id', dosDois.id).single(), 'leite')
conferir((await leite()).estado === 'carrinho', 'o Caio não marcou, ou a Bia terminou a compra dos outros')
ok(await caio.c.rpc('compras_terminar', { p_itens: [itensDoCaio[0].id] }), 'terminar')
ok(await caio.c.rpc('compras_adicionar', { p_lista: dosDois.id, p_nome: 'leite' }), 'de novo')
const denovo = await leite()
conferir(denovo.estado === 'comprar' && denovo.vezes === 1 && denovo.quantidade === '2', 'o produto repetido não voltou para a lista')
await nega('o Caio passou o item para outra lista', caio.c.from('compras_itens').update({ lista_id: da.lista.id }).eq('id', denovo.id))
// só quem criou muda ou apaga a lista
await caio.c.from('compras_listas').update({ nome: 'x', grupo_id: null }).eq('id', dosDois.id)
await caio.c.from('compras_listas').delete().eq('id', dosDois.id)
const intacta = ok(await ana.c.from('compras_listas').select('*').eq('id', dosDois.id), 'lista')[0]
conferir(intacta?.nome === 'Mercado' && intacta.grupo_id === grupo, 'o Caio mudou ou apagou a lista da Ana')
// contas separadas: a lista fica com quem criou
ok(await caio.c.rpc('hub_encerrar_grupo'), 'separar')
conferir(ok(await caio.c.from('compras_listas').select('*'), 'listas').length === 0, 'separado, o Caio ainda vê a lista da Ana')
conferir(ok(await caio.c.from('compras_itens').select('*'), 'itens').length === 0, 'separado, o Caio ainda vê os itens da Ana')
conferir(ok(await ana.c.from('compras_listas').select('*'), 'listas').length === 2, 'separada, a Ana perdeu uma lista')

await chefe.storage.from('comprovantes').remove([caminho])
for (const p of [ana, bia, caio]) await chefe.auth.admin.deleteUser(p.id)

if (falhas.length) {
  console.error(`${falhas.length} falhas de privacidade:\n- ${falhas.join('\n- ')}`)
  process.exit(1)
}
console.log(`Privacidade: ${feitos} verificações, ${tabelas.length} tabelas, nenhuma falha.`)
