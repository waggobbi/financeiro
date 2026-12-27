import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { Erro } from '../components/Erro'
import { supabase } from '../lib/supabase'

/** Página aberta pelo link de recuperação de senha ou dentro do hub para trocar a senha. */
export function NovaSenha() {
  const nav = useNavigate()
  const [senha, setSenha] = useState('')
  const [conf, setConf] = useState('')
  const [erro, setErro] = useState<string | null>(null)

  async function salvar(e: FormEvent) {
    e.preventDefault()
    if (senha.length < 10) return setErro('Use pelo menos 10 caracteres.')
    if (senha !== conf) return setErro('As senhas não conferem.')
    const { error } = await supabase.auth.updateUser({ password: senha })
    if (error) return setErro(error.message)
    nav('/', { replace: true })
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-cobalto p-4">
      <form onSubmit={salvar} className="w-full max-w-sm space-y-4 rounded-lg bg-white p-6 sm:p-8">
        <h1 className="text-3xl font-extrabold tracking-tight">Nova senha</h1>
        <Erro msg={erro} />
        <label className="block">
          <span className="label">Nova senha</span>
          <input className="input" type="password" autoComplete="new-password" value={senha} onChange={(e) => setSenha(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">Confirmar</span>
          <input className="input" type="password" autoComplete="new-password" value={conf} onChange={(e) => setConf(e.target.value)} />
        </label>
        <button className="btn-primary w-full">Salvar</button>
      </form>
    </div>
  )
}
