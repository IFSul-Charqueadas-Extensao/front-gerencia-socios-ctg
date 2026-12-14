import { useState, useMemo } from "react";
import { INVERNADAS } from "../data/constants";
import { MESES_NOMES } from "../utils/formattingUtils";
import { titularPagaInstrutor } from "../utils/pagamentoInstrutor";

// Quantos meses (a partir do atual) o reajuste abrange: de 1 a 12.
const SEM_DEPS = [];
const SEM_MAPA = {};
const OPCOES_MESES = Array.from({ length: 12 }, (_, i) => i + 1);

const moeda = (v) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const chave = (ano, mes) => ano * 100 + mes;

function somarMeses(ano, mes, delta) {
  const indice = ano * 12 + (mes - 1) + delta;
  return [Math.floor(indice / 12), (indice % 12) + 1];
}

// "150", "150,50", "R$ 1.500,00" → número; vazio ou inválido → null
function lerValor(texto) {
  const limpo = String(texto ?? "").replace(/[^\d,]/g, "").replace(",", ".");
  if (!limpo) return null;
  const n = parseFloat(limpo);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

// divide o total em n partes de centavos exatos (a última absorve a sobra)
function dividir(total, n) {
  const base = Math.round((total / n) * 100) / 100;
  return Array.from({ length: n }, (_, k) =>
    k === n - 1 ? Math.round((total - base * (n - 1)) * 100) / 100 : base,
  );
}

// verde = positivo, vermelho = negativo, branco = neutro
function estiloVariacao(valor) {
  if (valor === null || Math.abs(valor) < 0.005) return { cor: "text-white", sinal: "" };
  return valor > 0
    ? { cor: "text-green-400", sinal: "+" }
    : { cor: "text-red-400", sinal: "−" };
}

/**
 * Reajuste de valores a partir do mês atual, por um número de meses escolhido
 * (1 a 12). O valor pode ser 0.
 *
 * Modo Mensalidades (padrão): mensalidade do titular de todos os sócios ativos
 * (ou de uma invernada).
 * Modo Instrutor (`socioAlvo` informado): só o sócio da linha. O valor é o total
 * do mês e é dividido entre os dependentes (ou fica com o titular dançarino).
 *
 * Modo Instrutor geral (`instrutorGeral`): todos os sócios ativos (ou de uma
 * invernada) que pagam instrutor. O novo valor vale para cada dependente (ou
 * para o titular dançarino), sem divisão.
 *
 * Em todos:
 *  - mensalidade existente e NÃO paga → recebe o novo valor;
 *  - mês sem mensalidade dentro do período → é criada como Pendente;
 *  - mensalidade paga, meses passados e meses fora do período → nunca mudam.
 */
export default function ModalAtualizarMensalidade({
  socios,
  mensalidades,
  socioAlvo = null,
  depsAlvo = SEM_DEPS,
  instrutorGeral = false,
  dependentesPorSocio = SEM_MAPA,
  processando,
  onFechar,
  onConfirmar,
}) {
  const modoInstrutor = !!socioAlvo;
  const modoInstrutorGeral = !modoInstrutor && !!instrutorGeral;

  const [valorTexto, setValorTexto] = useState("");
  const [meses, setMeses] = useState(1);
  const [porInvernada, setPorInvernada] = useState(false);
  const [invernada, setInvernada] = useState(INVERNADAS[0]);

  const hoje = new Date();
  const mesAtual = hoje.getMonth() + 1;
  const anoAtual = hoje.getFullYear();
  const [anoFim, mesFim] = somarMeses(anoAtual, mesAtual, meses - 1);
  const periodo =
    meses === 1
      ? `${MESES_NOMES[mesAtual - 1]}/${anoAtual}`
      : `${MESES_NOMES[mesAtual - 1]}/${anoAtual} a ${MESES_NOMES[mesFim - 1]}/${anoFim}`;

  const novoValor = lerValor(valorTexto);

  // Plano do reajuste, independente do valor digitado. Cada item é uma
  // mensalidade a atualizar ou criar, com o valor que tinha antes (`antes`),
  // a posição do mês no período (`indice`, 0 = mês atual) e a parcela do
  // valor que lhe cabe (`k` de `n`; no modo Mensalidades é sempre 0 de 1).
  const plano = useMemo(() => {
    const chaveAtual = chave(anoAtual, mesAtual);

    // alvos: [{ socio, linhas: [{ dependenteId, titular }] }]
    let alvos;
    if (modoInstrutor) {
      const linhas = depsAlvo.length
        ? depsAlvo.map((d) => ({ dependenteId: d.id }))
        : titularPagaInstrutor(socioAlvo)
          ? [{ dependenteId: null, titular: true }]
          : [];
      alvos = [{ socio: socioAlvo, linhas }];
    } else {
      alvos = socios
        .filter((s) => s.status === "Ativo" && (!porInvernada || s.invernada === invernada))
        .map((s) => {
          if (!modoInstrutorGeral) return { socio: s, linhas: [{ dependenteId: null }] };
          const deps = dependentesPorSocio[s.id] || [];
          const linhas = deps.length
            ? deps.map((d) => ({ dependenteId: d.id }))
            : titularPagaInstrutor(s)
              ? [{ dependenteId: null, titular: true }]
              : [];
          return { socio: s, linhas };
        });
    }

    const itens = [];

    for (const { socio: s, linhas } of alvos) {
      let chaveEntrada = 0;
      if (s.data_entrada) {
        const [a, m] = s.data_entrada.split("-").map((n) => parseInt(n, 10));
        chaveEntrada = chave(a, m);
      }

      linhas.forEach((linha, k) => {
        const doAlvo = mensalidades.filter(
          (m) =>
            m.socio_id === s.id &&
            (linha.dependenteId ? m.dependente_id === linha.dependenteId : !m.dependente_id),
        );
        // modo Instrutor sem dependente cadastrado ainda: não há registros
        const porChave = new Map(doAlvo.map((m) => [chave(m.ano, m.mes), m]));

        // valor de referência para meses sem registro: o da mensalidade mais
        // recente até o mês atual (ou, na falta, a mais recente que existir)
        const ordenadas = [...doAlvo].sort((a, b) => chave(b.ano, b.mes) - chave(a.ano, a.mes));
        const referencia =
          ordenadas.find((m) => chave(m.ano, m.mes) <= chaveAtual) ?? ordenadas[0] ?? null;
        const valorReferencia = referencia ? Number(referencia.valor || 0) : 0;

        for (let i = 0; i < meses; i++) {
          const [ano, mes] = somarMeses(anoAtual, mesAtual, i);
          if (chave(ano, mes) < chaveEntrada) continue; // ainda não era sócio

          // só o modo Instrutor individual divide o total entre os dependentes
          const base = {
            indice: i,
            k: modoInstrutor ? k : 0,
            n: modoInstrutor ? linhas.length : 1,
          };
          const existente = porChave.get(chave(ano, mes));
          if (existente) {
            if (existente.status === "Pago") continue;
            itens.push({ ...base, tipo: "atualizar", m: existente, antes: Number(existente.valor || 0) });
          } else {
            itens.push({
              ...base,
              tipo: "criar",
              socioId: s.id,
              dependenteId: linha.dependenteId,
              titular: !!linha.titular,
              ano,
              mes,
              antes: valorReferencia,
            });
          }
        }
      });
    }

    return itens;
  }, [socios, mensalidades, socioAlvo, depsAlvo, modoInstrutor, modoInstrutorGeral, dependentesPorSocio, porInvernada, invernada, meses, mesAtual, anoAtual]);

  // valor final de cada item (no modo Instrutor, a parcela do total)
  const valorDoItem = (i) => dividir(novoValor, i.n)[i.k];

  const qtdAtualizar = plano.filter((i) => i.tipo === "atualizar").length;
  const qtdCriar = plano.length - qtdAtualizar;

  const delta = (i) => valorDoItem(i) - i.antes;
  const variacaoDoMes =
    novoValor === null
      ? null
      : plano.filter((i) => i.indice === 0).reduce((acc, i) => acc + delta(i), 0);
  const variacaoTotal = novoValor === null ? null : plano.reduce((acc, i) => acc + delta(i), 0);
  const baseDoMes = plano.filter((i) => i.indice === 0).reduce((acc, i) => acc + i.antes, 0);
  const percentual =
    variacaoDoMes !== null && baseDoMes > 0 ? (variacaoDoMes / baseDoMes) * 100 : null;

  const estiloMes = estiloVariacao(variacaoDoMes);
  const estiloTotal = estiloVariacao(variacaoTotal);

  const podeConfirmar = novoValor !== null && plano.length > 0 && !processando;

  const titulo = modoInstrutor || modoInstrutorGeral ? "Atualizar Instrutor" : "Atualizar Mensalidade";

  return (
    <div className="fixed inset-0 bg-black/50 z-[999] flex items-center justify-center p-4 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-atualizar-mensalidade"
        className="bg-white w-full max-w-[500px] rounded-2xl shadow-[0_8px_32px_rgba(0,0,0,0.18)] overflow-hidden"
      >
        <div className="bg-[#1a3560] px-6 py-5 flex justify-between items-start">
          <div>
            <h2 id="titulo-atualizar-mensalidade" className="text-white text-lg font-bold">
              {titulo}
            </h2>
            <p className="text-blue-200 text-sm mt-1">
              {modoInstrutor ? `${socioAlvo.nome} — ` : ""}
              {periodo}
            </p>
          </div>
          <button
            type="button"
            onClick={onFechar}
            disabled={processando}
            className="text-white/60 hover:text-white text-xl font-bold bg-transparent border-none cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              {modoInstrutor
                ? "Novo valor do instrutor por mês (R$)"
                : modoInstrutorGeral
                  ? "Novo valor do instrutor por mês (R$)"
                  : "Novo valor da mensalidade (R$)"}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={valorTexto}
              onChange={(e) => setValorTexto(e.target.value)}
              disabled={processando}
              placeholder="Ex: R$ 120,00"
              className="w-full px-3.5 py-3.5 border-none rounded-xl bg-gray-100 text-sm outline-none focus:ring-2 focus:ring-blue-200"
            />
            {modoInstrutor && depsAlvo.length > 1 && (
              <p className="text-xs text-gray-500 mt-1">
                O valor é o total do mês e será dividido entre {depsAlvo.length} dependentes.
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Período a atualizar
            </label>
            <select
              value={meses}
              onChange={(e) => setMeses(Number(e.target.value))}
              disabled={processando}
              className="w-full px-3.5 py-3.5 border-none rounded-xl bg-gray-100 text-sm outline-none focus:ring-2 focus:ring-blue-200"
            >
              {OPCOES_MESES.map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? "Somente este mês" : n === 12 ? "12 meses (1 ano)" : `${n} meses`}
                </option>
              ))}
            </select>
          </div>

          {!modoInstrutor && (
            <div className="bg-gray-50 rounded-xl p-3.5">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-sm font-semibold text-gray-700">
                  Alterar apenas uma invernada
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={porInvernada}
                  onChange={(e) => setPorInvernada(e.target.checked)}
                  disabled={processando}
                  className="w-5 h-5 accent-[#1a3560] cursor-pointer"
                />
              </label>
              <p className="text-xs text-gray-500 mt-1">
                {porInvernada
                  ? "Somente os sócios da invernada escolhida serão reajustados."
                  : modoInstrutorGeral
                    ? "Desligado: o novo valor vale para todos os sócios ativos que pagam instrutor."
                    : "Desligado: o novo valor vale para todos os sócios ativos."}
              </p>

              {porInvernada && (
                <select
                  value={invernada}
                  onChange={(e) => setInvernada(e.target.value)}
                  disabled={processando}
                  className="w-full mt-3 px-3.5 py-3 border-none rounded-xl bg-white text-sm outline-none focus:ring-2 focus:ring-blue-200"
                >
                  {INVERNADAS.map((inv) => (
                    <option key={inv}>{inv}</option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* Variação de arrecadação */}
          <div className="bg-[#1a3560] rounded-xl p-4">
            <p className="text-blue-200 text-xs font-bold uppercase tracking-wide mb-1">
              Variação de arrecadação por mês
            </p>
            <p className={`text-2xl font-bold ${estiloMes.cor}`}>
              {variacaoDoMes === null ? "—" : `${estiloMes.sinal}${moeda(Math.abs(variacaoDoMes))}`}
              {percentual !== null && Math.abs(variacaoDoMes) >= 0.005 && (
                <span className="text-sm font-semibold ml-2">
                  ({estiloMes.sinal}
                  {Math.abs(percentual).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%)
                </span>
              )}
            </p>
            <p className="text-blue-200 text-xs mt-2">
              {meses === 1 ? "No período" : `Em ${meses} meses`}:{" "}
              <span className={`font-bold ${estiloTotal.cor}`}>
                {variacaoTotal === null ? "—" : `${estiloTotal.sinal}${moeda(Math.abs(variacaoTotal))}`}
              </span>
            </p>
            <p className="text-blue-200 text-xs mt-1">
              {plano.length === 0
                ? "Nenhuma mensalidade a atualizar neste período/filtro."
                : `${qtdAtualizar} mensalidade(s) em aberto serão atualizadas e ${qtdCriar} nova(s) serão criadas como Pendente.`}
            </p>
          </div>

          <p className="text-xs text-gray-500">
            Meses anteriores, meses fora do período e mensalidades já pagas <strong>não</strong> são alterados.
          </p>

          <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
            <button
              type="button"
              onClick={onFechar}
              disabled={processando}
              className="px-5 py-2.5 rounded-xl border border-gray-200 text-gray-600 font-semibold text-sm hover:bg-gray-50 transition-colors cursor-pointer bg-white disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() =>
                onConfirmar({
                  itens: plano.map((i) => ({ ...i, valor: valorDoItem(i) })),
                })
              }
              disabled={!podeConfirmar}
              className="px-6 py-2.5 rounded-xl bg-blue-600 text-white font-bold text-sm hover:bg-blue-700 transition-colors cursor-pointer shadow-md border-none disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {processando ? "Atualizando..." : titulo}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
