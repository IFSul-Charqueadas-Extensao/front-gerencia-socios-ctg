import { ChevronLeft, ChevronRight } from 'lucide-react'

export const ITENS_POR_PAGINA = 20

function janelaPaginas(atual, total) {
  const inicio = Math.max(1, Math.min(atual - 2, total - 4))
  const fim = Math.min(total, inicio + 4)
  const paginas = []
  for (let p = inicio; p <= fim; p++) paginas.push(p)
  return paginas
}

export default function Paginacao({ pagina, totalPaginas, onChange, className = '' }) {
  if (totalPaginas <= 1) return null

  const botao = 'min-w-[36px] h-9 px-2 flex items-center justify-center rounded-lg text-sm font-semibold border-none cursor-pointer transition-colors'

  return (
    <nav aria-label="Paginação" className={`flex items-center justify-center gap-1.5 flex-wrap ${className}`}>
      <button
        type="button"
        onClick={() => onChange(pagina - 1)}
        disabled={pagina === 1}
        aria-label="Página anterior"
        className={`${botao} bg-gray-100 text-gray-600 hover:bg-gray-200 disabled:opacity-40 disabled:cursor-not-allowed`}
      >
        <ChevronLeft size={16} />
      </button>

      {janelaPaginas(pagina, totalPaginas).map(p => (
        <button
          key={p}
          type="button"
          onClick={() => onChange(p)}
          aria-current={p === pagina ? 'page' : undefined}
          className={`${botao} ${p === pagina ? 'bg-[#1a3560] text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
        >
          {p}
        </button>
      ))}

      <button
        type="button"
        onClick={() => onChange(pagina + 1)}
        disabled={pagina === totalPaginas}
        aria-label="Próxima página"
        className={`${botao} bg-gray-100 text-gray-600 hover:bg-gray-200 disabled:opacity-40 disabled:cursor-not-allowed`}
      >
        <ChevronRight size={16} />
      </button>
    </nav>
  )
}
