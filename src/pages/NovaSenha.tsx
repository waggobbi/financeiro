import { useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { Erro } from '../components/Erro'
import { supabase } from '../lib/supabase'

/** Página aberta pelo convite, pelo link de recuperação de senha ou dentro do hub para trocar a senha. */
export function NovaSenha() {
  const nav = useNavigate()
  const { session } = useAuth()
  const convite = useSearchParams()[0].has('convite')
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
        <h1 className="text-3xl font-extrabold tracking-tight">{convite ? 'Boas-vindas ao hub' : 'Nova senha'}</h1>
        {convite && <p>Crie sua senha para entrar. O que você lançar não aparece para as outras pessoas do hub.</p>}
        <Erro msg={erro} />
        {/* diz ao gerenciador de senhas de quem é esta senha */}
        <input type="email" autoComplete="username" value={session?.user.email ?? ''} readOnly hidden />
        <label className="block">
          <span className="label">{convite ? 'Senha (pelo menos 10 caracteres)' : 'Nova senha'}</span>
          <input className="input" type="password" autoComplete="new-password" value={senha} onChange={(e) => setSenha(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">Confirmar</span>
          <input className="input" type="password" autoComplete="new-password" value={conf} onChange={(e) => setConf(e.target.value)} />
        </label>
        <button className="btn-primary w-full">{convite ? 'Criar senha e entrar' : 'Salvar'}</button>
      </form>
    </div>
  )
}
