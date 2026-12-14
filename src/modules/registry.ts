import type { RouteObject } from 'react-router'
import { financeiro } from './financeiro'

/**
 * Cada módulo do hub se registra aqui. Para criar um módulo novo:
 * 1. crie src/modules/<nome>/index.tsx exportando um HubModule
 * 2. adicione-o à lista abaixo
 * 3. crie as tabelas em supabase/migrations com prefixo próprio e RLS
 */
export type HubModule = {
  id: string
  nome: string
  descricao: string
  icone: string
  /** caminho base, ex.: "/financeiro" */
  path: string
  /** links do menu lateral do módulo */
  menu: { to: string; label: string }[]
  rotas: RouteObject[]
  emBreve?: false
}

export type ModuloEmBreve = Pick<HubModule, 'id' | 'nome' | 'descricao' | 'icone'> & { emBreve: true }

export const modulos: HubModule[] = [financeiro]

export const emBreve: ModuloEmBreve[] = [
  { id: 'compras', nome: 'Listas de compras', descricao: 'Mercado, farmácia e o que mais precisar.', icone: '🛒', emBreve: true },
]
