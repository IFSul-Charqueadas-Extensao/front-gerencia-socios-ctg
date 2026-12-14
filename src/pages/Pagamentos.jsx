import { useState, useMemo, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle,
  Clock,
  CreditCard,
  Search,
  ChevronLeft,
  ChevronRight,
  Users,
  Plus,
} from "lucide-react";
import Layout from "../components/Layout";
import EmptyState from "../components/EmptyState";
import Paginacao, { ITENS_POR_PAGINA } from "../components/Paginacao";
import ModalPagamento from "../components/ModalPagamento";
import ModalAtualizarMensalidade from "../components/ModalAtualizarMensalidade";
import { useAuth } from "../contexts/AuthContext";
import { socioService } from "../services/socioService";
import { mensalidadeService } from "../services/mensalidadeService";
import { pagamentoService } from "../services/pagamentoService";
import { dependenteService } from "../services/dependenteService";
import { useToast } from "../contexts/ToastContext";
import { MESES_NOMES, iniciais, parseMoeda } from "../utils/formattingUtils";
import { statusDeNaoPago, statusDoMes, statusMesSemRegistro } from "../utils/statusHelper";
import { registrarPagamentoInstrutor, obterDependenteTitular, titularPagaInstrutor } from "../utils/pagamentoInstrutor";

const MESES_CURTOS = MESES_NOMES.map((m) => m.slice(0, 3));

// Cálculo focado APENAS no sócio titular (Mensalidade Social - dependente_id nulo)
function calcularCelulaMensalidade(socio, meMensalidades, mePagamentos, mesNum, anoNum) {
  const m = meMensalidades.find(
    (mm) =>
      mm.socio_id === socio.id &&
      mm.mes === mesNum &&
      mm.ano === anoNum &&
      !mm.dependente_id,
  );

  if (!m) {
    return {
      mes: mesNum,
      ano: anoNum,
      valor: 0,
      status: statusMesSemRegistro(socio.data_entrada, mesNum, anoNum),
      data: null,
      existentes: [],
    };
  }

  const p = mePagamentos.find((pg) => pg.mensalidade_id === m.id);
  const pago = m.status === "Pago";

  return {
    mes: mesNum,
    ano: anoNum,
    valor: Number(p ? p.valor_pago : m.valor),
    status: statusDoMes(m.status, mesNum, anoNum),
    data: pago && p ? p.data_pagamento : null,
    existentes: [{ mensalidade: m, pagamento: p, pago }],
  };
}

// Cálculo focado em Instrutor (Dependentes e/ou Sócio Dançarino)
function calcularCelulaInstrutor(socio, deps, meMensalidades, mePagamentos, mesNum, anoNum) {
  const temDeps = deps && deps.length > 0;

  if (!temDeps && !titularPagaInstrutor(socio)) {
    return {
      mes: mesNum,
      ano: anoNum,
      valor: 0,
      status: "N/A",
      data: null,
      dependentesIncluidos: [],
      existentes: [],
    };
  }

  if (temDeps) {
    const detalhes = deps.map((d) => {
      const m = meMensalidades.find(
        (mm) =>
          mm.socio_id === socio.id &&
          mm.mes === mesNum &&
          mm.ano === anoNum &&
          mm.dependente_id === d.id,
      );
      if (!m) return { dependente: d, existe: false };
      const p = mePagamentos.find((pg) => pg.mensalidade_id === m.id);
      return {
        dependente: d,
        existe: true,
        mensalidade: m,
        pagamento: p,
        pago: m.status === "Pago",
      };
    });

    const existentes = detalhes.filter((d) => d.existe);

    if (existentes.length === 0) {
      return {
        mes: mesNum,
        ano: anoNum,
        valor: 0,
        status: statusMesSemRegistro(socio.data_entrada, mesNum, anoNum),
        data: null,
        dependentesIncluidos: [],
        existentes: [],
      };
    }

    const valor = existentes.reduce(
      (acc, d) => acc + Number(d.pagamento ? d.pagamento.valor_pago : d.mensalidade.valor),
      0,
    );

    // Atrasado = mês anterior ao atual; Pendente = mês atual; futuro = sem status
    const status = existentes.every((d) => d.pago)
      ? "Pago"
      : statusDeNaoPago(mesNum, anoNum);

    const dataPagamento =
      existentes
        .filter((d) => d.pago && d.pagamento)
        .map((d) => d.pagamento.data_pagamento)
        .sort()
        .at(-1) || null;

    const dependentesIncluidos = existentes.map((d) => d.nome_completo || d.nome);

    return {
      mes: mesNum,
      ano: anoNum,
      valor,
      status,
      data: dataPagamento,
      dependentesIncluidos,
      existentes,
    };
  }

  return {
    mes: mesNum,
    ano: anoNum,
    valor: 0,
    status: statusMesSemRegistro(socio.data_entrada, mesNum, anoNum),
    data: null,
    dependentesIncluidos: [socio.nome],
    existentes: [],
  };
}

