import JSZip from 'jszip'
import { CTG } from '../data/constants'
import { formatDateBR } from './formattingUtils'
// O modelo é a "Ficha de Pedido do Cartão Tradicionalista" original, com
// marcadores {{CAMPO}} colocados logo após cada rótulo. Para trocar o modelo,
// substitua este arquivo mantendo os marcadores (lista em montarCampos).
import modeloUrl from '../assets/modelos/ficha-pedido-cartao.docx?url'

const MIME_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

function escaparXml(texto) {
  return String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

const texto = (v) => (v == null ? '' : String(v).trim())

/**
 * Monta os valores de cada campo da ficha. O que o sistema não conhece
 * (RG, RT, piquete) fica vazio para ser preenchido à mão depois de impresso.
 *
 * @param {object} socio  objeto do socioMapper (ficha do sócio)
 * @param {object|null} cartao  cartão tradicionalista já gerado para o sócio, se houver
 */
export function montarCampos(socio, cartao) {
  const rua = texto(socio.logradouro)
  const numero = texto(socio.numero)
  const complemento = texto(socio.complemento)

  const endereco = [rua, numero].filter(Boolean).join(', ') + (complemento ? ` (${complemento})` : '')

  return {
    NOME: texto(socio.nome),
    RT: '', // Região Tradicionalista: não existe no cadastro
    ENDERECO: rua ? endereco : '',
    BAIRRO: texto(socio.bairro),
    CEP: texto(socio.cep),
    CIDADE: texto(socio.cidade),
    UF: texto(socio.estado),
    RG: texto(socio.rg), // o cadastro ainda não guarda RG
    CPF: texto(socio.cpf),
    NASCIMENTO: formatDateBR(socio.data_nascimento),
    FONE: texto(socio.telefone),
    ENTIDADE: CTG.razaoSocial,
    PIQUETE: '', // só se aplica a dependentes
    MATRICULA: texto(cartao?.matricula),
    CATEGORIA: 'Titular',
    VALIDADE: formatDateBR(cartao?.data_validade),
    PATRAO: CTG.patrao,
  }
}

/** Preenche o modelo e devolve o arquivo .docx pronto (Blob). */
export async function preencherPedidoCartao(socio, cartao) {
  const resposta = await fetch(modeloUrl)
  if (!resposta.ok) throw new Error('Não foi possível carregar o modelo da ficha.')

  const zip = await JSZip.loadAsync(await resposta.arrayBuffer())
  const arquivo = zip.file('word/document.xml')
  if (!arquivo) throw new Error('Modelo da ficha inválido.')

  const campos = montarCampos(socio, cartao)
  const xml = (await arquivo.async('string')).replace(
    /\{\{([A-Z_]+)\}\}/g,
    (_, chave) => escaparXml(campos[chave] ?? '')
  )
  zip.file('word/document.xml', xml)

  return zip.generateAsync({ type: 'blob', mimeType: MIME_DOCX, compression: 'DEFLATE' })
}

function nomeDoArquivo(nome) {
  const base = (nome || 'socio')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `pedido-cartao-${base || 'socio'}.docx`
}

/** Gera a ficha preenchida e baixa o arquivo. */
export async function gerarPedidoCartaoDocx(socio, cartao) {
  const blob = await preencherPedidoCartao(socio, cartao)

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = nomeDoArquivo(socio.nome)
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
