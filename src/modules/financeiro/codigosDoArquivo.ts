import wasm from 'zxing-wasm/reader/zxing_reader.wasm?url'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import { linhaDasBarras, pixCerto } from '../../../supabase/functions/gastos/codigos.ts'

/** A conta costuma vir nas primeiras páginas; o resto é informativo. */
const PAGINAS = 4

type Codigos = { pix: string | null; linha: string | null }

// o arquivo vem do próprio site, não de um servidor de fora
prepareZXingModule({ overrides: { locateFile: (caminho: string, pasta: string) => (caminho.endsWith('.wasm') ? wasm : pasta + caminho) } })

async function daImagem(img: ImageData): Promise<Codigos> {
  const lidos = await readBarcodes(img, { formats: ['QRCode', 'ITF'], maxNumberOfSymbols: 20, tryHarder: true })
  // a conta também traz o QR da nota fiscal: só vale o que é Pix
  const primeiro = (f: (t: string) => string | null) => lidos.map((l) => f(l.text)).find((x) => x != null) ?? null
  return { pix: primeiro(pixCerto), linha: primeiro(linhaDasBarras) }
}

function pixels(canvas: HTMLCanvasElement): ImageData {
  const d = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  canvas.width = 0 // o iPhone limita a memória de todas as telas somadas
  return d
}

/** Lê os códigos desenhados em uma foto ou em um PDF, com ou sem senha. */
export async function codigosDoArquivo(blob: Blob, senhas: string[]): Promise<Codigos> {
  if (blob.type !== 'application/pdf') {
    const img = await createImageBitmap(blob)
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    canvas.getContext('2d')!.drawImage(img, 0, 0)
    img.close()
    return daImagem(pixels(canvas))
  }
  const [pdfjs, { default: worker }] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const bytes = new Uint8Array(await blob.arrayBuffer())
  for (const [i, password] of [undefined, ...senhas].entries()) {
    const carga = pdfjs.getDocument({ data: bytes.slice(), password })
    try {
      const pdf = await carga.promise
      const achados: Codigos = { pix: null, linha: null }
      for (let n = 1; n <= Math.min(pdf.numPages, PAGINAS) && !(achados.pix && achados.linha); n++) {
        const pagina = await pdf.getPage(n)
        const base = pagina.getViewport({ scale: 1 })
        const viewport = pagina.getViewport({ scale: 2400 / Math.max(base.width, base.height) })
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.round(viewport.height)
        await pagina.render({ canvas, viewport }).promise
        const c = await daImagem(pixels(canvas))
        achados.pix ??= c.pix
        achados.linha ??= c.linha
      }
      return achados
    } catch (e) {
      if ((e as Error).name !== 'PasswordException' || i === senhas.length) throw e
    } finally {
      void carga.destroy()
    }
  }
  return { pix: null, linha: null }
}
