import type { ComponentType } from 'react'
import type { RouteObject } from 'react-router'
import { financeiro } from './financeiro'
import { nos } from './nos'

/**
 * Cada módulo do hub se registra aqui. Para criar um módulo novo:
 * 1. crie src/modules/<nome>/index.tsx exportando um HubModule
 * 2. adicione-o à lista abaixo
 * 3. crie as tabelas em supabase/migrations com prefixo próprio e RLS
 */
export type HubModule = {
  id: string
  nome: string
  /** caminho base, ex.: "/financeiro" */
  path: string
  /** links do módulo no cabeçalho */
  menu: { to: string; label: string }[]
  /** botão principal do cabeçalho; o componente é montado quando ele é clicado */
  acao?: { label: string; Componente: ComponentType<{ onFechar: () => void }> }
  rotas: RouteObject[]
}

/** O primeiro módulo é a página inicial do hub. */
export const modulos: HubModule[] = [financeiro, nos]

export const emBreve: Pick<HubModule, 'id' | 'nome'>[] = [{ id: 'compras', nome: 'Listas de compras' }]
