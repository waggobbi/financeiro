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
const chaveAna = ok(await ana.c.rpc('fin_atalho_criar', { p_nome: 'iPhone' }), 'chave do atalho')
da.linhas.fin_atalhos = ok(await ana.c.from('fin_atalhos').select().single(), 'fin_atalhos')
const recebido = (quem, resto) => chefe.from('fin_recebidos').insert({ user_id: quem.id, origem: 'apple_pay', descricao: 'Presente', valor: 10, data: '2026-01-10', ...resto }).select().single()
da.linhas.fin_recebidos = ok(await recebido(ana, { cartao: 'Cartão da Ana', conta_id: da.conta.id }), 'fin_recebidos')
da.linhas.fin_cartoes_vistos = ok(await chefe.from('fin_cartoes_vistos').insert({ user_id: ana.id, nome: 'cartão', conta_id: da.conta.id }).select().single(), 'fin_cartoes_vistos')
const importacao = (quem, resto) => chefe.from('fin_importacoes').insert({ user_id: quem.id, estado: 'pronta', arquivo_nome: 'fatura.pdf', ...resto }).select().single()
da.linhas.fin_importacoes = ok(await importacao(ana, { conta_id: da.cartao.id, itens: [{ descricao: 'Presente' }] }), 'fin_importacoes')

// contas por e-mail
const LINHA = '836200000013874500481237456789012345567890123456'
const enderecoAna = ok(await ana.c.rpc('fin_caixa_criar'), 'endereço')
ok(await ana.c.from('fin_caixas').update({ senhas: ['12345'] }).eq('user_id', ana.id), 'senhas')
da.linhas.fin_caixas = ok(await ana.c.from('fin_caixas').select().single(), 'fin_caixas')
conferir(da.linhas.fin_caixas.endereco === enderecoAna && da.linhas.fin_caixas.senhas[0] === '12345', 'a caixa da Ana não ficou guardada')
da.linhas.fin_remetentes = ok(await chefe.from('fin_remetentes').insert({ user_id: ana.id, email: 'luz@exemplo.test' }).select().single(), 'fin_remetentes')

