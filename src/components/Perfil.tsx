import { useState } from 'react'
import { guardarFoto, reduzirFoto, type Grupo } from '../lib/grupo'
import { avisarMudanca } from '../modules/financeiro/api'
import { Avatar } from './Avatar'
import { Erro } from './Erro'
import { Modal } from './Modal'

/** Sair e trocar a própria foto, que só as duas pessoas do grupo veem. */
export function Perfil({ grupo, onSair, onFechar }: { grupo: Grupo; onSair: () => void; onFechar: () => void }) {
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  async function guardar(foto: () => Promise<string | null>) {
    setErro(null)
    setSalvando(true)
    try {
      await guardarFoto(await foto())
      avisarMudanca()
    } catch (e) {
      setErro((e as Error).message)
    }
    setSalvando(false)
  }

  return (
    <Modal titulo={grupo.eu.nome} onClose={onFechar}>
      <Erro msg={erro} />
      <div className="flex items-center gap-5">
        <Avatar pessoa={grupo.eu} tamanho={112} />
        <div className="flex flex-col items-start gap-2">
          <label className="btn-primary focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-suave">
            {salvando ? 'Aguarde…' : grupo.eu.foto ? 'Trocar foto' : 'Escolher foto'}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={salvando}
              onChange={(e) => {
                const arquivo = e.target.files?.[0]
                e.target.value = ''
                if (arquivo) guardar(() => reduzirFoto(arquivo))
              }}
            />
          </label>
          {grupo.eu.foto && <button className="btn-danger" disabled={salvando} onClick={() => guardar(async () => null)}>Tirar foto</button>}
        </div>
      </div>
      <p className="mt-4 text-suave">Só você e {grupo.outro.nome} veem esta foto.</p>
      <button className="btn-ghost mt-5 w-full" onClick={onSair}>Sair</button>
    </Modal>
  )
}
