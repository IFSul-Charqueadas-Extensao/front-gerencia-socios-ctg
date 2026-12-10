export function calcularStatusSocio(socio, mensalidadesData) {
  // Se o sócio estiver Inativo, seu status cadastral global de mensalidade é Inativo
  if (socio.status === 'Inativo') {
    return 'Inativo'
  }

  const hoje = new Date()
  const currentYear = hoje.getFullYear()
  const currentMonth = hoje.getMonth() + 1 // 1-12

  // Calcular o limite de lookback: 4 meses anteriores ao mês atual
  // Ex: se hoje é Maio/2026 (5), o limite de 4 meses anteriores é Janeiro/2026 (1)
  let limiteAno = currentYear
  let limiteMes = currentMonth - 4
  if (limiteMes <= 0) {
    limiteAno -= 1
    limiteMes += 12
  }

  // Parse da data de admissão (entrada) do sócio
  let entradaAno = 0
  let entradaMes = 0
  if (socio.data_entrada) {
    const partes = socio.data_entrada.split('-')
    entradaAno = parseInt(partes[0], 10)
    entradaMes = parseInt(partes[1], 10)
  }

  // Filtrar as mensalidades do sócio titular
  const socioMensalidades = (mensalidadesData || []).filter(
    m => m.socio_id === socio.id && !m.dependente_id
  )

  // 1. Verificar se em algum dos 4 meses anteriores o sócio NÃO pagou
  let temAtrasoAnterior = false
  for (let i = 1; i <= 4; i++) {
    let m = currentMonth - i
    let y = currentYear
    if (m <= 0) {
      m += 12
      y -= 1
    }
    // Pular meses anteriores à admissão do sócio
    if (y < entradaAno || (y === entradaAno && m < entradaMes)) continue
    const pagamento = socioMensalidades.find(mt => mt.ano === y && mt.mes === m)
    if (!pagamento || pagamento.status !== 'Pago') {
      temAtrasoAnterior = true
      break
    }
  }

  if (temAtrasoAnterior) {
    return 'Atrasado'
  }

  // 2. Verificar o status do MÊS ATUAL
  const jaEstavaCadastradoNoMesAtual = currentYear > entradaAno || (currentYear === entradaAno && currentMonth >= entradaMes)

  if (jaEstavaCadastradoNoMesAtual) {
    const mensalidadeAtual = socioMensalidades.find(m => m.ano === currentYear && m.mes === currentMonth)
    
    if (mensalidadeAtual) {
      if (mensalidadeAtual.status === 'Pago') {
        return 'Em dia'
      } else {
        // no mês atual, fica pendente até o final do mês antes de ser considerado em atraso
        return 'Pendente'
      }
    }

    // Se ainda não foi criada no banco, fica como Pendente
    return 'Pendente'
  }

  // Se a admissão for no futuro, considera-se em dia
  return 'Em dia'
}


export function levantarPendenciasFinanceiras(socio, mensalidadesData) {
  const hoje = new Date()
  const ano = hoje.getFullYear()
  const mes = hoje.getMonth() + 1

  const abertas = (mensalidadesData || []).filter(m =>
    m.socio_id === socio.id &&
    m.status !== 'Pago' &&
    (m.ano < ano || (m.ano === ano && m.mes <= mes))
  )

  const total = abertas.reduce((acc, m) => acc + Number(m.valor || 0), 0)
  const statusAuto = calcularStatusSocio(socio, mensalidadesData)

  return {
    mensalidades: abertas,
    total,
    temPendencia: abertas.length > 0 || statusAuto === 'Atrasado',
  }
}


// ---------------------------------------------------------------------------
// Status de um MÊS de cobrança (grade de Pagamentos, modal e histórico do sócio)
//
// Regra:
//   - Pago      → já quitado;
//   - Atrasado  → NÃO pago e o mês é ANTERIOR ao mês atual;
//   - Pendente  → NÃO pago e o mês é EXATAMENTE o mês atual;
//   - null      → sem status: mês futuro (Pendente nunca passa do mês atual)
//                 ou mês anterior à entrada do sócio (não havia cobrança).
// O status gravado no banco para meses não pagos ('Pendente'/'Atrasado') é
// ignorado de propósito: o que vale é a posição do mês em relação a hoje.
// ---------------------------------------------------------------------------

/** Status de um mês que NÃO foi pago, conforme a posição em relação ao mês atual */
export function statusDeNaoPago(mesNum, anoNum) {
  const hoje = new Date()
  const anoAtual = hoje.getFullYear()
  const mesAtual = hoje.getMonth() + 1

  if (anoNum < anoAtual || (anoNum === anoAtual && mesNum < mesAtual)) return 'Atrasado'
  if (anoNum === anoAtual && mesNum === mesAtual) return 'Pendente'
  return null
}

/** Status de um mês que possui mensalidade registrada (statusBruto vem do banco) */
export function statusDoMes(statusBruto, mesNum, anoNum) {
  if (statusBruto === 'Pago') return 'Pago'
  return statusDeNaoPago(mesNum, anoNum)
}

/** Status de um mês SEM mensalidade registrada (considera a data de entrada do sócio) */
export function statusMesSemRegistro(dataEntrada, mesNum, anoNum) {
  if (dataEntrada) {
    const [entradaAno, entradaMes] = dataEntrada.split('-').map(n => parseInt(n, 10))
    if (anoNum < entradaAno || (anoNum === entradaAno && mesNum < entradaMes)) return null
  }
  return statusDeNaoPago(mesNum, anoNum)
}
