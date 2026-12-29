import { preparar } from './comprovantes'

/** O serviço de leitura não abre PDF com senha nem maior que isto. */
const MAX = 7 * 1024 * 1024
const PAGINAS = 30

/** O PDF pede uma senha: a primeira vez, ou de novo se a que veio está errada. */
export class PedeSenha extends Error {
  readonly errada: boolean
  constructor(errada: boolean) {
    super('O PDF tem senha.')
    this.errada = errada
  }
}

function contem(bytes: Uint8Array, texto: string): boolean {
  const alvo = [...texto].map((c) => c.charCodeAt(0))
  for (let i = bytes.indexOf(alvo[0]); i >= 0; i = bytes.indexOf(alvo[0], i + 1)) if (alvo.every((c, k) => bytes[i + k] === c)) return true
  return false
}

/**
 * Deixa o arquivo pronto para a leitura. Foto vira JPEG. PDF protegido ou grande é aberto aqui mesmo, no aparelho,
 * e vira uma imagem por página: a senha não sai do navegador.
 */
export async function prepararFatura(arquivo: File, senha?: string): Promise<File[]> {
  if (arquivo.type !== 'application/pdf' && !/\.pdf$/i.test(arquivo.name)) {
    const blob = await preparar(arquivo)
    return [new File([blob], arquivo.name, { type: blob.type })]
  }
  const bytes = new Uint8Array(await arquivo.arrayBuffer())
  if (bytes.length <= MAX && !contem(bytes, '/Encrypt')) return [arquivo]

  // só é baixado quando precisa; a versão "legacy" funciona em iPhone mais antigo
  const [pdfjs, { default: worker }] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const carga = pdfjs.getDocument({ data: bytes, password: senha })
  try {
    const pdf = await carga.promise.catch((e: Error & { code?: number }) => {
      if (e.name === 'PasswordException') throw new PedeSenha(e.code === pdfjs.PasswordResponses.INCORRECT_PASSWORD)
      throw new Error(`Não consegui abrir "${arquivo.name}".`)
    })
    if (pdf.numPages > PAGINAS) throw new Error(`"${arquivo.name}" tem mais de ${PAGINAS} páginas.`)
    const paginas: File[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const pagina = await pdf.getPage(n)
      const base = pagina.getViewport({ scale: 1 })
      const viewport = pagina.getViewport({ scale: 1800 / Math.max(base.width, base.height) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      await pagina.render({ canvas, viewport }).promise
      const blob = await new Promise<Blob | null>((sim) => canvas.toBlob(sim, 'image/jpeg', 0.85))
      canvas.width = 0 // o iPhone limita a memória de todas as telas somadas
      if (!blob) throw new Error(`Não consegui converter "${arquivo.name}".`)
      paginas.push(new File([blob], `${n}.jpg`, { type: 'image/jpeg' }))
    }
    return paginas
  } finally {
    void carga.destroy()
  }
}
