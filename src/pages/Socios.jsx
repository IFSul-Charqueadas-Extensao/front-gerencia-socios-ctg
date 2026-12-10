import { useState, useEffect, useMemo } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { ChevronRight, Trash2, Users } from 'lucide-react'
import Layout from '../components/Layout'
import Badge from '../components/Badge'
import ModalDesligamento from '../components/ModalDesligamento'
import ModalExcluirSocio from '../components/ModalExcluirSocio'
import EmptyState from '../components/EmptyState'
import Paginacao, { ITENS_POR_PAGINA } from '../components/Paginacao'
import { INVERNADAS } from '../data/constants'
import { useToast } from '../contexts/ToastContext'
import { calcularStatusSocio, levantarPendenciasFinanceiras } from '../utils/statusHelper'
import { gerarTermoDesligamentoPdf } from '../utils/termoDesligamento'
import { useAuth } from '../contexts/AuthContext'
import { socioService } from '../services/socioService'
import { mensalidadeService } from '../services/mensalidadeService'
import { dependenteService } from '../services/dependenteService'

const INVERNADAS_FILTRO = ['Todas as Invernadas', ...INVERNADAS]

const inputClass = 'w-full px-3.5 py-3.5 border-none rounded-xl bg-gray-100 text-sm outline-none focus:ring-2 focus:ring-blue-300 focus:bg-white transition-colors'

function iniciais(nome) {
  const partes = (nome || '').trim().split(' ')
  return ((partes[0]?.[0] ?? '') + (partes[partes.length - 1]?.[0] ?? '')).toUpperCase()
}

