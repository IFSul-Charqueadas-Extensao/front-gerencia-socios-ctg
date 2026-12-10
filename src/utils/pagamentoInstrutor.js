import { mensalidadeService } from '../services/mensalidadeService'
import { pagamentoService } from '../services/pagamentoService'
import { dependenteService } from '../services/dependenteService'

/**
 * O próprio sócio é cobrado como instrutor quando dança E está marcado como
 * "paga instrutor" (flag `paga_instrutor` do cadastro).
 */
export function titularPagaInstrutor(socio) {
  const danca = socio.danca || socio.is_dancarino || socio.dancarino
  return !!(danca && socio.paga_instrutor)
}

/**
 * Dependente automático "(Titular)" que representa o próprio sócio dançarino
 * nas cobranças de instrutor. Reaproveita o existente ou cria um novo.
 */
export async function obterDependenteTitular(socio, dependentes) {
  const existente = (dependentes || []).find(
    (d) => d.socio_titular_id === socio.id && d.is_titular_dancarino
  )
  if (existente) return existente

  return dependenteService.create({
    socio_titular_id: socio.id,
    nome: `${socio.nome} (Titular)`,
    cpf: socio.cpf || '000.000.000-00',
    data_nascimento: socio.data_nascimento || null,
    dancarino: true,
    is_titular_dancarino: true,
  })
}

/**
 * Registra o pagamento de INSTRUTOR de um sócio num mês.
 *
 * Fica num arquivo próprio para a grade de Pagamentos e a ficha do sócio
 * registrarem exatamente do mesmo jeito. O valor total é dividido entre os
 * dependentes; se o sócio é dançarino e não tem dependentes, é criado o
 * dependente "(Titular)" que representa o próprio sócio.
 *
 * @returns {Promise<boolean>} false quando não há cobrança de instrutor
 *   para o sócio (nada foi gravado), true quando o pagamento foi registrado.
 */
export async function registrarPagamentoInstrutor({
  socio,
  deps,
  dependentes,
  mensalidades,
  mesNum,
  anoNum,
  valorNum,
  dataIso,
  formaPagamento,
}) {
  const listaDeps = [...(deps || [])]

  // Se o sócio é dançarino e não possui dependente, usa o dependente automático
  if (titularPagaInstrutor(socio) && listaDeps.length === 0) {
    listaDeps.push(await obterDependenteTitular(socio, dependentes))
  }

  if (listaDeps.length === 0) return false

  const valorPorDep = valorNum / listaDeps.length

  for (const dep of listaDeps) {
    const mDep = mensalidades.find(
      (mm) =>
        mm.socio_id === socio.id &&
        mm.mes === mesNum &&
        mm.ano === anoNum &&
        mm.dependente_id === dep.id
    )
    let mDepId

    if (mDep) {
      if (mDep.status === 'Pago') continue
      await mensalidadeService.update(mDep.id, { ...mDep, status: 'Pago' })
      mDepId = mDep.id
    } else {
      const dataVenc = `${anoNum}-${String(mesNum).padStart(2, '0')}-28`
      const nova = await mensalidadeService.create({
        socio_id: socio.id,
        dependente_id: dep.id,
        mes: mesNum,
        ano: anoNum,
        valor: valorPorDep,
        status: 'Pago',
        data_vencimento: dataVenc,
      })
      mDepId = nova.id
    }

    await pagamentoService.create({
      mensalidade_id: mDepId,
      data_pagamento: dataIso,
      forma_pagamento: formaPagamento,
      valor_pago: mDep ? mDep.valor : valorPorDep,
      multa_juros_aplicados: 0,
    })
  }

  return true
}