export default function Pagamentos() {
  const { podeEscrever } = useAuth();
  const podeRegistrar = podeEscrever("pagamentos");

  const toast = useToast();
  const [socios, setSocios] = useState([]);
  const [mensalidades, setMensalidades] = useState([]);
  const [pagamentos, setPagamentos] = useState([]);
  const [dependentes, setDependentes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [anoFoco, setAnoFoco] = useState(() => new Date().getFullYear());
  const [busca, setBusca] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("Todos");
  const [tipoExibicao, setTipoExibicao] = useState("Mensalidades");
  const [modalAlvo, setModalAlvo] = useState(null);
  // null = fechado; { socio, deps } = instrutor de um sócio; {} = mensalidades em geral
  const [modalAtualizar, setModalAtualizar] = useState(null);
  const [atualizando, setAtualizando] = useState(false);
  const [pagina, setPagina] = useState(1);

  const carregarDados = useCallback(() => {
    setLoading(true);
    Promise.all([
      socioService.getAll(),
      mensalidadeService.getAll(),
      pagamentoService.getAll(),
      dependenteService.getAll(),
    ])
      .then(([sociosData, mensalidadesData, pagamentosData, dependentesData]) => {
        setSocios(sociosData);
        setMensalidades(mensalidadesData);
        setPagamentos(pagamentosData);
        setDependentes(dependentesData);
        setLoading(false);
      })
      .catch((err) => {
        console.error(err);
        toast.error(`Erro ao carregar dados de pagamentos: ${err.message}`);
        setLoading(false);
      });
  }, [toast]);

  useEffect(() => {
    carregarDados();
  }, [carregarDados]);

  const hoje = new Date();
  const mesAtualReal = hoje.getMonth() + 1;
  const anoAtualReal = hoje.getFullYear();
  const colFocoIdx = anoFoco === anoAtualReal ? mesAtualReal - 1 : 0;
  const mesFocoLabel = `${MESES_NOMES[colFocoIdx]}/${anoFoco}`;

  const dependentesPorSocio = useMemo(() => {
    const mapa = {};
    for (const d of dependentes) {
      if (!mapa[d.socio_titular_id]) mapa[d.socio_titular_id] = [];
      mapa[d.socio_titular_id].push(d);
    }
    return mapa;
  }, [dependentes]);

  const linhas = useMemo(() => {
    return socios.map((s) => {
      const deps = dependentesPorSocio[s.id] || [];
      const colunas = MESES_CURTOS.map((_, i) => {
        const mesNum = i + 1;
        return tipoExibicao === "Mensalidades"
          ? calcularCelulaMensalidade(s, mensalidades, pagamentos, mesNum, anoFoco)
          : calcularCelulaInstrutor(s, deps, mensalidades, pagamentos, mesNum, anoFoco);
      });
      // A ordem da lista usa SEMPRE o mês/ano reais de hoje: se dependesse do
      // ano exibido, as linhas mudariam de posição a cada troca de ano.
      const celulaHoje =
        anoFoco === anoAtualReal
          ? colunas[mesAtualReal - 1]
          : tipoExibicao === "Mensalidades"
            ? calcularCelulaMensalidade(s, mensalidades, pagamentos, mesAtualReal, anoAtualReal)
            : calcularCelulaInstrutor(s, deps, mensalidades, pagamentos, mesAtualReal, anoAtualReal);
      return {
        ...s,
        deps,
        colunas,
        statusFoco: colunas[colFocoIdx].status,
        statusOrdem: celulaHoje.status,
      };
    });
  }, [socios, mensalidades, pagamentos, dependentesPorSocio, anoFoco, tipoExibicao, colFocoIdx, mesAtualReal, anoAtualReal]);

  const totalPagos = linhas.filter((l) => l.statusFoco === "Pago").length;
  const totalPendentes = linhas.filter(
    (l) => l.statusFoco === "Pendente" || l.statusFoco === "Atrasado",
  ).length;
  const totalArrecadado = linhas
    .filter((l) => l.statusFoco === "Pago")
    .reduce((acc, l) => acc + parseMoeda(l.colunas[colFocoIdx].valor), 0);

  const STATUS_ORDEM = { Atrasado: 0, Pendente: 1, Pago: 2, "N/A": 3 };

  const filtrados = linhas
    .filter((l) => {
      const matchBusca = (l.nome || "")
        .toLowerCase()
        .includes(busca.toLowerCase());

      const matchStatus =
        filtroStatus === "Todos" ||
        l.colunas.some((c) => c.status === filtroStatus);

      return matchBusca && matchStatus;
    })
    .sort((a, b) => {
      const ordemA = STATUS_ORDEM[a.statusOrdem] ?? 3;
      const ordemB = STATUS_ORDEM[b.statusOrdem] ?? 3;
      if (ordemA !== ordemB) return ordemA - ordemB;
      return (a.nome || "").localeCompare(b.nome || "", "pt-BR");
    });

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / ITENS_POR_PAGINA));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const visiveis = filtrados.slice(
    (paginaAtual - 1) * ITENS_POR_PAGINA,
    paginaAtual * ITENS_POR_PAGINA,
  );

  function mudarPagina(p) {
    setPagina(p);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function abrirModal(socio, mesNum, anoNum) {
    if (!podeRegistrar) return;

    const deps = dependentesPorSocio[socio.id] || [];
    if (tipoExibicao === "Instrutor" && !titularPagaInstrutor(socio) && deps.length === 0) {
      toast.error("Este sócio não paga instrutor e não possui dependentes.");
      return;
    }

    setModalAlvo({
      socio,
      deps,
      mesStr: `${MESES_NOMES[mesNum - 1]}/${anoNum}`,
      tipoExibicao,
    });
  }

  async function handleSalvarPagamento(payload) {
    const { mesStr, valorStr, dataIso, formaPagamento } = payload;
    const [mesNome, anoStr] = mesStr.split("/");
    const mesNum = MESES_NOMES.indexOf(mesNome) + 1;
    const anoNum = parseInt(anoStr, 10);
    const valorNum = parseMoeda(valorStr);
    const { socio, deps, tipoExibicao: tipoModal } = modalAlvo;

    setLoading(true);
    try {
      if (tipoModal === "Mensalidades") {
        const mSocio = mensalidades.find(
          (mm) =>
            mm.socio_id === socio.id &&
            mm.mes === mesNum &&
            mm.ano === anoNum &&
            !mm.dependente_id,
        );
        let mSocioId;
        if (mSocio) {
          await mensalidadeService.update(mSocio.id, {
            ...mSocio,
            status: "Pago",
          });
          mSocioId = mSocio.id;
        } else {
          const dataVenc = `${anoNum}-${String(mesNum).padStart(2, "0")}-28`;
          const nova = await mensalidadeService.create({
            socio_id: socio.id,
            dependente_id: null,
            mes: mesNum,
            ano: anoNum,
            valor: valorNum,
            status: "Pago",
            data_vencimento: dataVenc,
          });
          mSocioId = nova.id;
        }
        await pagamentoService.create({
          mensalidade_id: mSocioId,
          data_pagamento: dataIso,
          forma_pagamento: formaPagamento,
          valor_pago: mSocio ? mSocio.valor : valorNum,
          multa_juros_aplicados: 0,
        });
      } else {
        // Pagamento de Instrutor
        const registrou = await registrarPagamentoInstrutor({
          socio,
          deps,
          dependentes,
          mensalidades,
          mesNum,
          anoNum,
          valorNum,
          dataIso,
          formaPagamento,
        });

        if (!registrou) {
          toast.error("Não há cobrança de instrutor para este sócio.");
          setLoading(false);
          setModalAlvo(null);
          return;
        }
      }

      toast.success("Pagamento registrado com sucesso!");
      carregarDados();
    } catch (err) {
      console.error(err);
      toast.error(`Erro ao salvar pagamento: ${err.message}`);
      setLoading(false);
    }
    setModalAlvo(null);
  }

  function abrirAtualizarInstrutor(socio) {
    const deps = dependentesPorSocio[socio.id] || [];
    if (!titularPagaInstrutor(socio) && deps.length === 0) {
      toast.error("Este sócio não paga instrutor e não possui dependentes.");
      return;
    }
    setModalAtualizar({ socio, deps });
  }

  // Reajuste: grava o plano montado pelo modal (cada item já traz o seu `valor`) —
  // atualiza as mensalidades em aberto e cria as dos meses que ainda não existem.
  // Em lotes, para não abrir dezenas de requisições de uma vez.
  async function handleAtualizarMensalidades({ itens }) {
    setAtualizando(true);

    let atualizadas = 0;
    let criadas = 0;
    let falhas = 0;

    try {
      // sócio dançarino sem dependente: usa/cria o dependente "(Titular)"
      const idsTitulares = [...new Set(itens.filter((i) => i.titular).map((i) => i.socioId))];
      for (const socioId of idsTitulares) {
        const socioTitular =
          modalAtualizar?.socio?.id === socioId
            ? modalAtualizar.socio
            : socios.find((s) => s.id === socioId);
        if (!socioTitular) continue;
        const dep = await obterDependenteTitular(socioTitular, dependentes);
        itens.forEach((i) => {
          if (i.titular && i.socioId === socioId) i.dependenteId = dep.id;
        });
      }
    } catch (err) {
      console.error(err);
      toast.error(`Erro ao preparar o instrutor: ${err.message}`);
      setAtualizando(false);
      return;
    }

    for (let i = 0; i < itens.length; i += 10) {
      const lote = itens.slice(i, i + 10);
      const resultados = await Promise.allSettled(
        lote.map((item) =>
          item.tipo === "atualizar"
            ? mensalidadeService.update(item.m.id, { ...item.m, valor: item.valor })
            : mensalidadeService.create({
                socio_id: item.socioId,
                dependente_id: item.dependenteId ?? null,
                mes: item.mes,
                ano: item.ano,
                valor: item.valor,
                status: "Pendente",
                data_vencimento: `${item.ano}-${String(item.mes).padStart(2, "0")}-28`,
              }),
        ),
      );
      resultados.forEach((r, idx) => {
        if (r.status !== "fulfilled") falhas++;
        else if (lote[idx].tipo === "atualizar") atualizadas++;
        else criadas++;
      });
    }

    const rotulo = modalAtualizar?.socio || modalAtualizar?.instrutorGeral ? "Instrutor" : "Mensalidade";
    setAtualizando(false);
    setModalAtualizar(null);

    const resumo = `${atualizadas} atualizada(s) e ${criadas} criada(s)`;
    if (falhas > 0) {
      toast.error(`${falhas} mensalidade(s) falharam. ${resumo}.`);
    } else {
      toast.success(`${rotulo} atualizado: ${resumo}.`);
    }

    carregarDados();
  }

  if (loading) {
    return (
      <Layout>
        <main className="flex-1 bg-[#f0f2f5] flex items-center justify-center py-24">
          <div className="flex flex-col items-center">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600 mb-3"></div>
            <p className="text-gray-500 text-sm">Carregando dados de pagamentos...</p>
          </div>
        </main>
      </Layout>
    );
  }

  return (
    <Layout>
      <main className="flex-1 bg-[#f0f2f5]">
        <div className="max-w-7xl mx-auto px-6 py-7">
          {/* Cabeçalho */}
          <div className="flex justify-between items-start mb-7 flex-wrap gap-4">
            <div>
              <h1 className="text-[#1a3560] text-3xl font-bold mb-1">Pagamentos</h1>
              <p className="text-gray-500">
                Grade de mensalidades por mês, estilo planilha
              </p>
            </div>

          </div>

          {/* Cards de Resumo */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-6">
            <div className="bg-white rounded-2xl p-5 shadow-[0_4px_12px_rgba(0,0,0,0.08)] flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                <CreditCard size={22} />
              </div>
              <div>
                <p className="text-gray-500 text-sm">
                  Total {tipoExibicao} — {mesFocoLabel}
                </p>
                <p className="text-2xl font-bold text-[#1a3560]">
                  R${" "}
                  {totalArrecadado.toLocaleString("pt-BR", {
                    minimumFractionDigits: 2,
                  })}
                </p>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-5 shadow-[0_4px_12px_rgba(0,0,0,0.08)] flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-green-100 text-green-600 flex items-center justify-center shrink-0">
                <CheckCircle size={22} />
              </div>
              <div>
                <p className="text-gray-500 text-sm">Pagamentos confirmados</p>
                <p className="text-2xl font-bold text-green-700">
                  {totalPagos}
                  <span className="text-sm font-normal text-gray-400 ml-1">
                    de {socios.length}
                  </span>
                </p>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-5 shadow-[0_4px_12px_rgba(0,0,0,0.08)] flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                <Clock size={22} />
              </div>
              <div>
                <p className="text-gray-500 text-sm">Aguardando pagamento</p>
                <p className="text-2xl font-bold text-amber-600">
                  {totalPendentes}
                </p>
              </div>
            </div>
          </div>

          {/* Filtros */}
          <section className="bg-white rounded-2xl p-4 shadow-[0_4px_12px_rgba(0,0,0,0.08)] mb-6">
            <div className="flex gap-3 flex-wrap items-center">
              <div className="flex items-center gap-2 flex-1 min-w-[180px] bg-gray-100 rounded-xl px-3.5">
                <Search size={15} className="text-gray-400 shrink-0" />
                <input
                  type="text"
                  placeholder="Buscar sócio..."
                  value={busca}
                  onChange={(e) => {
                    setBusca(e.target.value);
                    setPagina(1);
                  }}
                  className="flex-1 py-3 border-none bg-transparent text-sm outline-none"
                />
              </div>
              <div className="flex gap-2 flex-wrap">
                {podeRegistrar && (
                  <button
                    type="button"
                    onClick={() =>
                      setModalAtualizar(
                        tipoExibicao === "Instrutor" ? { instrutorGeral: true } : {},
                      )
                    }
                    className="px-4 py-3 rounded-xl text-sm font-semibold transition-colors cursor-pointer border-none bg-blue-600 text-white hover:bg-blue-700"
                  >
                    {tipoExibicao === "Instrutor" ? "Atualizar Instrutor" : "Atualizar Mensalidade"}
                  </button>
                )}
                {["Todos", "Pago", "Pendente", "Atrasado"].map((label) => (
                  <button
                    key={label}
                    onClick={() => {
                      setFiltroStatus(label);
                      setPagina(1);
                    }}
                    className={`px-4 py-3 rounded-xl text-sm font-semibold transition-colors cursor-pointer border-none ${
                      filtroStatus === label
                        ? "bg-[#1a3560] text-white"
                        : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Grade Planilha */}
          <section className="bg-white rounded-2xl shadow-[0_4px_12px_rgba(0,0,0,0.08)] overflow-hidden">
            <div className="bg-[#eef1f8] px-6 py-4 border-b border-blue-100 flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-3">
                <span className="font-bold text-[#1a3560]">
                  {tipoExibicao} — {anoFoco}
                </span>

                <span className="text-xs font-semibold text-[#1a3560] bg-white px-3 py-1 rounded-full shadow-sm">
                  Mês de foco: {MESES_NOMES[colFocoIdx]}
                </span>
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                {/* Switch Tipo de Exibição */}
                <div className="bg-gray-200 p-1 rounded-2xl flex items-center gap-1 shadow-inner">
                  <button
                    onClick={() => {
                      setTipoExibicao("Mensalidades");
                      setPagina(1);
                    }}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border-none ${
                      tipoExibicao === "Mensalidades"
                        ? "bg-white text-[#1a3560] shadow-sm"
                        : "text-gray-600 hover:text-gray-800"
                    }`}
                  >
                    Mensalidades
                  </button>
                  <button
                    onClick={() => {
                      setTipoExibicao("Instrutor");
                      setPagina(1);
                    }}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border-none ${
                      tipoExibicao === "Instrutor"
                        ? "bg-white text-[#1a3560] shadow-sm"
                        : "text-gray-600 hover:text-gray-800"
                    }`}
                  >
                    Instrutor
                  </button>
                </div>

                {/* Navegação de Ano */}
                <div className="flex items-center gap-1 bg-white rounded-2xl px-3 py-2 shadow-sm">
                  <button
                    onClick={() => setAnoFoco((a) => a - 1)}
                    className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:text-[#1a3560] hover:bg-gray-100 cursor-pointer bg-transparent border-none transition-colors"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span className="text-[#1a3560] font-bold text-sm min-w-[64px] text-center px-1">
                    {anoFoco}
                  </span>
                  <button
                    onClick={() => setAnoFoco((a) => a + 1)}
                    className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:text-[#1a3560] hover:bg-gray-100 cursor-pointer bg-transparent border-none transition-colors"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
                            <span className="text-sm text-gray-400">
                  {filtrados.length}{" "}
                  {filtrados.length === 1 ? "resultado" : "resultados"}
                </span>
              </div>
            </div>

            {filtrados.length === 0 ? (
              <EmptyState
                icon={<Users size={40} />}
                title="Nenhum sócio encontrado"
                description="Tente ajustar os filtros."
              />
            ) : (
              <>
              <Paginacao pagina={paginaAtual} totalPaginas={totalPaginas} onChange={mudarPagina} className="py-3" />
              <div className="overflow-x-auto">
                <table className="border-collapse text-xs whitespace-nowrap w-full">
                  <thead>
                    <tr>
                      <th className="sticky left-0 z-10 bg-white text-left px-4 py-2 border-r border-gray-100 min-w-[200px] text-gray-600">
                        Sócio
                      </th>
                      {MESES_CURTOS.map((nome, i) => (
                        <th
                          key={nome}
                          colSpan={2}
                          className={`text-center px-2 py-2 font-semibold border-l border-gray-100 ${
                            i === colFocoIdx
                              ? "bg-[#2f5fa7] text-white"
                              : "text-gray-500"
                          }`}
                        >
                          {nome}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visiveis.map((l) => (
                      <tr
                        key={l.id}
                        className="border-t border-gray-100 hover:bg-gray-50"
                      >
                        <td className="sticky left-0 z-10 bg-white px-4 py-2 border-r border-gray-100">
                          <div className="flex items-center gap-2">
                          <Link
                            to={`/socios/${l.id}`}
                            className="flex items-center gap-2 group flex-1 min-w-0"
                          >
                            <div className="w-7 h-7 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 font-bold text-[10px] shrink-0 group-hover:bg-[#1a3560] group-hover:text-white transition-colors">
                              {iniciais(l.nome)}
                            </div>
                            <span className="font-semibold truncate group-hover:text-[#1a3560] transition-colors">
                              {l.nome}
                            </span>
                          </Link>
                          {podeRegistrar && tipoExibicao === "Instrutor" && (
                            <button
                              type="button"
                              onClick={() => abrirAtualizarInstrutor(l)}
                              title={`Atualizar valor do instrutor — ${l.nome}`}
                              aria-label={`Atualizar valor do instrutor de ${l.nome}`}
                              className="bg-[#1a3560] text-white w-8 h-8 shrink-0 rounded-xl flex items-center justify-center hover:bg-blue-800 transition-colors cursor-pointer border-none shadow-[0_2px_8px_rgba(23,55,183,0.3)]"
                            >
                              <Plus size={16} />
                            </button>
                          )}
                          </div>
                        </td>
                        {l.colunas.map((c, i) => {
                          const estaDestacado =
                            filtroStatus !== "Todos" &&
                            c.status === filtroStatus;

                          const corTexto = estaDestacado
                            ? c.status === "Pago"
                              ? "text-green-700"
                              : c.status === "Atrasado"
                                ? "text-red-700"
                                : "text-amber-700"
                            : c.status === "Pago"
                              ? "text-green-600"
                              : "text-gray-500";

                          const destaqueFiltro = estaDestacado
                            ? c.status === "Atrasado"
                              ? "bg-red-50"
                              : c.status === "Pago"
                                ? "bg-green-50"
                                : "bg-amber-50"
                            : "";

                          const titulo = c.dependentesIncluidos?.length
                            ? `Instrutor para: ${c.dependentesIncluidos.join(", ")}`
                            : undefined;

                          return (
                            <td
                              key={i}
                              colSpan={2}
                              title={
                                titulo || "Clique para registrar o pagamento"
                              }
                              onClick={() => abrirModal(l, c.mes, c.ano)}
                              className={`
                                text-right px-2 py-2 border-l border-gray-100 cursor-pointer
                                ${destaqueFiltro}
                                ${
                                  i === colFocoIdx && filtroStatus === "Todos"
                                    ? "ring-1 ring-inset ring-blue-200"
                                    : ""
                                }
                                hover:bg-gray-50 transition-colors
                              `}
                            >
                              <div className={`font-semibold ${corTexto}`}>
                                {c.valor || c.existentes?.length
                                  ? `R$ ${c.valor.toLocaleString("pt-BR", {
                                      minimumFractionDigits: 2,
                                    })}`
                                  : "—"}
                              </div>

                              <div className="text-[10px] text-gray-400">
                                {c.data
                                  ? c.data.split("-").reverse().join("/")
                                  : ""}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Paginacao pagina={paginaAtual} totalPaginas={totalPaginas} onChange={mudarPagina} className="py-3" />
              </>
            )}
          </section>
        </div>
      </main>

      {modalAtualizar && (
        <ModalAtualizarMensalidade
          socios={socios}
          mensalidades={mensalidades}
          socioAlvo={modalAtualizar.socio}
          depsAlvo={modalAtualizar.deps}
          instrutorGeral={!!modalAtualizar.instrutorGeral}
          dependentesPorSocio={dependentesPorSocio}
          processando={atualizando}
          onFechar={() => setModalAtualizar(null)}
          onConfirmar={handleAtualizarMensalidades}
        />
      )}

      {modalAlvo && (
        <ModalPagamento
          nomeSocio={modalAlvo.socio.nome}
          socioId={modalAlvo.socio.id}
          dataEntrada={modalAlvo.socio.data_entrada}
          mesPadrao={modalAlvo.mesStr}
          tipoExibicao={modalAlvo.tipoExibicao}
          mensalidades={mensalidades}
          pagamentos={pagamentos}
          dependentesDoSocio={modalAlvo.deps}
          onFechar={() => setModalAlvo(null)}
          onSalvar={handleSalvarPagamento}
        />
      )}
    </Layout>
  );
}