export default function Socios() {
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()
  const { podeEscrever, papel } = useAuth()
  // a API só aceita a exclusão total de sócio vinda de um administrador
  const podeExcluirSocio = papel === 'admin'
  const [dadosIniciais, setDadosIniciais] = useState([])
  const [loading, setLoading] = useState(true)
  const [ordenacao, setOrdenacao] = useState('Nome (A-Z)')
  const [busca, setBusca] = useState('')
  const [categoria, setCategoria] = useState('Todas as Categorias')
  const [status, setStatus] = useState(() => location.state?.filtroStatus ?? 'Todos os Status')
  const [invernada, setInvernada] = useState('Todas as Invernadas')
  const [mensalidades, setMensalidades] = useState([])
  const [socioParaDesligar, setSocioParaDesligar] = useState(null)
  const [alterandoId, setAlterandoId] = useState(null)
  const [socioParaExcluir, setSocioParaExcluir] = useState(null)
  const [excluindoId, setExcluindoId] = useState(null)
  const [pagina, setPagina] = useState(1)

  useEffect(() => {
    Promise.all([      
      socioService.getAll(),
      mensalidadeService.getAll(),
      // o back-end não embute a lista de dependentes no JSON do sócio,
      // então a contagem é calculada aqui a partir do endpoint próprio
      dependenteService.getAll()
    ])
      .then(([sociosData, mensalidadesData, dependentesData]) => {
        const mapped = sociosData.map(s => {
          const totalDependentes = dependentesData.filter(
            d => Number(d.socio_titular_id ?? d.socio_id) === Number(s.id)
          ).length

          return {
            ...s,
            dependentes: totalDependentes,
            mensalidade: calcularStatusSocio(s, mensalidadesData)
          }
        })
        setMensalidades(mensalidadesData)
        setDadosIniciais(mapped)
        setLoading(false)
      })
      .catch(err => {
        console.error(err)
        toast.error(`Erro ao carregar sócios: ${err.message}`)
        setLoading(false)
      })
  }, [toast])

  function hojeIso() {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  async function alterarSituacao(socio, novoStatus, dataDesligamento) {
    setAlterandoId(socio.id)
    try {
      await socioService.update(socio.id, { ...socio, status: novoStatus, data_desligamento: dataDesligamento })
      setDadosIniciais(prev => prev.map(s => {
        if (s.id !== socio.id) return s
        const atualizado = { ...s, status: novoStatus, data_desligamento: dataDesligamento }
        return { ...atualizado, mensalidade: calcularStatusSocio(atualizado, mensalidades) }
      }))
      return true
    } catch (err) {
      console.error(err)
      toast.error(`Erro ao alterar situação do sócio: ${err.message || err}`)
      return false
    } finally {
      setAlterandoId(null)
    }
  }

  async function confirmarDesligamento() {
    const socio = socioParaDesligar
    const data = hojeIso()
    if (await alterarSituacao(socio, 'Inativo', data)) {
      setSocioParaDesligar(null)
      toast.success('Sócio desligado com sucesso!')
      gerarTermoDesligamentoPdf(socio, data)
    }
  }

  async function ativarSocio(socio) {
    if (await alterarSituacao(socio, 'Ativo', null)) {
      toast.success('Sócio ativado com sucesso!')
    }
  }

  async function confirmarExclusao() {
    const socio = socioParaExcluir
    setExcluindoId(socio.id)
    try {
      await socioService.delete(socio.id)
      setDadosIniciais(prev => prev.filter(s => s.id !== socio.id))
      setMensalidades(prev => prev.filter(m => Number(m.socio_id) !== Number(socio.id)))
      setSocioParaExcluir(null)
      toast.success('Sócio excluído com sucesso!')
    } catch (err) {
      console.error(err)
      toast.error(`Erro ao excluir sócio: ${err.message || err}`)
    } finally {
      setExcluindoId(null)
    }
  }

  const filtrados = useMemo(() => {
    return dadosIniciais.filter(s => {
      const buscaDigitos = busca.replace(/\D/g, '')
      const cpfDigitos = (s.cpf || '').replace(/\D/g, '')
      const matchCpf = buscaDigitos.length > 0 ? cpfDigitos.includes(buscaDigitos) : (s.cpf || '').includes(busca)
      const matchBusca = (s.nome || '').toLowerCase().includes(busca.toLowerCase()) || matchCpf
      const matchCategoria = categoria === 'Todas as Categorias' || s.status === categoria
      const matchStatus = status === 'Todos os Status' || s.mensalidade === status
      const matchInvernada = invernada === 'Todas as Invernadas' || s.invernada === invernada
      return matchBusca && matchCategoria && matchStatus && matchInvernada
    })
  }, [dadosIniciais, busca, categoria, status, invernada])

  const ordenados = useMemo(() => {
    return [...filtrados].sort((a, b) => {
      if (ordenacao === 'Nome (A-Z)') {
        return (a.nome || '').localeCompare(b.nome || '')
      }
      if (ordenacao === 'Nome (Z-A)') {
        return (b.nome || '').localeCompare(a.nome || '')
      }
      if (ordenacao === 'Mais Recentes') {
        const da = a.data_entrada ? new Date(a.data_entrada) : new Date(0)
        const db = b.data_entrada ? new Date(b.data_entrada) : new Date(0)
        return db - da
      }
      if (ordenacao === 'Mais Antigos') {
        const da = a.data_entrada ? new Date(a.data_entrada) : new Date(0)
        const db = b.data_entrada ? new Date(b.data_entrada) : new Date(0)
        return da - db
      }
      if (ordenacao === 'Mais Dependentes') {
        return (b.dependentes || 0) - (a.dependentes || 0)
      }
      return 0
    })
  }, [filtrados, ordenacao])

  const totalPaginas = Math.max(1, Math.ceil(ordenados.length / ITENS_POR_PAGINA))
  const paginaAtual = Math.min(pagina, totalPaginas)
  const visiveis = useMemo(
    () => ordenados.slice((paginaAtual - 1) * ITENS_POR_PAGINA, paginaAtual * ITENS_POR_PAGINA),
    [ordenados, paginaAtual]
  )

  function mudarPagina(p) {
    setPagina(p)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <Layout>
      <main className="flex-1 bg-[#f0f2f5]">
        <div className="max-w-7xl mx-auto px-6 py-7">

          <div className="flex justify-between items-center mb-6 flex-wrap gap-4 max-md:flex-col max-md:items-start">
            <div>
              <h1 className="text-[#1a3560] text-3xl font-bold">Sócios</h1>
              <p className="text-gray-500">Gerenciar cadastro de sócios do CTG</p>
            </div>
          </div>

          <section className="bg-white rounded-2xl p-6 shadow-[0_4px_12px_rgba(0,0,0,0.08)] mb-6">
            <h2 className="text-[#1a3560] text-xl font-bold mb-5">Filtros</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5">
              <input
                type="text"
                placeholder="Buscar por nome ou CPF..."
                value={busca}
                onChange={e => { setBusca(e.target.value); setPagina(1) }}
                className={inputClass}
              />
              <select value={categoria} onChange={e => { setCategoria(e.target.value); setPagina(1) }} className={inputClass}>
                <option>Todas as Categorias</option>
                <option>Ativo</option>
                <option>Inativo</option>
              </select>
              <select value={status} onChange={e => { setStatus(e.target.value); setPagina(1) }} className={inputClass}>
                <option>Todos os Status</option>
                <option>Em dia</option>
                <option>Atrasado</option>
                <option>Pendente</option>
              </select>
              <select value={invernada} onChange={e => { setInvernada(e.target.value); setPagina(1) }} className={inputClass}>
                {INVERNADAS_FILTRO.map(inv => <option key={inv}>{inv}</option>)}
              </select>
              <select value={ordenacao} onChange={e => { setOrdenacao(e.target.value); setPagina(1) }} className={inputClass}>
                <option value="Nome (A-Z)">Nome (A-Z)</option>
                <option value="Nome (Z-A)">Nome (Z-A)</option>
                <option value="Mais Recentes">Mais Recentes</option>
                <option value="Mais Antigos">Mais Antigos</option>
                <option value="Mais Dependentes">Mais Dependentes</option>
              </select>
            </div>
          </section>

          <section className="bg-white rounded-2xl p-6 shadow-[0_4px_12px_rgba(0,0,0,0.08)] mb-6">
            <div className="flex justify-between items-center gap-3 mb-4 flex-wrap">
              {!loading ? (
                <p className="text-gray-500 text-sm">
                  Mostrando <span className="font-semibold">{visiveis.length}</span> de {filtrados.length} sócios{filtrados.length !== dadosIniciais.length && ` (${dadosIniciais.length} no total)`}
                </p>
              ) : <span />}
              {/* Só quem pode alterar sócios vê a ação de cadastro.
                  A rota e a API barram o acesso de qualquer forma. */}
              {podeEscrever('socios') && (
                <Link
                  to="/socios/novo"
                  className="bg-blue-600 text-white px-4 py-3 rounded-xl font-bold text-sm hover:bg-blue-700 transition-colors shadow-[0_4px_12px_rgba(37,99,235,0.3)] no-underline"
                >
                  Cadastrar novo sócio
                </Link>
              )}
            </div>

            {loading ? (
              <div className="flex flex-col items-center justify-center py-12">
                <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600 mb-3"></div>
                <p className="text-gray-500 text-sm">Carregando sócios...</p>
              </div>
            ) : filtrados.length === 0 ? (
              <EmptyState
                icon={<Users size={40} />}
                title="Nenhum sócio encontrado"
                description="Tente ajustar os filtros para ver resultados."
              />
            ) : (
              <>
              <Paginacao pagina={paginaAtual} totalPaginas={totalPaginas} onChange={mudarPagina} className="mb-4" />
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[800px]">
                  <thead>
                    <tr>
                      {['Foto', 'Nome', 'CPF', 'Endereço', 'Categoria', 'Invernada', 'Dep.', 'Mensalidade', ...(podeExcluirSocio ? ['Excluir'] : []), ''].map(h => (
                        <th key={h} className="text-left py-3.5 px-2.5 border-b border-gray-200 text-sm font-semibold text-gray-600">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visiveis.map(s => (
                      <tr
                        key={s.id}
                        className="cursor-pointer hover:bg-blue-50 transition-colors"
                        onClick={() => navigate(`/socios/${s.id}`)}
                        title="Clique para ver detalhes"
                      >
                        <td className="py-4 px-2.5 border-b border-gray-100">
                          <div className="w-[42px] h-[42px] rounded-full overflow-hidden bg-blue-100 flex items-center justify-center">
                          {s.foto ? (
                            <img
                              src={s.foto}
                              alt={s.nome}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-blue-600 font-bold text-sm">
                              {iniciais(s.nome)}
                            </span>
                          )}
                        </div>
                        </td>
                        <td className="py-4 px-2.5 border-b border-gray-100 text-sm font-medium">{s.nome}</td>
                        <td className="py-4 px-2.5 border-b border-gray-100 text-sm text-gray-500">{s.cpf}</td>
                        <td className="py-4 px-2.5 border-b border-gray-100 text-sm text-gray-500">{s.endereco}</td>
                        <td className="py-4 px-2.5 border-b border-gray-100" onClick={e => e.stopPropagation()}>
                          {podeEscrever('socios') ? (
                            s.status === 'Ativo' ? (
                              <button
                                type="button"
                                onClick={() => setSocioParaDesligar(s)}
                                disabled={alterandoId === s.id}
                                className="bg-red-600 text-white px-3.5 py-2 rounded-xl font-bold text-xs hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                              >
                                Desligar
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => ativarSocio(s)}
                                disabled={alterandoId === s.id}
                                className="bg-green-600 text-white px-3.5 py-2 rounded-xl font-bold text-xs hover:bg-green-700 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                              >
                                {alterandoId === s.id ? 'Ativando...' : 'Ativar'}
                              </button>
                            )
                          ) : (
                            <Badge color={s.status === 'Inativo' ? 'gray' : 'green'}>{s.status}</Badge>
                          )}
                        </td>
                        <td className="py-4 px-2.5 border-b border-gray-100 text-sm text-gray-600">{s.invernada}</td>
                        <td className="py-4 px-2.5 border-b border-gray-100 text-sm text-center font-medium text-gray-700">{s.dependentes}</td>
                        <td className="py-4 px-2.5 border-b border-gray-100">
                          <Badge color={s.mensalidade === 'Em dia' ? 'green' : s.mensalidade === 'Atrasado' ? 'red' : s.mensalidade === 'Inativo' ? 'gray' : 'yellow'}>
                            {s.mensalidade}
                          </Badge>
                        </td>
                        {podeExcluirSocio && (
                          <td className="py-4 px-2.5 border-b border-gray-100" onClick={e => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => setSocioParaExcluir(s)}
                              disabled={excluindoId === s.id}
                              title="Excluir sócio definitivamente"
                              aria-label={`Excluir sócio ${s.nome}`}
                              className="inline-flex items-center gap-1.5 bg-white border border-red-300 text-red-600 px-3 py-2 rounded-xl font-bold text-xs hover:bg-red-600 hover:text-white transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              <Trash2 size={14} />
                              Excluir
                            </button>
                          </td>
                        )}
                        <td className="py-4 px-2.5 border-b border-gray-100 text-blue-400">
                          <ChevronRight size={18} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Paginacao pagina={paginaAtual} totalPaginas={totalPaginas} onChange={mudarPagina} className="mt-4" />
              </>
            )}
          </section>

        </div>
      </main>

      {socioParaDesligar && (
        <ModalDesligamento
          nomeSocio={socioParaDesligar.nome}
          pendencias={levantarPendenciasFinanceiras(socioParaDesligar, mensalidades)}
          processando={alterandoId === socioParaDesligar.id}
          onCancelar={() => setSocioParaDesligar(null)}
          onConfirmar={confirmarDesligamento}
        />
      )}

      {socioParaExcluir && (
        <ModalExcluirSocio
          nomeSocio={socioParaExcluir.nome}
          totalDependentes={socioParaExcluir.dependentes}
          processando={excluindoId === socioParaExcluir.id}
          onCancelar={() => setSocioParaExcluir(null)}
          onConfirmar={confirmarExclusao}
        />
      )}
    </Layout>
  )
}
