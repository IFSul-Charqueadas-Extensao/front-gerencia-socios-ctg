import { useState, useEffect, useMemo, useCallback } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import Layout from '../components/Layout'
import Badge from '../components/Badge'
import ModalPagamento from '../components/ModalPagamento'
import ModalDependente from '../components/ModalDependente'
import ModalFotoSocio from '../components/ModalFotoSocio'
import { useAuth } from '../contexts/AuthContext'
import { INVERNADAS } from '../data/constants'
import { socioService } from '../services/socioService'
import { mensalidadeService } from '../services/mensalidadeService'
import { pagamentoService } from '../services/pagamentoService'
import { dependenteService } from '../services/dependenteService'
import { useToast } from '../contexts/ToastContext'
import { calcularStatusSocio, statusDeNaoPago } from '../utils/statusHelper'
import { registrarPagamentoInstrutor, titularPagaInstrutor } from '../utils/pagamentoInstrutor'
import { MESES_NOMES, iniciais, validarCPF, formatarCPF, formatarTelefone, formatarCEP, validarCEP, formatDateBR } from '../utils/formattingUtils'

import { cartaoTradService } from "../services/cartaoTradService";
import { IdCard, FileText, ClipboardList } from 'lucide-react'
import { PARENTESCO_LABEL } from '../utils/dependenteMapper'

