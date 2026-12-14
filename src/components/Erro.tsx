export function Erro({ msg }: { msg: string | null }) {
  if (!msg) return null
  return <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{msg}</div>
}
