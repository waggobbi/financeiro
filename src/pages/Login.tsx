import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { Erro } from '../components/Erro'
import { supabase, supabaseConfigurado } from '../lib/supabase'

export function Login() {
  const { session } = useAuth()
  const loc = useLocation()
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [modo, setModo] = useState<'entrar' | 'esqueci'>('entrar')
  const [aviso, setAviso] = useState<string | null>(null)

  if (session) return <Navigate to={(loc.state as { de?: string } | null)?.de ?? '/'} replace />

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    setAviso(null)
    setEnviando(true)
    if (modo === 'entrar') {
      const { error } = await supabase.auth.signInWithPassword({ email, password: senha })
      if (error) setErro(error.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos.' : error.message)
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/nova-senha` })
      if (error) setErro(error.message)
      else setAviso('Se o e-mail existir, você vai receber um link para criar uma nova senha.')
    }
    setEnviando(false)
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={enviar} className="card w-full max-w-sm space-y-4 p-6">
        <div className="text-center">
          <div className="text-4xl">🏠</div>
          <h1 className="mt-2 text-xl font-semibold">Hub Pessoal</h1>
          <p className="text-sm text-slate-500">{modo === 'entrar' ? 'Entre para continuar' : 'Recuperar senha'}</p>
        </div>
        {!supabaseConfigurado && (
          <Erro msg="Supabase não configurado: defina VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY." />
        )}
        <Erro msg={erro} />
        {aviso && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{aviso}</div>}
        <div>
          <label className="label" htmlFor="email">E-mail</label>
          <input id="email" className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        {modo === 'entrar' && (
          <div>
            <label className="label" htmlFor="senha">Senha</label>
            <input id="senha" className="input" type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} />
          </div>
        )}
        <button className="btn-primary w-full" disabled={enviando}>
          {enviando ? 'Aguarde…' : modo === 'entrar' ? 'Entrar' : 'Enviar link'}
        </button>
        <button type="button" className="w-full text-center text-sm text-indigo-600 hover:underline" onClick={() => setModo(modo === 'entrar' ? 'esqueci' : 'entrar')}>
          {modo === 'entrar' ? 'Esqueci minha senha' : 'Voltar para o login'}
        </button>
      </form>
    </div>
  )
}
