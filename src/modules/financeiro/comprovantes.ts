import { useState } from 'react'
import { hoje } from '../../lib/format'
import { supabase } from '../../lib/supabase'
import { excluirLancamento, useCarregar } from './api'

export type Comprovante = { id: string; nome: string; caminho: string }

export const BALDE = 'comprovantes'
const MAX = 10 * 1024 * 1024
/** Foto maior que isto é reduzida: o plano grátis do Supabase guarda 1 GB. */
const LADO = 2000

function ok<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

/** Reduz a foto e a converte para JPEG. PDF passa direto. */
export async function preparar(arquivo: File): Promise<Blob> {
  if (arquivo.type === 'application/pdf') {
    if (arquivo.size > MAX) throw new Error(`"${arquivo.name}" passa de 10 MB.`)
    return arquivo
  }
  let img: ImageBitmap
  try {
    img = await createImageBitmap(arquivo)
  } catch {
    throw new Error(`Não consegui abrir "${arquivo.name}". Envie uma foto (JPG, PNG ou WebP) ou um PDF.`)
  }
  const escala = Math.min(1, LADO / Math.max(img.width, img.height))
  const tela = document.createElement('canvas')
  tela.width = Math.round(img.width * escala)
  tela.height = Math.round(img.height * escala)
  const ctx = tela.getContext('2d')!
  ctx.fillStyle = '#fff' // JPEG não tem transparência
  ctx.fillRect(0, 0, tela.width, tela.height)
  ctx.drawImage(img, 0, 0, tela.width, tela.height)
  img.close()
  return new Promise((sim, nao) => tela.toBlob((b) => (b ? sim(b) : nao(new Error(`Não consegui converter "${arquivo.name}".`))), 'image/jpeg', 0.85))
}

async function enviarArquivo(lancamentoId: string, arquivo: File) {
  const blob = await preparar(arquivo)
  const { data } = await supabase.auth.getSession()
  if (!data.session) throw new Error('Sua sessão terminou. Entre de novo.')
  const caminho = `${data.session.user.id}/${crypto.randomUUID()}`
  ok(await supabase.storage.from(BALDE).upload(caminho, blob, { contentType: blob.type }))
  const res = await supabase.from('fin_comprovantes').insert({ lancamento_id: lancamentoId, nome: arquivo.name, caminho })
  if (res.error) {
    await supabase.storage.from(BALDE).remove([caminho])
    throw new Error(res.error.message)
  }
}

async function apagar(cs: Pick<Comprovante, 'id' | 'caminho'>[]) {
  ok(await supabase.storage.from(BALDE).remove(cs.map((c) => c.caminho)))
  ok(await supabase.from('fin_comprovantes').delete().in('id', cs.map((c) => c.id)))
}

/** Endereço temporário para abrir o arquivo; vale por 10 minutos. */
export async function endereco(c: Pick<Comprovante, 'caminho'>): Promise<string> {
  return ok(await supabase.storage.from(BALDE).createSignedUrl(c.caminho, 600)).signedUrl
}

/** Apaga o lançamento que foi substituído por outro, levando os comprovantes para o novo. */
export async function trocarLancamento(antigo: string, novo: string) {
  ok(await supabase.from('fin_comprovantes').update({ lancamento_id: novo }).eq('lancamento_id', antigo))
  await excluirLancamento(antigo)
}

let limpo: string | null = null
/** Uma vez por dia, apaga os arquivos cujo lançamento foi excluído. */
export async function limparSoltos() {
  if (limpo === hoje()) return
  limpo = hoje()
  try {
    const soltos = ok(await supabase.from('fin_comprovantes').select('id, caminho').is('lancamento_id', null).limit(100)) as Comprovante[]
    if (soltos.length > 0) await apagar(soltos)
  } catch (e) {
    limpo = null
    console.error('Comprovantes soltos:', (e as Error).message)
  }
}

/** Comprovantes de um lançamento em edição ou ainda não salvo; os novos sobem depois de salvar. */
export function useComprovantes(lancamentoId?: string) {
  const [novos, setNovos] = useState<File[]>([])
  const [salvoId, setSalvoId] = useState<string | null>(null)
  const guardados = useCarregar(async () => {
    if (!lancamentoId) return []
    return ok(await supabase.from('fin_comprovantes').select('id, nome, caminho').eq('lancamento_id', lancamentoId).order('created_at')) as Comprovante[]
  }, [lancamentoId])

  return {
    novos,
    guardados: guardados.dados ?? [],
    erro: guardados.erro,
    /** id do lançamento já salvo quando só o envio falhou: ao tentar de novo, não lança outra vez */
    salvoId,
    incluir: (fs: File[]) => setNovos((n) => [...n, ...fs]),
    tirar: (f: File) => setNovos((n) => n.filter((x) => x !== f)),
    apagar: async (c: Comprovante) => (await apagar([c]), guardados.recarregar()),
    endereco,
    limpar: () => (setNovos([]), setSalvoId(null)),
    async enviar(id: string) {
      for (const f of novos) {
        try {
          await enviarArquivo(id, f)
        } catch (e) {
          setSalvoId(id)
          throw new Error(`O lançamento foi salvo, mas o comprovante não. ${(e as Error).message} Tire o arquivo ou salve de novo para tentar outra vez.`)
        }
        setNovos((n) => n.filter((x) => x !== f))
      }
    },
  }
}