// 1. toda tabela e view publicada pela API: a Bia só vê o que é dela, e quem não entrou não vê nada
const api = await (await fetch(`${URL_API}/rest/v1/`, { headers: { apikey: env.SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SERVICE_ROLE_KEY}` } })).json()
const DO_HUB = ['hub_admins', 'hub_receber', 'fin_emails_vistos', 'hub_email_remetente', 'hub_grupos', 'hub_membros', 'hub_convites', 'hub_ia', 'hub_ia_leituras', 'nos_gastos', 'nos_contas_casa', 'nos_acertos', 'nos_passagens'] // testadas à parte, nos itens 5 a 9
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
// gastos para conferir e chaves dos atalhos
conferir(!JSON.stringify(da.linhas.fin_atalhos).includes(chaveAna), 'o banco guardou a chave do atalho aberta')
conferir(ok(await chefe.rpc('fin_atalho_dono', { p_chave: chaveAna }), 'dono') === ana.id, 'a chave da Ana não leva à Ana')
conferir(ok(await chefe.rpc('fin_atalho_dono', { p_chave: 'wmos_errada' }), 'dono') === null, 'chave inventada foi aceita')
await nega('a Bia lançou o gasto da Ana', bia.c.rpc('fin_recebido_lancado', { p_id: da.linhas.fin_recebidos.id, p_lancamento: null, p_conta: null }))
const daBia = ok(await recebido(bia, { cartao: 'Cartão da Ana' }), 'gasto da Bia')
await nega('gasto da Bia na conta da Ana', recebido(bia, { conta_id: da.conta.id }))
await nega('a Bia juntou o gasto da Ana ao dela', bia.c.rpc('fin_recebido_juntar', { p_fica: daBia.id, p_sai: da.linhas.fin_recebidos.id }))
await nega('a Bia juntou o dela ao da Ana', bia.c.rpc('fin_recebido_juntar', { p_fica: da.linhas.fin_recebidos.id, p_sai: daBia.id }))
await nega('a Bia levou o gasto para um lançamento da Ana', bia.c.rpc('fin_recebido_lancado', { p_id: daBia.id, p_lancamento: da.lanc.id, p_conta: null }))
ok(await bia.c.rpc('fin_recebido_lancado', { p_id: daBia.id, p_lancamento: db.lanc.id, p_conta: da.conta.id }), 'lançar o da Bia')
conferir(ok(await bia.c.from('fin_cartoes_vistos').select('*'), 'vistos').length === 0, 'a Bia ligou um cartão à conta da Ana')
for (const [f, args] of [['fin_atalho_dono', { p_chave: chaveAna }], ['hub_ia_chave', {}], ['hub_ia_reservar', { p_user: bia.id }]])
  await nega(`função ${f} liberada`, bia.c.rpc(f, args))
// contas por e-mail
await nega('fin_emails_vistos: visível', bia.c.from('fin_emails_vistos').select('*'))
const contaDe = (quem, resto) => recebido(quem, { origem: 'email', descricao: 'Luz', valor: 187.45, data: '2026-01-15', conta_tipo: 'luz', codigo_barras: LINHA, remetente: 'luz@exemplo.test', remetente_ok: true, ...resto })
const contaAna = ok(await contaDe(ana), 'conta da Ana')
const contaBia = ok(await contaDe(bia), 'conta da Bia')
const luz = async (p) => ok(await p.c.from('fin_lancamentos').insert({ ...lanc, descricao: 'Luz', valor: 200 }).select().single(), 'luz')
const [luzAna, luzBia] = [await luz(ana), await luz(bia)]
await nega('a Bia usou a conta que chegou para a Ana', bia.c.rpc('fin_recebido_prevista', { p_id: contaAna.id, p_lancamento: luzBia.id }))
await nega('a Bia preencheu a conta prevista da Ana', bia.c.rpc('fin_recebido_prevista', { p_id: contaBia.id, p_lancamento: luzAna.id }))
await bia.c.from('fin_recebidos').update({ codigo_barras: null }).eq('id', contaAna.id)
await nega('o site mudou o remetente', ana.c.from('fin_recebidos').update({ remetente_ok: true }).eq('id', contaAna.id))
await nega('o site escolheu o próprio endereço', ana.c.from('fin_caixas').update({ endereco: 'facil-de-adivinhar' }).eq('user_id', ana.id))
ok(await ana.c.rpc('fin_recebido_prevista', { p_id: contaAna.id, p_lancamento: luzAna.id }), 'preencher a prevista')
const paga = ok(await ana.c.from('fin_lancamentos').select('*').eq('id', luzAna.id).single(), 'luz da Ana')
conferir(Number(paga.valor) === 187.45 && paga.data_vencimento === '2026-01-15' && paga.codigo_barras === LINHA && paga.conta_tipo === 'luz', 'a conta prevista não recebeu os dados da que chegou')
await nega('a mesma conta foi usada duas vezes', ana.c.rpc('fin_recebido_prevista', { p_id: contaAna.id, p_lancamento: luzAna.id }))
for (const [f, args] of [['hub_receber_segredos', {}], ['hub_receber_guardar', { p_dominio: 'x.test', p_chave: 'x', p_segredo: 'x', p_webhook: 'x' }]])
  await nega(`função ${f} liberada`, bia.c.rpc(f, args))
// faturas importadas
const daFatura = ok(await importacao(bia, {}), 'fatura da Bia')
const compraLida = { tipo: 'saida', descricao: 'Livro', valor: 30, data: '2026-01-05', forma: 'avista' }
const importar = (id, conta, item = {}) => bia.c.rpc('fin_importar_fatura', { p_id: id, p_conta: conta, p_fatura: '2026-02-01', p_itens: [compraLida, { ...compraLida, ...item }] })
await nega('fatura da Bia no cartão da Ana', bia.c.from('fin_importacoes').update({ conta_id: da.cartao.id }).eq('id', daFatura.id))
await nega('a Bia lançou no cartão da Ana', importar(daFatura.id, da.cartao.id))
await nega('a Bia lançou a fatura da Ana', importar(da.linhas.fin_importacoes.id, db.cartao.id))
await nega('a Bia lançou com a categoria da Ana', importar(daFatura.id, db.cartao.id, { categoria_id: da.categoria.id }))
const livros = async () => ok(await bia.c.from('fin_lancamentos').select('id, parcela_num, fatura').eq('descricao', 'Livro').order('fatura'), 'livros')
conferir((await livros()).length === 0, 'importação que falhou deixou compra pela metade')
ok(await importar(daFatura.id, db.cartao.id, { forma: 'parcelado', parcela: 3, parcelas: 5 }), 'importar')
await nega('a mesma fatura foi lançada duas vezes', importar(daFatura.id, db.cartao.id))
conferir(JSON.stringify((await livros()).filter((l) => l.parcela_num).map((l) => [l.parcela_num, l.fatura])) === '[[3,"2026-02-01"],[4,"2026-03-01"],[5,"2026-04-01"]]', 'as parcelas importadas não foram para as faturas certas')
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
await nega('hub_ia_leituras: visível', bia.c.from('hub_ia_leituras').select('*'))
await nega('a Bia trocou a chave da IA', bia.c.rpc('hub_ia_salvar_chave', { p_chave: 'sk-ant-api03-123456789012345678901234' }))
await bia.c.from('hub_ia').update({ limite_mes: 5000 }).eq('unico', true)
conferir(ok(await chefe.from('hub_ia').select('limite_mes').single(), 'hub_ia').limite_mes !== 5000, 'a Bia mudou o limite de leituras')
ok(await chefe.rpc('hub_receber_guardar', { p_dominio: 'contas.exemplo.test', p_chave: 're_1234567890', p_segredo: 'whsec_eA==', p_webhook: 'w' }), 'recebimento')
for (const t of ['hub_admins', 'hub_email_remetente', 'hub_ia', 'hub_receber']) conferir(ok(await bia.c.from(t).select('*'), t).length === 0, `${t}: visível para quem não administra`)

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
// a foto: cada um troca só a própria, e só o grupo vê
const foto = 'data:image/png;base64,iVBORw0KGgo='
ok(await ana.c.rpc('hub_guardar_foto', { p_foto: foto }), 'foto')
const fotos = ok(await caio.c.from('hub_membros').select('nome, foto'), 'fotos')
conferir(fotos.find((m) => m.nome === 'Ana')?.foto === foto, 'o Caio não vê a foto da Ana')
conferir(fotos.find((m) => m.nome === 'Caio')?.foto === null, 'a foto da Ana foi para o Caio')
await nega('a Bia guardou foto sem grupo', bia.c.rpc('hub_guardar_foto', { p_foto: foto }))
await nega('foto que não é imagem foi aceita', ana.c.rpc('hub_guardar_foto', { p_foto: 'javascript:alert(1)' }))
await nega('a Ana entrou em dois grupos', ana.c.rpc('hub_convidar', { p_email: bia.email, p_nome: 'Ana' }))
// estar no grupo não abre o financeiro
for (const t of tabelas.filter((t) => t.startsWith('fin_') && !DO_HUB.includes(t)))
  conferir(ok(await caio.c.from(t).select('*'), t).length === 0, `${t}: o Caio vê o que é só da Ana`)

// 7. Nós: a Ana paga R$ 200,01 do mercado, com conta, categoria e observação que são só dela
const hojeBR = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
const mercado = { p_id: null, p_descricao: 'Mercado', p_valor: 200.01, p_vencimento: hojeBR, p_pagamento: hojeBR, p_de_quem: 'metade', p_conta: da.conta.id, p_categoria: da.categoria.id, p_observacao: 'segredo', p_etiquetas: ['segredo'] }
const saldoAna = async () => Number(ok(await ana.c.from('fin_saldos').select('saldo').eq('conta_id', da.conta.id).single(), 'saldo').saldo)
const antes = await saldoAna()
const gasto = ok(await ana.c.rpc('nos_salvar_gasto', mercado), 'gasto')
ok(await ana.c.rpc('nos_salvar_conta_casa', { p_id: null, p_descricao: 'Aluguel', p_valor: 600, p_primeiro: hojeBR, p_dia: null, p_eu_pago: false, p_de_quem: 'metade' }), 'conta da casa')
ok(await ana.c.rpc('nos_registrar_acerto', { p_recebi: true, p_valor: 50, p_data: hojeBR, p_conta: da.conta.id }), 'acerto')
const quase = (a, b) => Math.abs(a - b) < 0.001
const parteDe = async (p) => ok(await p.c.from('fin_lancamentos').select('*').eq('nos_gasto_id', gasto).single(), 'parte')
const [parteAna, parteCaio] = [await parteDe(ana), await parteDe(caio)]
conferir(quase(Number(parteAna.valor) + Number(parteCaio.valor), 200.01), 'as partes não fecham com o total')
conferir(quase((await saldoAna()) - antes, -200.01 + 50), 'o saldo da Ana não bate com o que saiu e entrou')
conferir(parteCaio.conta_id === null && parteCaio.categoria_id === null && parteCaio.observacao === null && parteCaio.etiquetas.length === 0, 'o Caio recebeu dado que é só da Ana')

for (const t of ['nos_gastos', 'nos_contas_casa', 'nos_acertos']) {
  const doCaio = ok(await caio.c.from(t).select('*'), t)
  conferir(doCaio.length > 0, `${t}: o Caio não vê o que é dos dois`)
  conferir(!JSON.stringify(doCaio).includes('segredo') && !JSON.stringify(doCaio).includes(da.conta.id), `${t}: mostra dado que é só da Ana`)
  conferir(ok(await bia.c.from(t).select('*'), t).length === 0, `${t}: a Bia vê o que é da Ana e do Caio`)
  for (const [quem, p] of [['a Bia', bia], ['o Caio', caio]]) {
    const { id: _, ...linha } = doCaio[0]
    await nega(`${t}: ${quem} grava direto`, p.c.from(t).insert(linha))
    await nega(`${t}: ${quem} muda direto`, p.c.from(t).update({ grupo_id: grupo }).eq('id', doCaio[0].id))
    await nega(`${t}: ${quem} apaga direto`, p.c.from(t).delete().eq('id', doCaio[0].id))
  }
}
// o Caio está no grupo, mas só vê a própria parte no financeiro
for (const t of tabelas.filter((t) => t.startsWith('fin_') && t !== 'fin_saldos' && !DO_HUB.includes(t)))
  conferir(ok(await caio.c.from(t).select('*'), t).every((l) => l.user_id === caio.id), `${t}: o Caio vê linhas da Ana`)
conferir(ok(await caio.c.from('fin_saldos').select('*'), 'fin_saldos').length === 0, 'fin_saldos: o Caio vê saldo da Ana')

// só quem lançou corrige
const [contaCasa] = ok(await caio.c.from('nos_contas_casa').select('*'), 'conta da casa')
const [acerto] = ok(await caio.c.from('nos_acertos').select('*'), 'acerto')
const aluguel = ok(await caio.c.from('nos_gastos').select('*').eq('conta_casa_id', contaCasa.id).order('competencia'), 'aluguel')
conferir(aluguel.length === 13, `o aluguel gerou ${aluguel.length} meses, e não 13`)
// a anual vence de 12 em 12 meses e a parcelada acaba
const daCasa = async (nome) => ok(await caio.c.from('nos_gastos').select('*').eq('descricao', nome).order('competencia'), nome)
const novaConta = { p_id: null, p_valor: 100, p_primeiro: hojeBR, p_dia: 1, p_eu_pago: true, p_de_quem: 'metade' }
ok(await ana.c.rpc('nos_salvar_conta_casa', { ...novaConta, p_descricao: 'Seguro', p_intervalo: 12 }), 'seguro')
ok(await ana.c.rpc('nos_salvar_conta_casa', { ...novaConta, p_descricao: 'IPTU', p_parcelas: 10 }), 'iptu')
ok(await ana.c.rpc('nos_gerar'), 'gerar de novo')
const [seguro, iptu] = [await daCasa('Seguro'), await daCasa('IPTU')]
conferir(seguro.length === 2 && Number(seguro[1].competencia.slice(0, 4)) === Number(seguro[0].competencia.slice(0, 4)) + 1 && seguro[1].competencia.slice(4) === seguro[0].competencia.slice(4), 'o seguro não ficou anual')
conferir(iptu.length === 10 && iptu.every((g, i) => g.parcela_num === i + 1 && g.num_parcelas === 10), 'o IPTU não ficou com 10 parcelas')
for (const g of [...seguro, ...iptu]) conferir(ok(await bia.c.from('nos_gastos').select('id').eq('id', g.id), 'gasto').length === 0, 'a Bia vê a conta da casa')
for (const [quem, p] of [['a Bia', bia], ['o Caio', caio]]) {
  await nega(`${quem} corrige o gasto da Ana`, p.c.rpc('nos_salvar_gasto', { ...mercado, p_id: gasto, p_valor: 1, p_conta: null, p_categoria: null }))
  await nega(`${quem} apaga o gasto da Ana`, p.c.rpc('nos_apagar_gasto', { p_id: gasto }))
  await nega(`${quem} desfaz o pagamento da Ana`, p.c.rpc('nos_desfazer_pagamento', { p_id: gasto }))
  await nega(`${quem} encerra a conta da Ana`, p.c.rpc('nos_encerrar_conta_casa', { p_id: contaCasa.id }))
  await nega(`${quem} muda a conta da Ana`, p.c.rpc('nos_salvar_conta_casa', { p_id: contaCasa.id, p_descricao: 'x', p_valor: 1, p_primeiro: null, p_dia: 1, p_eu_pago: true, p_de_quem: 'eu' }))
}
await nega('a Bia pede correção', bia.c.rpc('nos_pedir_correcao', { p_id: gasto, p_mensagem: 'x' }))
await nega('a Bia paga o aluguel', bia.c.rpc('nos_pagar', { p_id: aluguel[0].id, p_valor: 600, p_data: hojeBR, p_conta: null }))
await nega('a Bia confirma o acerto', bia.c.rpc('nos_confirmar_acerto', { p_id: acerto.id, p_conta: null }))
await nega('a Bia apaga o acerto', bia.c.rpc('nos_apagar_acerto', { p_id: acerto.id }))
await nega('a Ana confirma o próprio registro', ana.c.rpc('nos_confirmar_acerto', { p_id: acerto.id, p_conta: null }))
await nega('o Caio paga pela conta da Ana', caio.c.rpc('nos_pagar', { p_id: aluguel[0].id, p_valor: 600, p_data: hojeBR, p_conta: da.conta.id }))
await nega('o Caio confirma com a conta da Ana', caio.c.rpc('nos_confirmar_acerto', { p_id: acerto.id, p_conta: da.conta.id }))
await nega('o Caio lança na categoria da Ana', caio.c.rpc('nos_salvar_gasto', { ...mercado, p_conta: null }))
for (const [f, args] of [['nos_espelhar', { p_id: gasto }], ['nos_usar_conta', { p_id: gasto, p_conta: null }], ['nos_acerto_conta', { p_id: acerto.id, p_conta: null }], ['nos_exige_eu', {}]])
  await nega(`função ${f} liberada`, caio.c.rpc(f, args))
// a parte que está no financeiro não muda por fora, só o que é de cada um
await nega('o Caio muda o valor da própria parte', caio.c.from('fin_lancamentos').update({ valor: 1 }).eq('id', parteCaio.id))
await nega('o Caio apaga a própria parte', caio.c.from('fin_lancamentos').delete().eq('id', parteCaio.id))
await nega('a Bia forja uma parte', bia.c.from('fin_lancamentos').insert({ ...lanc, nos_gasto_id: gasto }))
await nega('a Ana apaga o que adiantou', ana.c.from('fin_transferencias').delete().eq('nos_gasto_id', gasto))
ok(await caio.c.from('fin_lancamentos').update({ observacao: 'minha nota' }).eq('id', parteCaio.id), 'observação do Caio')

// pedir correção, corrigir, pagar o aluguel e confirmar o acerto
ok(await caio.c.rpc('nos_pedir_correcao', { p_id: gasto, p_mensagem: 'foram 180' }), 'correção')
ok(await ana.c.rpc('nos_salvar_gasto', { ...mercado, p_id: gasto, p_valor: 180 }), 'corrigir')
const corrigido = ok(await caio.c.from('nos_gastos').select('*').eq('id', gasto).single(), 'corrigido')
conferir(corrigido.correcao === null && Number(corrigido.valor_anterior) === 200.01, 'a correção não ficou registrada')
const parteNova = await parteDe(caio)
conferir(Number(parteNova.valor) === 90 && parteNova.observacao === 'minha nota', 'a parte do Caio não acompanhou a correção')
ok(await caio.c.rpc('nos_pagar', { p_id: aluguel[0].id, p_valor: 620, p_data: hojeBR, p_conta: null }), 'aluguel')
await nega('o aluguel foi pago duas vezes', ana.c.rpc('nos_pagar', { p_id: aluguel[0].id, p_valor: 620, p_data: hojeBR, p_conta: null }))
// a fatura que chegou para o Caio acerta a conta prevista dos dois
const seguinte = aluguel[1]
const lancSeguinte = ok(await caio.c.from('fin_lancamentos').select('*').eq('nos_gasto_id', seguinte.id).single(), 'aluguel seguinte')
const contaCaio = ok(await contaDe(caio, { valor: 640, data: seguinte.data_vencimento }), 'conta do Caio')
ok(await caio.c.rpc('fin_recebido_prevista', { p_id: contaCaio.id, p_lancamento: lancSeguinte.id }), 'prevista dos dois')
const acertada = ok(await ana.c.from('nos_gastos').select('*').eq('id', seguinte.id).single(), 'conta acertada')
conferir(Number(acertada.valor) === 640 && acertada.codigo_barras === LINHA, 'a conta dos dois não recebeu os dados da que chegou')
conferir(Number(ok(await ana.c.from('fin_lancamentos').select('valor').eq('nos_gasto_id', seguinte.id).single(), 'parte').valor) === 320, 'a parte da Ana não acompanhou a conta que chegou')
ok(await caio.c.rpc('nos_confirmar_acerto', { p_id: acerto.id, p_conta: null }), 'confirmar')
await nega('o Caio apagou um acerto confirmado da Ana', caio.c.rpc('nos_apagar_acerto', { p_id: acerto.id }))
// gasto que é todo do Caio: sai da conta da Ana, mas não é gasto dela
const saldoAntes = await saldoAna()
const farmacia = ok(await ana.c.rpc('nos_salvar_gasto', { ...mercado, p_descricao: 'Farmácia', p_valor: 30, p_de_quem: 'outro' }), 'farmácia')
conferir(quase((await saldoAna()) - saldoAntes, -30), 'o gasto do Caio não saiu da conta da Ana')
conferir(ok(await ana.c.from('fin_lancamentos').select('id').eq('nos_gasto_id', farmacia), 'farmácia').length === 0, 'o gasto do Caio contou como gasto da Ana')
ok(await ana.c.rpc('nos_apagar_gasto', { p_id: farmacia }), 'apagar')
conferir(quase(await saldoAna(), saldoAntes), 'apagar o gasto não devolveu o saldo')

// 8. listas de compras: a compartilhada é dos dois; a outra continua só da Ana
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
// 9. compras compartilhadas: cada um lança no próprio cartão e marca o que é dos dois
const um = async (c, t, filtro, oque) => ok(await c.from(t).select('*').match(filtro).single(), oque)
const novoCartao = async (p, nome) => ok(await p.c.from('fin_contas').insert({ nome, tipo: 'cartao_credito', dia_fechamento: 3, dia_vencimento: 10, limite: 5000 }).select().single(), nome)
const doCaio = await novoCartao(caio, 'Cartão do Caio')
const meuDaAna = await novoCartao(ana, 'Roxinho')
const bancoCaio = ok(await caio.c.from('fin_contas').insert({ nome: 'Banco do Caio', tipo: 'corrente', saldo_inicial: 1000 }).select().single(), 'banco do Caio')
const compra = (conta, descricao, valor, resto = {}) => ({ tipo: 'saida', descricao, valor, data_compra: hojeBR, data_vencimento: hojeBR, conta_id: conta, ...resto })
const lancar = async (p, linha) => ok(await p.c.from('fin_lancamentos').insert(linha).select().single(), linha.descricao)
const de = async (p, descricao) => ok(await p.c.from('fin_lancamentos').select('*').eq('descricao', descricao).order('data_vencimento'), descricao)
const mesDe = (d, n) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 10)
const ontem = new Date(Date.parse(hojeBR) - 864e5).toISOString().slice(0, 10)
const amanha = new Date(Date.parse(hojeBR) + 864e5).toISOString().slice(0, 10)

// vale para os dois lados: metade com valor ímpar, toda do outro e a que ninguém mais vê
for (const [quem, dono, outro, cartao] of [['do Caio', caio, ana, doCaio], ['da Ana', ana, caio, meuDaAna]]) {
  const secreta = await lancar(dono, compra(cartao.id, `Secreta ${quem}`, 70, { observacao: 'segredo' }))
  const pizza = await lancar(dono, compra(cartao.id, `Pizza ${quem}`, 60.01, { nos_de_quem: 'metade', observacao: 'segredo' }))
  const livro = await lancar(dono, compra(cartao.id, `Livro ${quem}`, 35, { nos_de_quem: 'outro' }))
  conferir(secreta.nos_gasto_id === null && (await de(outro, secreta.descricao)).length === 0, `a compra privada ${quem} apareceu para o outro`)
  conferir(!JSON.stringify(ok(await outro.c.from('nos_gastos').select('*'), 'gastos')).includes('Secreta'), `a compra privada ${quem} foi para o Nós`)
  conferir(quase(Number(pizza.valor) + Number((await de(outro, pizza.descricao))[0]?.valor), 60.01) && Number(pizza.valor_compra) === 60.01, `a pizza ${quem} não fecha`)
  conferir(Number(livro.valor) === 0 && Number(livro.valor_compra) === 35, `o livro ${quem} contou como gasto de quem pagou`)
  const [copia] = await de(outro, livro.descricao)
  conferir(copia && Number(copia.valor) === 35 && copia.nos_espelho && copia.conta_id === null && copia.fatura === null, `o livro ${quem} não chegou direito`)
  conferir(copia.observacao === null && (await de(outro, pizza.descricao))[0].observacao === null, `a observação ${quem} vazou`)
  conferir(copia.data_vencimento === livro.data_vencimento, `a parte do livro ${quem} caiu em outro mês`)
  for (const [oque, m] of [['valor', { valor: 1 }], ['marca', { nos_de_quem: 'metade' }], ['pagamento', { data_pagamento: hojeBR }], ['cópia', { nos_espelho: false }]])
    await nega(`quem não lançou mudou ${oque} do livro ${quem}`, outro.c.from('fin_lancamentos').update(m).eq('id', copia.id))
  await nega(`quem não lançou apagou o livro ${quem}`, outro.c.from('fin_lancamentos').delete().eq('id', copia.id))
  ok(await outro.c.from('fin_lancamentos').update({ observacao: 'minha nota', etiquetas: ['casa'] }).eq('id', copia.id), 'nota')
  conferir((await um(dono.c, 'fin_lancamentos', { id: livro.id }, 'livro')).observacao === null, `a nota sobre o livro ${quem} vazou`)
}
conferir(ok(await bia.c.from('nos_gastos').select('id'), 'gastos').length === 0, 'a Bia vê as compras compartilhadas')
const [pizza] = await de(caio, 'Pizza do Caio')
const [livro] = await de(caio, 'Livro do Caio')

// marca que não vale: conta comum, cartão de outra pessoa e quem não tem ninguém ligado
for (const [oque, p, conta] of [['conta comum', ana, da.conta.id], ['cartão de outra pessoa', ana, da.cartao.id], ['sem ligação', bia, db.cartao.id]]) {
  const l = await lancar(p, compra(conta, 'Marca à toa', 10, { nos_de_quem: 'metade' }))
  conferir(l.nos_de_quem === null && l.nos_gasto_id === null && Number(l.valor) === 10, `a marca valeu em ${oque}`)
  ok(await p.c.from('fin_lancamentos').delete().eq('id', l.id), 'limpar')
}
await nega('forjar uma cópia', caio.c.from('fin_lancamentos').insert(compra(doCaio.id, 'x', 1, { nos_espelho: true })))
await nega('a Bia forjou uma compra do grupo', bia.c.from('fin_lancamentos').insert(compra(db.cartao.id, 'x', 1, { nos_gasto_id: pizza.nos_gasto_id, nos_de_quem: 'metade' })))
await nega('a gravação de gasto aceitou compra de cartão', caio.c.rpc('nos_apagar_gasto', { p_id: pizza.nos_gasto_id }))
await nega('pagar pelo Nós aceitou compra de cartão', ana.c.rpc('nos_pagar', { p_id: pizza.nos_gasto_id, p_valor: 1, p_data: hojeBR, p_conta: null }))
await nega('o Caio excluiu um cartão com compra compartilhada', caio.c.from('fin_contas').delete().eq('id', doCaio.id))
await nega('o Caio disse que o cartão é de outra pessoa', caio.c.from('fin_contas').update({ de_terceiro: true, limite: null }).eq('id', doCaio.id))
for (const [quem, p] of [['a Bia', bia], ['a Ana', ana]]) {
  await nega(`${quem} gravou em nome do Caio pela função`, p.c.rpc('nos_cartao_gravar', { r: { ...pizza, descricao: 'x' } }))
  await p.c.rpc('nos_cartao_levar', { p_lancamento: pizza.id })
  await p.c.rpc('nos_apagar_solto', { p_gasto: pizza.nos_gasto_id })
}
conferir((await de(ana, 'Pizza do Caio')).length === 1, 'a pizza sumiu')
for (const [f, args] of [['nos_cartao_copiar', { r: pizza }], ['nos_cartao_apagou', { r: pizza }], ['nos_cartao_acompanhar', { p_conta: doCaio.id }], ['nos_entra_em', { p_conta_dono: doCaio.id, p_fatura: pizza.fatura, p_compra: hojeBR, p_recorrente: false }]])
  await nega(`função ${f} liberada`, ana.c.rpc(f, args))

// pedir correção, corrigir, desmarcar e marcar de novo
ok(await ana.c.rpc('nos_pedir_correcao', { p_id: pizza.nos_gasto_id, p_mensagem: 'foram 90' }), 'pedir')
ok(await caio.c.from('fin_lancamentos').update({ valor: 45, valor_compra: 90 }).eq('id', pizza.id), 'corrigir')
const pizzaNova = await um(ana.c, 'nos_gastos', { id: pizza.nos_gasto_id }, 'pizza')
conferir(Number(pizzaNova.valor) === 90 && Number(pizzaNova.valor_anterior) === 60.01 && pizzaNova.correcao === null, 'a correção da pizza não ficou registrada')
conferir(Number((await de(ana, 'Pizza do Caio'))[0].valor) === 45, 'a parte da Ana não acompanhou a correção')
const remedio = await lancar(caio, compra(doCaio.id, 'Remédio', 20, { nos_de_quem: 'metade' }))
ok(await caio.c.from('fin_lancamentos').update({ valor: 20, valor_compra: null, nos_de_quem: null }).eq('id', remedio.id), 'desmarcar')
const remedioSo = await um(caio.c, 'fin_lancamentos', { id: remedio.id }, 'remédio')
conferir(Number(remedioSo.valor) === 20 && remedioSo.valor_compra === null && remedioSo.nos_gasto_id === null, 'desmarcar não devolveu o valor cheio')
conferir((await de(ana, 'Remédio')).length === 0 && ok(await ana.c.from('nos_gastos').select('id').eq('descricao', 'Remédio'), 'remédio').length === 0, 'a compra desmarcada continuou com a Ana')

// parcelada e recorrente
const parcCaio = ok(await caio.c.from('fin_parcelamentos').insert({ descricao: 'Sofá', valor_total: 200, num_parcelas: 4, data_primeira: hojeBR, conta_id: doCaio.id }).select().single(), 'sofá')
for (let i = 0; i < 4; i++) await lancar(caio, compra(doCaio.id, 'Sofá', 50, { nos_de_quem: 'metade', fatura: mesDe(pizza.fatura, i), parcelamento_id: parcCaio.id, parcela_num: i + 1 }))
const sofaAna = await de(ana, 'Sofá')
conferir(sofaAna.length === 4 && sofaAna.every((l, i) => Number(l.valor) === 25 && l.parcela_num === i + 1 && l.nos_parcelas === 4), 'as parcelas não chegaram à Ana')
const streaming = ok(await caio.c.from('fin_assinaturas').insert({ conta_id: doCaio.id, descricao: 'Streaming', valor: 40, dividida: true, nos_de_quem: 'metade', dia: Number(hojeBR.slice(8)), data_inicio: hojeBR }).select().single(), 'streaming')
conferir((await de(ana, 'Streaming')).length > 10 && (await de(ana, 'Streaming')).every((l) => Number(l.valor) === 20 && l.nos_recorrente), 'a compra recorrente não chegou à Ana')

// fatura, vencimento, nome do cartão e pagamento chegam à outra pessoa
const iguais = async (quando) => {
  const campos = (ls) => JSON.stringify(ls.map((l) => [l.nos_gasto_id ?? l.id, l.data_vencimento, l.data_pagamento]))
  const c = ok(await caio.c.from('fin_lancamentos').select('*').eq('conta_id', doCaio.id).not('nos_de_quem', 'is', null).order('nos_gasto_id'), 'c')
  const a = ok(await ana.c.from('fin_lancamentos').select('*').eq('nos_espelho', true).order('nos_gasto_id'), 'a')
  const g = ok(await ana.c.from('nos_gastos').select('*').eq('cartao_nome', (await um(caio.c, 'fin_contas', { id: doCaio.id }, 'cartão')).nome).is('apagado_em', null).order('id'), 'g')
  conferir(c.length > 15 && campos(a) === campos(c) && campos(g) === campos(c), `${quando}, os dois lados ficaram diferentes`)
}
await iguais('ao lançar')
ok(await caio.c.from('fin_contas').update({ dia_vencimento: 12, nome: 'Laranjinha' }).eq('id', doCaio.id), 'vencimento')
await iguais('ao mudar o cartão')
const antecipou = await caio.c.rpc('fin_mudar_fechamento', { p_conta: doCaio.id, p_fatura: pizza.fatura, p_data: ontem })
if (!antecipou.error) {
  conferir((await um(ana.c, 'nos_gastos', { id: pizza.nos_gasto_id }, 'pizza')).fatura === mesDe(pizza.fatura, 1), 'antecipar o fechamento não moveu a compra')
  await iguais('ao antecipar o fechamento')
}
const noCaio = async () => ok(await caio.c.from('fin_lancamentos').select('*').eq('conta_id', doCaio.id), 'fatura do Caio')
const faturaAtual = (await um(caio.c, 'fin_lancamentos', { id: pizza.id }, 'pizza')).fatura
const cheia = (await noCaio()).filter((l) => l.fatura === faturaAtual).reduce((a, l) => a + Number(l.valor_compra ?? l.valor), 0)
ok(await caio.c.from('fin_lancamentos').update({ data_pagamento: hojeBR, conta_pagamento_id: bancoCaio.id }).eq('conta_id', doCaio.id).eq('fatura', faturaAtual), 'pagar')
conferir(quase(Number((await um(caio.c, 'fin_saldos', { conta_id: bancoCaio.id }, 'saldo')).saldo), 1000 - cheia), 'a fatura paga não saiu cheia da conta do Caio')
await iguais('ao pagar a fatura')
conferir(!JSON.stringify(ok(await ana.c.from('fin_lancamentos').select('*'), 'tudo')).includes(bancoCaio.id), 'a Ana vê de que conta o Caio pagou')
conferir(quase(await saldoAna(), saldoAntes), 'compra no cartão do Caio mexeu no saldo da Ana')

// apagar e cancelar levam a cópia junto; a compra que já contava fica riscada
ok(await caio.c.from('fin_lancamentos').delete().eq('id', livro.id), 'apagar')
conferir((await de(ana, 'Livro do Caio')).length === 0 && (await um(ana.c, 'nos_gastos', { id: livro.nos_gasto_id }, 'livro')).apagado_em, 'o livro apagado não ficou riscado')
ok(await caio.c.from('fin_parcelamentos').delete().eq('id', parcCaio.id), 'apagar sofá')
conferir((await de(ana, 'Sofá')).length === 0, 'as parcelas apagadas ficaram com a Ana')
ok(await caio.c.rpc('fin_cancelar_assinatura', { p_id: streaming.id, p_desde: amanha }), 'cancelar')
conferir((await de(ana, 'Streaming')).every((l) => l.data_pagamento) && (await de(ana, 'Streaming')).length === (await de(caio, 'Streaming')).length, 'a cobrança cancelada ficou com a Ana')

// fatura importada com a marca em cada compra, pela mesma função da tela
const daImportacao = ok(await importacao(caio, {}), 'fatura do Caio')
const lida = { ...compraLida, data: hojeBR }
ok(await caio.c.rpc('fin_importar_fatura', { p_id: daImportacao.id, p_conta: doCaio.id, p_fatura: mesDe(pizza.fatura, 2), p_itens: [
  { ...lida, descricao: 'Imp privada', nos_de_quem: null },
  { ...lida, descricao: 'Imp metade', nos_de_quem: 'metade' },
  { ...lida, descricao: 'Imp outro', nos_de_quem: 'outro' },
  { ...lida, descricao: 'Imp parcelada', nos_de_quem: 'metade', forma: 'parcelado', parcela: 2, parcelas: 4 },
  { ...lida, descricao: 'Imp todo mês', nos_de_quem: 'metade', forma: 'recorrente' },
] }), 'importar com marca')
for (const [nome, minha, dela, vezes] of [['Imp privada', 30, null, 0], ['Imp metade', 15, 15, 1], ['Imp outro', 0, 30, 1], ['Imp parcelada', 15, 15, 3], ['Imp todo mês', 15, 15, null]]) {
  const [c, a] = [await de(caio, nome), await de(ana, nome)]
  conferir(c.length > 0 && c.every((l) => Number(l.valor) === minha && (dela === null || Number(l.valor_compra) === 30)), `${nome}: a parte do Caio não é a combinada`)
  conferir(a.length === (vezes ?? c.length) && a.every((l) => Number(l.valor) === dela), `${nome}: a parte da Ana não é a combinada`)
}
await iguais('ao importar a fatura')

// 10. a Ana passa ao Caio o que lançou em um "cartão de outra pessoa"
const jantar = await lancar(ana, compra(da.cartao.id, 'Jantar', 50.01, { valor_compra: 100.01, observacao: 'segredo', categoria_id: da.categoria.id }))
const surpresa = await lancar(ana, compra(da.cartao.id, 'Surpresa', 40))
const parcAna = ok(await ana.c.from('fin_parcelamentos').insert({ descricao: 'Cama', valor_total: 100, num_parcelas: 4, data_primeira: hojeBR, conta_id: da.cartao.id }).select().single(), 'cama')
for (let i = 0; i < 4; i++) await lancar(ana, compra(da.cartao.id, 'Cama', 25, { valor_compra: 50, fatura: mesDe(jantar.fatura, i), parcelamento_id: parcAna.id, parcela_num: i + 1 }))
const partesAna = async () => ok(await ana.c.from('fin_lancamentos').select('id, descricao, valor').in('descricao', ['Jantar', 'Surpresa', 'Cama', 'Música']).order('id'), 'partes')
const partesAntes = await partesAna()
await nega('a Bia passou o cartão da Ana', bia.c.rpc('nos_passar_cartao', { p_conta: da.cartao.id }))
await nega('o Caio passou o cartão da Ana', caio.c.rpc('nos_passar_cartao', { p_conta: da.cartao.id }))
await nega('a Ana passou um cartão que é dela', ana.c.rpc('nos_passar_cartao', { p_conta: meuDaAna.id }))
ok(await ana.c.rpc('nos_passar_cartao', { p_conta: da.cartao.id, p_fora: [surpresa.id] }), 'passar')
const passagem = ok(await caio.c.from('nos_passagens').select('*').single(), 'passagem')
conferir(ok(await bia.c.from('nos_passagens').select('*'), 'nos_passagens').length === 0, 'nos_passagens: a Bia vê a passagem')
await nega('nos_passagens: gravação direta', caio.c.from('nos_passagens').update({ fora: [] }).eq('id', passagem.id))
conferir((await de(caio, 'Jantar')).length === 0, 'as compras passaram sem o Caio aceitar')
const vistas = ok(await caio.c.rpc('nos_passagem_ver', { p_id: passagem.id }), 'ver')
conferir(vistas.length === 3 && !JSON.stringify(vistas).match(/Surpresa|segredo/) && vistas.find((v) => v.descricao === 'Cama').vezes === 4, 'a lista da passagem não é a combinada')
conferir((ok(await bia.c.rpc('nos_passagem_ver', { p_id: passagem.id }), 'ver')).length === 0, 'a Bia vê a lista da passagem')
for (const [quem, p, conta] of [['a Bia', bia, db.cartao.id], ['a própria Ana', ana, meuDaAna.id], ['o Caio, com o cartão da Ana,', caio, meuDaAna.id], ['o Caio, com uma conta comum,', caio, bancoCaio.id]])
  await nega(`${quem} aceitou a passagem`, p.c.rpc('nos_passagem_aceitar', { p_id: passagem.id, p_conta: conta }))
const outroDoCaio = await novoCartao(caio, 'Platina')
ok(await caio.c.rpc('nos_passagem_aceitar', { p_id: passagem.id, p_conta: outroDoCaio.id }), 'aceitar')
conferir(JSON.stringify(await partesAna()) === JSON.stringify(partesAntes), 'passar as compras mudou a parte da Ana')
const [jantarAna] = await de(ana, 'Jantar')
conferir(jantarAna.observacao === 'segredo' && jantarAna.categoria_id === da.categoria.id && jantarAna.nos_espelho && jantarAna.conta_id === null, 'a Ana perdeu a nota ou a categoria')
const platina = ok(await caio.c.from('fin_lancamentos').select('*').eq('conta_id', outroDoCaio.id), 'platina')
const jantarCaio = platina.find((l) => l.descricao === 'Jantar')
conferir(Number(jantarCaio?.valor) === 50 && Number(jantarCaio.valor_compra) === 100.01 && jantarCaio.nos_de_quem === 'metade' && jantarCaio.fatura === jantar.fatura, 'o jantar não chegou certo ao Caio')
conferir(!JSON.stringify(platina).includes('segredo') && !platina.some((l) => l.descricao === 'Surpresa' || l.categoria_id), 'o Caio recebeu o que era só da Ana')
conferir(platina.filter((l) => l.descricao === 'Cama' && l.parcelamento_id && l.parcelamento_id !== parcAna.id).length === 4, 'as parcelas não ficaram com o Caio')
const musicaCaio = platina.filter((l) => l.descricao === 'Música')
conferir(musicaCaio.length === partesAntes.filter((l) => l.descricao === 'Música').length && musicaCaio.every((l) => Number(l.valor) === 0 && Number(l.valor_compra) === 20 && l.assinatura_id), 'a recorrente não passou certo')
conferir(musicaCaio.every((l) => (l.data_vencimento < hojeBR) === (l.data_pagamento !== null)), 'fatura vencida não entrou como paga')
conferir(ok(await ana.c.from('fin_pagamentos_cartao').select('*'), 'pagamentos').length === 0 && ok(await caio.c.from('nos_acertos').select('*').eq('valor', 10), 'acertos').length === 1, 'o pagamento antigo não foi para o Nós')
conferir(quase(await saldoAna(), saldoAntes) && ok(await ana.c.from('nos_passagens').select('*'), 'passagens').length === 0, 'aceitar mexeu no saldo ou deixou a oferta aberta')
conferir((await um(ana.c, 'fin_contas', { id: da.cartao.id }, 'cartão')).ativo, 'o cartão com compra de fora saiu de uso')
ok(await caio.c.from('fin_lancamentos').update({ valor: 40, valor_compra: 80 }).eq('id', jantarCaio.id), 'o Caio corrige o que recebeu')
conferir(Number((await de(ana, 'Jantar'))[0].valor) === 40, 'a correção do jantar não chegou à Ana')

for (const t of tabelas.filter((t) => t.startsWith('fin_') && t !== 'fin_saldos' && !DO_HUB.includes(t)))
  for (const [quem, p] of [['a Ana', ana], ['o Caio', caio], ['a Bia', bia]])
    conferir(ok(await p.c.from(t).select('*'), t).every((l) => l.user_id === p.id), `${t}: ${quem} vê linhas de outra pessoa`)
const cheiaAntes = (await noCaio()).reduce((a, l) => a + Number(l.valor_compra ?? l.valor), 0)
const saldoCaio = (await um(caio.c, 'fin_saldos', { conta_id: bancoCaio.id }, 'saldo')).saldo

// contas separadas: a lista fica com quem criou
ok(await caio.c.rpc('hub_encerrar_grupo'), 'separar')
conferir(ok(await caio.c.from('compras_listas').select('*'), 'listas').length === 0, 'separado, o Caio ainda vê a lista da Ana')
conferir(ok(await caio.c.from('compras_itens').select('*'), 'itens').length === 0, 'separado, o Caio ainda vê os itens da Ana')
conferir(ok(await ana.c.from('compras_listas').select('*'), 'listas').length === 2, 'separada, a Ana perdeu uma lista')
// e no Nós, cada um fica com a própria parte e ninguém mais vê o que era dos dois
conferir(quase(await saldoAna(), saldoAntes), 'separar mudou o saldo da Ana')
for (const p of [ana, caio]) {
  conferir(ok(await p.c.from('nos_gastos').select('id'), 'nos_gastos').length === 0, 'depois de separar, ainda se vê o que era dos dois')
  const partes = ok(await p.c.from('fin_lancamentos').select('nos_gasto_id, data_pagamento').in('descricao', ['Mercado', 'Aluguel']), 'partes')
  conferir(partes.length === 2 && partes.every((l) => l.nos_gasto_id === null && l.data_pagamento), 'depois de separar, as partes não viraram lançamentos comuns')
}

// e a fatura de quem pagou continua cheia
const depoisDeSeparar = await noCaio()
conferir(quase(depoisDeSeparar.reduce((a, l) => a + Number(l.valor_compra ?? l.valor), 0), cheiaAntes), 'separar mudou o valor da fatura do Caio')
conferir(depoisDeSeparar.every((l) => !l.nos_de_quem && !l.nos_gasto_id) && quase(Number((await um(caio.c, 'fin_saldos', { conta_id: bancoCaio.id }, 'saldo')).saldo), Number(saldoCaio)), 'separar deixou restos no Caio')
const [jantarFica] = await de(ana, 'Jantar')
conferir(jantarFica.data_pagamento && !jantarFica.nos_espelho && (await de(ana, 'Cama')).length < 4, 'separar deixou parcela futura do Caio com a Ana')
ok(await ana.c.from('fin_lancamentos').delete().eq('id', jantarFica.id), 'depois de separar, a Ana apaga o que é dela')

await chefe.storage.from('comprovantes').remove([caminho])
for (const p of [ana, bia, caio]) await chefe.auth.admin.deleteUser(p.id)

if (falhas.length) {
  console.error(`${falhas.length} falhas de privacidade:\n- ${falhas.join('\n- ')}`)
  process.exit(1)
}
console.log(`Privacidade: ${feitos} verificações, ${tabelas.length} tabelas, nenhuma falha.`)