export default function SocioDetalhe() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [original, setOriginal] = useState(null)
  const [form, setForm] = useState(null)
  const [salvo, setSalvo] = useState(false)
  const { podeEscrever } = useAuth()
  const podeEditarSocio = podeEscrever('socios')
  const podeRegistrarPagamento = podeEscrever('pagamentos')

  // null = fechado; { tipo: 'Mensalidades' | 'Instrutor', mesStr: 'Março/2026' } = aberto
  const [modalPagamento, setModalPagamento] = useState(null)
  const [modalDependente, setModalDependente] = useState(false)
  const [modalFoto, setModalFoto] = useState(false)
  const [salvandoFoto, setSalvandoFoto] = useState(false)
  const [gerarCartaoAposFoto, setGerarCartaoAposFoto] = useState(false)
  const [dependentesSocio, setDependentesSocio] = useState([])
  const [editingDependente, setEditingDependente] = useState(null)
  const [mensalidades, setMensalidades] = useState([])
  const [pagamentos, setPagamentos] = useState([])
  const [cartaoTrad, setCartaoTrad] = useState(null);
  const [gerandoCartao, setGerandoCartao] = useState(false);
  const [gerandoContrato, setGerandoContrato] = useState(false)
  const [gerandoPedido, setGerandoPedido] = useState(false)
  
  const carregarDados = useCallback(() => {
    setLoading(true)
    Promise.all([
      socioService.getById(id),
      mensalidadeService.getAll(),
      pagamentoService.getAll(),
      dependenteService.getBySocioId(id)
    ])
      .then(([socioData, mensalidadesData, pagamentosData, dependentesData]) => {
        const socioMensalidades = mensalidadesData.filter(m => m.socio_id === Number(id))

        const historicoMapeado = socioMensalidades.map(m => {
          const p = pagamentosData.find(pg => pg.mensalidade_id === m.id)
          return {
            id: m.id,
            mesNum: m.mes,
            anoNum: m.ano,
            mes: `${MESES_NOMES[m.mes - 1]}/${m.ano}`,
            valor: `R$ ${Number(m.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
            valorNum: Number(m.valor),
            status: m.status,
            data: p ? p.data_pagamento.split('-').reverse().join('/') : '—',
            dataIso: p ? p.data_pagamento : null,
            formaPagamento: p ? p.forma_pagamento : null
          }
        }).sort((a, b) => b.anoNum - a.anoNum || b.mesNum - a.mesNum)

        setMensalidades(socioMensalidades)
        setPagamentos(pagamentosData)
        // o back-end já filtra por socio_titular_id, mas mantemos a
        // checagem aqui como segurança extra
        const dependentesArray = Array.isArray(dependentesData) ? dependentesData : []
        const dependentesFiltrados = dependentesArray.filter(d => Number(d.socio_titular_id ?? d.socio_id) === Number(id))
        setDependentesSocio(dependentesFiltrados)

        const statusAutomatico = calcularStatusSocio(socioData, mensalidadesData)

        const formObject = {
          ...socioData,
          mensalidade: statusAutomatico,
          pagamentos: historicoMapeado
        }

        setOriginal(formObject)
        setForm(formObject)
        setLoading(false)
      })
      .catch(err => {
        console.error(err)
        toast.error(`Erro ao carregar dados do sócio: ${err.message || err}`)
        setLoading(false)
      })
  }, [id, toast])

  const carregarCartaoDoSocio = useCallback(async () => {
    try {
      const cartoes = await cartaoTradService.getAll();
      const cartaoExistente = cartoes.find(
        (c) => String(c.socio_id) === String(id)
      );
      setCartaoTrad(cartaoExistente || null);
    } catch (err) {
      console.error("Erro ao verificar cartão do sócio:", err);
    }
  }, [id])

  useEffect(() => {
    carregarDados()
  }, [carregarDados])

  useEffect(() => {
    carregarCartaoDoSocio()
  }, [carregarCartaoDoSocio])

  const statusAutomatico = useMemo(() => {
    if (!form) return 'Pendente'
    return calcularStatusSocio(form, mensalidades)
  }, [form?.status, form?.data_entrada, mensalidades])

  // Linhas do Histórico de Pagamentos: uma por mês e categoria.
  //  - Mensalidade = cobrança do sócio titular;
  //  - Instrutor   = cobrança dos dependentes (somadas num único valor por mês).
  // Se o mês atual ainda não tem registro, a linha aparece como Pendente para
  // que haja onde clicar no "+" e registrar o pagamento.
  const historico = useMemo(() => {
    if (!form) return []

    const grupos = new Map()

    for (const m of mensalidades) {
      const categoria = m.dependente_id ? 'Instrutor' : 'Mensalidade'
      const chave = `${m.ano}-${m.mes}-${categoria}`
      if (!grupos.has(chave)) {
        grupos.set(chave, { categoria, mesNum: m.mes, anoNum: m.ano, itens: [] })
      }
      grupos.get(chave).itens.push(m)
    }

    const linhas = [...grupos.values()].map(g => {
      const todosPagos = g.itens.every(m => m.status === 'Pago')
      const valorNum = g.itens.reduce((acc, m) => {
        const p = pagamentos.find(pg => pg.mensalidade_id === m.id)
        return acc + Number(m.status === 'Pago' && p ? p.valor_pago : m.valor)
      }, 0)
      const datasPagas = g.itens
        .filter(m => m.status === 'Pago')
        .map(m => pagamentos.find(pg => pg.mensalidade_id === m.id)?.data_pagamento)
        .filter(Boolean)
        .sort()
      const dataIso = todosPagos ? (datasPagas.at(-1) ?? null) : null

      return {
        categoria: g.categoria,
        mesNum: g.mesNum,
        anoNum: g.anoNum,
        mes: `${MESES_NOMES[g.mesNum - 1]}/${g.anoNum}`,
        valorNum,
        valor: `R$ ${valorNum.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
        status: todosPagos ? 'Pago' : statusDeNaoPago(g.mesNum, g.anoNum),
        data: dataIso ? dataIso.split('-').reverse().join('/') : '—',
      }
    })

    // linhas do mês atual que ainda não existem no banco
    if (form.status !== 'Inativo') {
      const hoje = new Date()
      const mesNum = hoje.getMonth() + 1
      const anoNum = hoje.getFullYear()
      const categorias = ['Mensalidade']
      if (dependentesSocio.length > 0 || titularPagaInstrutor(form)) categorias.push('Instrutor')

      for (const categoria of categorias) {
        if (linhas.some(l => l.categoria === categoria && l.mesNum === mesNum && l.anoNum === anoNum)) continue
        linhas.push({
          categoria,
          mesNum,
          anoNum,
          mes: `${MESES_NOMES[mesNum - 1]}/${anoNum}`,
          valorNum: 0,
          valor: '—',
          status: 'Pendente',
          data: '—',
        })
      }
    }

    return linhas.sort((a, b) =>
      b.anoNum - a.anoNum ||
      b.mesNum - a.mesNum ||
      (a.categoria === 'Mensalidade' ? -1 : 1) - (b.categoria === 'Mensalidade' ? -1 : 1)
    )
  }, [form, mensalidades, pagamentos, dependentesSocio])

  if (loading) {
    return (
      <Layout>
        <main className="flex-1 bg-[#f0f2f5] flex items-center justify-center py-24">
          <div className="flex flex-col items-center">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600 mb-3"></div>
            <p className="text-gray-500 text-sm">Carregando detalhes do sócio...</p>
          </div>
        </main>
      </Layout>
    )
  }

  if (!form) {
    return (
      <Layout>
        <main className="flex-1 flex items-center justify-center p-6 bg-[#f0f2f5]">
          <div className="text-center bg-white p-8 rounded-2xl shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
            <p className="text-gray-500 text-lg mb-4">Sócio não encontrado.</p>
            <Link to="/socios" className="text-blue-600 font-bold hover:underline">← Voltar para Sócios</Link>
          </div>
        </main>
      </Layout>
    )
  }

  const inputClass = 'w-full px-3.5 py-3.5 border-none rounded-xl bg-gray-100 text-sm outline-none focus:ring-2 focus:ring-blue-300 focus:bg-white transition-colors'

  function setField(key, value) {
    setSalvo(false)
    setForm(prev => ({ ...prev, [key]: value }))
  }

  function salvar() {
    if (!form.nome || !form.cpf || !form.data_nascimento || !form.telefone || !form.email || !form.logradouro || !form.numero || !form.bairro || !form.cidade || !form.estado || !form.cep) {
      toast.error('Preencha todos os campos obrigatórios (*).')
      return
    }

    if (!validarCPF(form.cpf)) {
      toast.error('O CPF informado é inválido. Por favor, verifique os dígitos.')
      return
    }

    if (!validarCEP(form.cep)) {
      toast.error('O CEP informado é inválido. Por favor, insira um CEP com 8 dígitos.')
      return
    }

    setSaving(true)
    setSalvo(false)
    const payload = {
      ...form,
      mensalidade: statusAutomatico
    }
    socioService.update(id, payload)
      .then(() => {
        setOriginal(payload)
        setForm(payload)
        setSalvo(true)
        setSaving(false)
        toast.success('Alterações salvas com sucesso!')
      })
      .catch(err => {
        console.error(err)
        setSaving(false)

        if (err.isNetworkError) {
          toast.error(err.message)
        } else if (err.status === 500 || err.message === 'Unable to process this request!') {
          toast.error('Este CPF já está cadastrado ou há um conflito de dados no servidor.')
        } else {
          toast.error(`Erro ao salvar alterações do sócio: ${err.message}`)
        }
      })
  }

  async function salvarFoto(novaFoto) {
    if (!novaFoto) return
    setSalvandoFoto(true)
    try {
      await socioService.update(id, { ...original, foto: novaFoto })
      setOriginal(prev => ({ ...prev, foto: novaFoto }))
      setForm(prev => ({ ...prev, foto: novaFoto }))
      setModalFoto(false)
      toast.success('Foto atualizada com sucesso!')
      setSalvandoFoto(false)

      if (gerarCartaoAposFoto) {
        setGerarCartaoAposFoto(false)
        await gerarCartao()
      }
    } catch (err) {
      console.error(err)
      setSalvandoFoto(false)
      toast.error(err.isNetworkError ? err.message : `Erro ao atualizar a foto: ${err.message}`)
    }
  }

  function fecharModalFoto() {
    setModalFoto(false)
    setGerarCartaoAposFoto(false)
  }

  function cancelar() {
    setForm({ ...original })
    setSalvo(false)
  }

  function abrirModalNovoDependente() {
    setEditingDependente(null)
    setModalDependente(true)
  }

  function abrirModalEditarDependente(dep) {
    setEditingDependente(dep)
    setModalDependente(true)
  }

  async function handleSalvarDependenteModal(payload) {
    // payload expected: nome, cpf, telefone, data_nascimento, dancarino
    try {
      if (editingDependente && editingDependente.id) {
        await dependenteService.update(editingDependente.id, { ...editingDependente, ...payload })
        toast.success('Dependente atualizado com sucesso')
      } else {
        await dependenteService.create({ socio_id: Number(id), ...payload })
        toast.success('Dependente cadastrado com sucesso')
      }
      setModalDependente(false)
      carregarDados()
    } catch (err) {
      console.error(err)
      toast.error(`Erro ao salvar dependente: ${err.message || err}`)
    }
  }

  async function handleDeletarDependente(depId) {
    if (!confirm('Deseja realmente excluir este dependente?')) return
    try {
      await dependenteService.delete(depId)
      toast.success('Dependente excluído')
      carregarDados()
    } catch (err) {
      console.error(err)
      toast.error(`Erro ao excluir dependente: ${err.message || err}`)
    }
  }

  async function handleSalvarPagamento(payload) {
    const { mesStr, valorStr, dataIso, formaPagamento } = payload

    const [mesNome, anoStr] = mesStr.split('/')
    const mesNum = MESES_NOMES.indexOf(mesNome) + 1
    const anoNum = parseInt(anoStr, 10)

    const cleanValor = (val) => {
      if (typeof val === 'number') return val
      const str = String(val ?? '80.00')
      const n = parseFloat(str.replace(/[^\d,]/g, '').replace(',', '.'))
      return isNaN(n) ? 80 : n
    }
    const valorNum = cleanValor(valorStr)
    const tipoModal = modalPagamento?.tipo ?? 'Mensalidades'
    setModalPagamento(null)

    setLoading(true)
    try {
      if (tipoModal === 'Instrutor') {
        const registrou = await registrarPagamentoInstrutor({
          socio: { ...form, id: Number(id) },
          deps: dependentesSocio,
          dependentes: dependentesSocio,
          mensalidades,
          mesNum,
          anoNum,
          valorNum,
          dataIso,
          formaPagamento,
        })

        if (!registrou) {
          toast.error('Não há cobrança de instrutor para este sócio.')
          setLoading(false)
          return
        }

        toast.success('Pagamento de instrutor registrado com sucesso!')
        carregarDados()
        return
      }

      // 1. Buscar se mensalidade existe
      const m = mensalidades.find(
        mens => mens.mes === mesNum &&
                mens.ano === anoNum &&
                !mens.dependente_id
      )

      let mId;
      if (m) {
        await mensalidadeService.update(m.id, {
          socio_id: Number(id),
          dependente_id: null,
          mes: m.mes,
          ano: m.ano,
          valor: m.valor,
          status: 'Pago',
          data_vencimento: m.data_vencimento
        })
        mId = m.id
      } else {
        const dataVenc = `${anoNum}-${String(mesNum).padStart(2, '0')}-28`
        const novaM = await mensalidadeService.create({
          socio_id: Number(id),
          dependente_id: null,
          mes: mesNum,
          ano: anoNum,
          valor: valorNum,
          status: 'Pago',
          data_vencimento: dataVenc
        })
        mId = novaM.id
      }

      // 2. Criar pagamento
      await pagamentoService.create({
        mensalidade_id: mId,
        data_pagamento: dataIso,
        forma_pagamento: formaPagamento,
        valor_pago: valorNum,
        multa_juros_aplicados: 0
      })

      toast.success('Pagamento registrado com sucesso no servidor!')
      carregarDados()
    } catch (err) {
      console.error(err)
      toast.error(`Erro ao salvar pagamento: ${err.message}`)
      setLoading(false)
    }
  }

  async function handleGerarContrato() {
    setGerandoContrato(true)
    try {
      // import dinâmico: o jspdf só é carregado quando alguém gera o contrato
      const { gerarContratoPdf } = await import('../utils/contratoPdf')
      await gerarContratoPdf(form, dependentesSocio.filter(d => d.status !== 'Inativo'))
    } catch (err) {
      console.error(err)
      toast.error('Erro ao gerar o contrato.')
    } finally {
      setGerandoContrato(false)
    }
  }

  async function handleGerarPedidoCartao() {
    setGerandoPedido(true)
    try {
      // import dinâmico: o jszip só é carregado quando alguém gera a ficha
      const { gerarPedidoCartaoDocx } = await import('../utils/pedidoCartaoDocx')
      await gerarPedidoCartaoDocx(form, cartaoTrad)
    } catch (err) {
      console.error(err)
      toast.error(`Erro ao gerar o pedido de cartão: ${err.message || err}`)
    } finally {
      setGerandoPedido(false)
    }
  }

  const socioInativo = form.status === 'Inativo'

  function handleGerarCartao() {
    if (socioInativo) return
    if (!form.foto) {
      if (podeEditarSocio) {
        setGerarCartaoAposFoto(true)
        setModalFoto(true)
      } else {
        toast.error('O sócio precisa ter uma foto cadastrada para gerar o Comprovante de Vínculo.')
      }
      return
    }
    return gerarCartao()
  }

  async function gerarCartao() {
    setGerandoCartao(true)
    try {
      if (!cartaoTrad) {
        const novoCartao = await cartaoTradService.criarEGerarPdf(id)
        setCartaoTrad(novoCartao)
      } else {
        await cartaoTradService.gerarPdf(cartaoTrad.id)
      }

      toast.success('Cartão gerado com sucesso!')
    } catch (erro) {
      console.error(erro)
      toast.error(`Erro ao gerar cartão: ${erro.message || 'Erro ao gerar o comprovante de vínculo.'}`)
    } finally {
      setGerandoCartao(false)
    }
  }

  const pagos     = historico.filter(p => p.status === 'Pago').length
  const pendentes = historico.filter(p => p.status === 'Pendente' || p.status === 'Atrasado').length
  const somaPago  = historico
    .filter(p => p.status === 'Pago')
    .reduce((acc, p) => acc + p.valorNum, 0)
  const totalPago = `R$ ${somaPago.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`

  return (
    <Layout>
      <main className="flex-1 bg-[#f0f2f5]">
        <div className="max-w-5xl mx-auto px-6 py-7 w-full">

        {/* Voltar */}
        <button
          onClick={() => navigate('/socios')}
          className="flex items-center gap-2 text-blue-600 font-semibold text-sm mb-6 hover:underline cursor-pointer bg-transparent border-none p-0"
        >
          ← Voltar para Sócios
        </button>

        {/* Cabeçalho do sócio */}
        <div className="bg-white rounded-2xl p-6 shadow-[0_4px_12px_rgba(0,0,0,0.08)] mb-6 flex items-center gap-6 flex-wrap">
          {(() => {
            const avatar = form.foto ? (
              <img
                src={form.foto}
                alt={form.nome}
                className="w-full h-full object-cover"
              />
            ) : (
              iniciais(form.nome)
            )
            const classeAvatar = 'w-[80px] h-[80px] rounded-full overflow-hidden bg-[#1a3560] flex items-center justify-center text-white text-2xl font-bold shrink-0'

            return podeEditarSocio ? (
              <button
                type="button"
                onClick={() => setModalFoto(true)}
                title="Clique para alterar a foto"
                aria-label="Alterar foto do sócio"
                className={`${classeAvatar} relative group border-none p-0 cursor-pointer`}
              >
                {avatar}
                <span className="absolute inset-0 bg-black/50 text-white text-xs font-semibold flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
                  Alterar
                </span>
              </button>
            ) : (
              <div className={classeAvatar}>{avatar}</div>
            )
          })()}
          <div className="flex-1 min-w-0">
            <h1 className="text-[#1a3560] text-3xl font-bold mb-1 truncate">{form.nome}</h1>
            <p className="text-gray-500 text-sm mb-3">CPF: {form.cpf} · {form.status === 'Inativo' && form.data_desligamento
                ? `Desligado em ${formatDateBR(form.data_desligamento)}`
                : `Sócio desde ${formatDateBR(form.data_entrada)}`}</p>
            <div className="flex gap-2 flex-wrap">
              <Badge color={form.status === 'Ativo' ? 'green' : 'red'}>{form.status}</Badge>
              <Badge color={statusAutomatico === 'Em dia' ? 'green' : statusAutomatico === 'Atrasado' ? 'red' : statusAutomatico === 'Inativo' ? 'gray' : 'yellow'}>
                {statusAutomatico === 'Em dia' ? 'Mensalidade em dia' : statusAutomatico === 'Atrasado' ? 'Mensalidade atrasada' : statusAutomatico === 'Inativo' ? 'Sócio inativo' : 'Mensalidade pendente'}
              </Badge>
              <Badge color="purple">{form.invernada}</Badge>

                <button
                  onClick={handleGerarCartao}
                  disabled={gerandoCartao || socioInativo}
                  title={socioInativo ? 'Sócio inativo' : undefined}
                  className={`px-5 py-3 rounded-xl font-bold text-sm transition-colors flex items-center gap-2 ${
                    socioInativo
                      ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                      : 'bg-[#047df6] text-white hover:bg-[#0366d6] shadow-[0_4px_12px_rgba(4,125,246,0.3)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed'
                  }`}
                >
                  <IdCard size={18} />
                  {gerandoCartao
                    ? 'Gerando...'
                    : cartaoTrad
                    ? 'Reimprimir Comprovante de Vínculo'
                    : 'Gerar Comprovante de Vínculo (PDF)'}
                </button>
              
                <button
                  onClick={handleGerarContrato}
                  disabled={gerandoContrato}
                  className="bg-[#1a3560] text-white px-5 py-3 rounded-xl font-bold text-sm hover:bg-blue-800 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  <FileText size={18} />
                  {gerandoContrato ? 'Gerando...' : 'Gerar Contrato (PDF)'}
                </button>

                <button
                  onClick={handleGerarPedidoCartao}
                  disabled={gerandoPedido}
                  className="bg-[#1a3560] text-white px-5 py-3 rounded-xl font-bold text-sm hover:bg-blue-800 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  <ClipboardList size={18} />
                  {gerandoPedido ? 'Gerando...' : 'Gerar Pedido de Cartão'}
                </button>

            </div>
          </div>
        </div>

        {/* Dados pessoais */}
        <section className="bg-white rounded-2xl shadow-[0_4px_12px_rgba(0,0,0,0.08)] mb-6 overflow-hidden">
          <div className="bg-[#eef1f8] px-6 py-4 font-bold text-[#1a3560] border-b border-blue-100">
            Dados Pessoais
          </div>
          <div className="p-6">
            {salvo && (
              <div className="mb-5 px-4 py-3 rounded-xl bg-green-50 border border-green-200 text-green-700 text-sm font-semibold">
                ✓ Alterações salvas com sucesso.
              </div>
            )}

            <p className="text-xs text-gray-400 mb-4">* Campo obrigatório</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="flex flex-col gap-2 md:col-span-2">
                <label className="text-sm font-bold">Nome Completo *</label>
                <input type="text" value={form.nome} onChange={e => setField('nome', e.target.value)} className={inputClass} disabled={saving || !podeEditarSocio} />
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-sm font-bold">CPF *</label>
                <input type="text" value={form.cpf} onChange={e => setField('cpf', formatarCPF(e.target.value))} className={inputClass} maxLength={14} disabled={saving || !podeEditarSocio} />
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-sm font-bold">Data de Nascimento</label>
                <input type="date" value={form.data_nascimento} onChange={e => setField('data_nascimento', e.target.value)} className={inputClass} disabled={saving || !podeEditarSocio} />
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-sm font-bold">Telefone</label>
                <input type="text" placeholder="(00) 00000-0000" value={form.telefone} onChange={e => setField('telefone', formatarTelefone(e.target.value))} className={inputClass} maxLength={15} disabled={saving || !podeEditarSocio} />
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-sm font-bold">E-mail</label>
                <input type="email" value={form.email} onChange={e => setField('email', e.target.value)} className={inputClass} disabled={saving || !podeEditarSocio} />
              </div>

              {/* Seção Endereço Detalhado */}
              <div className="border-t border-gray-100 pt-6 mt-2 md:col-span-2 grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="md:col-span-4">
                  <h3 className="text-sm font-bold text-[#1a3560] mb-1">Endereço</h3>
                </div>
                <div className="flex flex-col gap-2 md:col-span-3">
                  <label className="text-sm font-bold">Logradouro / Rua *</label>
                  <input type="text" placeholder="Rua, Avenida, etc." value={form.logradouro}
                    onChange={e => setField('logradouro', e.target.value)} className={inputClass} disabled={saving || !podeEditarSocio} />
                </div>
                <div className="flex flex-col gap-2 col-span-1">
                  <label className="text-sm font-bold">Número *</label>
                  <input type="text" placeholder="123 ou S/N" value={form.numero}
                    onChange={e => setField('numero', e.target.value)} className={inputClass} disabled={saving || !podeEditarSocio} />
                </div>
                <div className="flex flex-col gap-2 md:col-span-2">
                  <label className="text-sm font-bold">Complemento</label>
                  <input type="text" placeholder="Apto, Bloco, etc." value={form.complemento}
                    onChange={e => setField('complemento', e.target.value)} className={inputClass} disabled={saving || !podeEditarSocio} />
                </div>
                <div className="flex flex-col gap-2 md:col-span-2">
                  <label className="text-sm font-bold">Bairro *</label>
                  <input type="text" placeholder="Bairro" value={form.bairro}
                    onChange={e => setField('bairro', e.target.value)} className={inputClass} disabled={saving || !podeEditarSocio} />
                </div>
                <div className="flex flex-col gap-2 md:col-span-2">
                  <label className="text-sm font-bold">Cidade *</label>
                  <input type="text" placeholder="Cidade" value={form.cidade}
                    onChange={e => setField('cidade', e.target.value)} className={inputClass} disabled={saving || !podeEditarSocio} />
                </div>
                <div className="flex flex-col gap-2 col-span-1">
                  <label className="text-sm font-bold">Estado *</label>
                  <input type="text" placeholder="UF" maxLength={2} value={form.estado}
                    onChange={e => setField('estado', e.target.value.toUpperCase())} className={inputClass} disabled={saving || !podeEditarSocio} />
                </div>
                <div className="flex flex-col gap-2 col-span-1">
                  <label className="text-sm font-bold">CEP *</label>
                  <input type="text" placeholder="99999-999" maxLength={9} value={form.cep}
                    onChange={e => setField('cep', formatarCEP(e.target.value))} className={inputClass} disabled={saving || !podeEditarSocio} />
                </div>
              </div>




              <div className="flex flex-col gap-2">
                <label className="text-sm font-bold">Invernada de Dança</label>
                <select
                  value={form.invernada}
                  onChange={e => setField('invernada', e.target.value)}
                  className={`${inputClass} ${!form.dancarino ? 'bg-gray-200 text-gray-400 cursor-not-allowed' : ''}`}
                  disabled={saving || !form.dancarino}
                >
                  {INVERNADAS.map(inv => <option key={inv}>{inv}</option>)}
                </select>
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-sm font-bold">É dançarino?</label>
                <select
                  value={String(form.dancarino)}
                  onChange={e => setField('dancarino', e.target.value === 'true')}
                  className={inputClass}
                  disabled={saving || !podeEditarSocio}
                >
                  <option value="true">Sim</option>
                  <option value="false">Não</option>
                </select>
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-sm font-bold">Número de Dependentes</label>
                <input type="number" value={form.dependentes}
                  onChange={e => setField('dependentes', Number(e.target.value))} className={inputClass} disabled={saving || !podeEditarSocio} />
              </div>
            </div>

            <div className={`flex justify-end gap-3 mt-6 ${podeEditarSocio ? '' : 'hidden'}`}>
              <button
                onClick={cancelar}
                disabled={saving || !podeEditarSocio}
                className="bg-white border border-slate-300 text-gray-700 px-5 py-2.5 rounded-xl font-bold text-sm hover:bg-gray-50 transition-colors cursor-pointer disabled:opacity-50"
              >
                Desfazer alterações
              </button>
              <button
                onClick={salvar}
                disabled={saving || !podeEditarSocio}
                className="bg-blue-600 text-white px-5 py-2.5 rounded-xl font-bold text-sm hover:bg-blue-700 transition-colors shadow-[0_4px_12px_rgba(37,99,235,0.3)] cursor-pointer disabled:opacity-50 flex items-center gap-2"
              >
                {saving ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                    Salvando...
                  </>
                ) : (
                  'Salvar Alterações'
                )}
              </button>
            </div>
          </div>
        </section>

        {/* Dependentes do sócio */}
        <section className="bg-white rounded-2xl shadow-[0_4px_12px_rgba(0,0,0,0.08)] mb-6 p-6">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-[#1a3560] text-xl font-bold">Dependentes</h2>
            {podeEditarSocio && (
              <button
                onClick={abrirModalNovoDependente}
                className="border border-blue-300 text-blue-600 bg-white px-4 py-2.5 rounded-xl text-sm font-bold hover:bg-blue-50 transition-colors"
              >
                + Adicionar Dependente
              </button>
            )}
          </div>

          {form.status === 'Inativo' && (
            <div className="mb-4 px-4 py-3 rounded-xl bg-gray-100 border border-gray-200 text-gray-600 text-sm">
              Este sócio está com a sociedade encerrada, por isso todos os dependentes abaixo também aparecem como <strong>Inativo</strong> automaticamente.
            </div>
          )}

          {dependentesSocio.length === 0 ? (
            <p className="text-sm text-gray-500">Nenhum dependente cadastrado para este sócio.</p>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {dependentesSocio.map(d => (
                <div key={d.id} className="bg-gray-50 rounded-xl p-4 border border-gray-200 flex justify-between items-start gap-4">
                  <div className="flex gap-3">
                    {d.foto
                      ? <img src={d.foto} alt={d.nome} className="w-12 h-12 rounded-full object-cover shrink-0" />
                      : <div className="w-12 h-12 rounded-full bg-blue-100 shrink-0" />}
                    <div>
                         <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-bold text-[#1a3560]">{d.nome}</h4>
                      <Badge color={d.status === 'Inativo' ? 'gray' : 'green'}>{d.status || 'Ativo'}</Badge>
                      <Badge color="purple">{PARENTESCO_LABEL[d.parentesco] || PARENTESCO_LABEL.filho}</Badge>
                    </div>
                    <p className="text-sm text-gray-600">Nascimento: {d.data_nascimento || d.nascimento || '—'}</p>
                    {d.data_maioridade && (
                      <p className="text-xs text-gray-400">
                        {d.status === 'Inativo'
                          ? `Maioridade atingida em ${formatDateBR(d.data_maioridade)}`
                          : `Inativa automaticamente em ${formatDateBR(d.data_maioridade)}`}
                      </p>
                    )}
                    </div>
                  </div>
                  {podeEditarSocio && (
                    <div className="flex items-center gap-2">
                      <button onClick={() => abrirModalEditarDependente(d)} className="bg-white border border-slate-300 text-gray-700 px-3 py-2 rounded-xl text-sm">Editar</button>
                      <button onClick={() => handleDeletarDependente(d.id)} className="bg-red-500 text-white px-3 py-2 rounded-xl text-sm">Excluir</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Histórico de Pagamentos */}
        <section className="bg-white rounded-2xl shadow-[0_4px_12px_rgba(0,0,0,0.08)] mb-6 overflow-hidden">
          <div className="bg-[#eef1f8] px-6 py-4 border-b border-blue-100 flex justify-between items-center gap-3 flex-wrap">
            <span className="font-bold text-[#1a3560]">Histórico de Pagamentos</span>
          </div>
          <div className="p-6">

            {/* Resumo */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
              <div className="bg-gray-50 rounded-xl p-4 text-center">
                <p className="text-gray-500 text-sm mb-1">Total Pago</p>
                <p className="text-[#1a3560] text-2xl font-bold">{totalPago}</p>
              </div>
              <div className="bg-green-50 rounded-xl p-4 text-center">
                <p className="text-gray-500 text-sm mb-1">Pagamentos em Dia</p>
                <p className="text-green-700 text-2xl font-bold">{pagos}</p>
              </div>
              <div className="bg-red-50 rounded-xl p-4 text-center">
                <p className="text-gray-500 text-sm mb-1">Pendentes / Atrasados</p>
                <p className="text-red-600 text-2xl font-bold">{pendentes}</p>
              </div>
            </div>

            {/* Tabela */}
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[600px]">
                <thead>
                  <tr>
                    {['Categoria', 'Mês', 'Valor', 'Status', 'Data de Pagamento', ''].map((h, i) => (
                      <th key={i} className="text-left py-3.5 px-4 border-b border-gray-200 text-sm font-semibold text-gray-600">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {historico.map(p => (
                    <tr key={`${p.anoNum}-${p.mesNum}-${p.categoria}`} className="hover:bg-gray-50 transition-colors">
                      <td className="py-3.5 px-4 border-b border-gray-100 text-sm">{p.categoria}</td>
                      <td className="py-3.5 px-4 border-b border-gray-100 text-sm font-medium">{p.mes}</td>
                      <td className="py-3.5 px-4 border-b border-gray-100 text-sm">{p.valor}</td>
                      <td className="py-3.5 px-4 border-b border-gray-100">
                        {p.status ? (
                          <Badge color={p.status === 'Pago' ? 'green' : p.status === 'Atrasado' ? 'red' : 'yellow'}>
                            {p.status}
                          </Badge>
                        ) : (
                          <span className="text-gray-400 text-sm">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 border-b border-gray-100 text-sm text-gray-500">{p.data}</td>
                      <td className="py-3.5 px-4 border-b border-gray-100 text-right">
                        {podeRegistrarPagamento && (
                          <button
                            type="button"
                            onClick={() => setModalPagamento({
                              tipo: p.categoria === 'Instrutor' ? 'Instrutor' : 'Mensalidades',
                              mesStr: p.mes,
                            })}
                            title={`Registrar pagamento de ${p.categoria.toLowerCase()} — ${p.mes}`}
                            aria-label={`Registrar pagamento de ${p.categoria.toLowerCase()} de ${p.mes}`}
                            className="bg-[#1a3560] text-white w-8 h-8 rounded-xl font-bold text-base leading-none hover:bg-blue-800 transition-colors cursor-pointer border-none shadow-[0_2px_8px_rgba(23,55,183,0.3)]"
                          >
                            +
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {historico.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 px-4 text-center text-sm text-gray-400">
                        Nenhum pagamento registrado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

          </div>
        </section>

        </div>
      </main>

      {modalPagamento && (
        <ModalPagamento
          nomeSocio={form.nome}
          socioId={form.id}
          dataEntrada={form.data_entrada}
          mesPadrao={modalPagamento.mesStr}
          tipoExibicao={modalPagamento.tipo}
          mensalidades={mensalidades}
          pagamentos={pagamentos}
          dependentesDoSocio={dependentesSocio}
          onFechar={() => setModalPagamento(null)}
          onSalvar={handleSalvarPagamento}
        />
      )}

      {modalDependente && (
        <ModalDependente
          socioMatricula={form.matricula || String(form.id)}
          socioEndereco={form.endereco}
          initial={editingDependente}
          onFechar={() => { setModalDependente(false); setEditingDependente(null) }}
          onSalvar={handleSalvarDependenteModal}
        />
      )}

      {modalFoto && (
        <ModalFotoSocio
          nome={form.nome}
          fotoAtual={form.foto}
          salvando={salvandoFoto}
          aviso={gerarCartaoAposFoto ? 'O Comprovante de Vínculo exige uma foto do sócio. Envie uma imagem e o cartão será gerado em seguida.' : ''}
          onCancelar={fecharModalFoto}
          onSalvar={salvarFoto}
        />
      )}
    </Layout>
  )
}
