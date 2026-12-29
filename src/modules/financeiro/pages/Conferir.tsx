import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Erro } from '../../../components/Erro'
import { Icone } from '../../../components/Icone'
import { Modal } from '../../../components/Modal'
import { Carregando, Corpo, Topo } from '../../../components/Pagina'
import { useCarregar } from '../api'
import { ItemConta } from '../components/ItemConta'
import { ItemRecebido } from '../components/ItemRecebido'
import { LancamentoForm } from '../components/LancamentoForm'
import { carregarConferir, completarCodigos, concluir, senhasDosPdfs, converter, mandarArquivos, mandarTexto, parecidoCom, type Recebido } from '../recebidos'

export function Conferir() {
  const { dados, erro: erroCarga, recarregar } = useCarregar(carregarConferir, [])
  const [ajustando, setAjustando] = useState<Recebido | null>(null)
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState<'texto' | 'arquivo' | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const tentadas = useRef(new Set<string>())

  // quem volta do app do banco encontra a lista em dia
  useEffect(() => {
    const f = () => document.visibilityState === 'visible' && recarregar()
    document.addEventListener('visibilitychange', f)
    return () => document.removeEventListener('visibilitychange', f)
  }, [recarregar])
  const lendo = dados?.itens.some((r) => r.estado === 'lendo')
  useEffect(() => {
    if (!lendo) return
    const t = setInterval(recarregar, 3000)
    return () => clearInterval(t)
  }, [lendo, recarregar])
  // fotos HEIC: tenta uma vez cada; fora do iPhone o navegador não abre, e o item continua explicando
  useEffect(() => {
    for (const r of dados?.itens ?? []) {
      if (r.estado !== 'converter' || tentadas.current.has(r.id)) continue
      tentadas.current.add(r.id)
      converter(r).then(recarregar, (e: Error) => console.error('Foto HEIC:', e.message))
    }
  }, [dados, recarregar])

  // contas que chegaram por e-mail: procura uma vez o QR code e o código de barras nas páginas
  useEffect(() => {
    const novas = (dados?.itens ?? []).filter((r) => r.origem === 'email' && r.estado === 'pronto' && r.caminho && !r.codigos_vistos && !tentadas.current.has(r.id))
    if (novas.length === 0) return
    for (const r of novas) tentadas.current.add(r.id)
    void (async () => {
      const senhas = await senhasDosPdfs()
      for (const r of novas) await completarCodigos(r, senhas).catch((e: Error) => console.error('Códigos da conta:', e.message))
      recarregar()
    })()
  }, [dados, recarregar])

  if (erroCarga) return <Corpo><Erro msg={erroCarga} /></Corpo>
  if (!dados) return <Carregando />
  const { itens, contas, categorias, grupo, perto, conhecidos } = dados
  const escolher = (r: Recebido) => (e: { conta_id: string; categoria_id: string }) => setAjustando({ ...r, conta_id: e.conta_id || null, categoria_id: e.categoria_id || null })

  async function fazer(f: () => Promise<string | null>) {
    setErro(null)
    setAviso(null)
    try {
      setAviso(await f())
    } catch (e) {
      setErro((e as Error).message)
    }
    recarregar()
  }
  async function mandar(tipo: 'texto' | 'arquivo', f: () => Promise<void>) {
    setEnviando(tipo)
    await fazer(async () => (await f(), null))
    setEnviando(null)
  }

  return (
    <>
      <Topo titulo="Para conferir" acoes={<><Link className="btn-topo" to="/financeiro/contas-por-email">Contas por e-mail</Link><Link className="btn-topo" to="/financeiro/iphone">Atalhos do iPhone</Link></>} />
      <Corpo>
        <div className="mx-auto max-w-2xl">
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e: FormEvent) => (e.preventDefault(), texto.trim() && mandar('texto', async () => (await mandarTexto(texto), setTexto(''))))}>
            <label className="block min-w-0 flex-1 basis-64">
              <span className="label">Gasto rápido</span>
              <input className="input" value={texto} maxLength={300} onChange={(e) => setTexto(e.target.value)} placeholder="Ex.: mercado 82,50 dividido" enterKeyHint="send" />
            </label>
            <button className="btn-primary" disabled={enviando != null || !texto.trim()}>{enviando === 'texto' ? 'Enviando…' : 'Adicionar'}</button>
            <label className={`btn-ghost focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-[#607189] ${enviando ? 'pointer-events-none opacity-50' : ''}`}>
              <Icone nome="clipe" />{enviando === 'arquivo' ? 'Lendo…' : 'Enviar comprovante'}
              <input type="file" multiple accept="image/*,application/pdf" className="sr-only" disabled={enviando != null} onChange={(e) => {
                const fs = [...(e.target.files ?? [])]
                e.target.value = ''
                if (fs.length > 0) void mandar('arquivo', () => mandarArquivos(fs))
              }} />
            </label>
          </form>
          <div className="mt-5" aria-live="polite">
            <Erro msg={erro} />
            {aviso && <p className="mb-3 rounded bg-claro px-4 py-3 font-semibold">{aviso}</p>}
          </div>
          {itens.length === 0 ? (
            <div className="vazio">
              <p className="font-semibold">Nada para conferir.</p>
              <p className="mt-1">Os gastos mandados pelo iPhone e as contas que chegam por e-mail aparecem aqui. <Link className="font-bold text-cobalto underline" to="/financeiro/iphone">Configurar o iPhone</Link></p>
            </div>
          ) : (
            <ul className="space-y-3">
              {itens.map((r) => r.origem === 'email'
                ? <ItemConta key={r.id} r={r} perto={perto} conhecidos={conhecidos} categorias={categorias} grupo={grupo} fazer={fazer} onAjustar={escolher(r)} />
                : <ItemRecebido key={r.id} r={r} parecido={parecidoCom(r, itens, perto)} contas={contas} categorias={categorias} grupo={grupo} fazer={fazer} onAjustar={escolher(r)} />)}
            </ul>
          )}
        </div>
      </Corpo>
      {ajustando && (
        <Modal titulo="Conferir e lançar" onClose={() => setAjustando(null)}>
          {ajustando.caminho && <p className="mb-3 rounded bg-nevoa px-3 py-2 text-sm">{ajustando.origem === 'email' ? 'A conta que chegou, o código de barras e o Pix vão junto.' : 'O comprovante que chegou vai junto com o lançamento.'}</p>}
          <LancamentoForm
            tipoInicial={ajustando.tipo}
            dataInicial={ajustando.data}
            sugestao={{
              descricao: ajustando.descricao ?? '',
              valor: ajustando.valor,
              conta_id: ajustando.conta_id ?? undefined,
              categoria_id: ajustando.categoria_id ?? undefined,
              parcelas: ajustando.parcelas,
              observacao: ajustando.observacao,
              compartilhado: ajustando.dividir,
              pago: ajustando.origem !== 'email',
            }}
            contas={contas}
            categorias={categorias}
            onSalvo={(id, contaId) => {
              const r = ajustando
              setAjustando(null)
              void fazer(async () => (await concluir(r, id, contaId), 'Gasto lançado.'))
            }}
          />
        </Modal>
      )}
    </>
  )
}
