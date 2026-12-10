export default function ModalExcluirSocio({ nomeSocio, totalDependentes = 0, processando, onCancelar, onConfirmar }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-exclusao-socio"
        className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6"
      >
        <h2 id="titulo-exclusao-socio" className="text-red-700 text-xl font-bold mb-3">
          Excluir sócio
        </h2>

        <p className="text-sm text-gray-700 mb-4">
          Deseja realmente excluir <strong>{nomeSocio}</strong>? Esta ação é{' '}
          <strong>definitiva e não pode ser desfeita</strong>.
        </p>

        <div className="mb-4 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          <p className="font-bold mb-1">⚠ A exclusão é total. Serão apagados:</p>
          <ul className="list-disc ml-5">
            <li>o cadastro do sócio;</li>
            <li>
              {totalDependentes > 0
                ? `os ${totalDependentes} dependente(s) vinculado(s);`
                : 'os dependentes vinculados, se houver;'}
            </li>
            <li>todas as mensalidades e o histórico de pagamentos;</li>
            <li>o cartão tradicionalista.</li>
          </ul>
          <p className="mt-2">
            Se a intenção for apenas encerrar a sociedade, use <strong>Desligar</strong>, que
            mantém o histórico.
          </p>
        </div>

        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancelar}
            disabled={processando}
            className="bg-white border border-slate-300 text-gray-700 px-5 py-2.5 rounded-xl font-bold text-sm hover:bg-gray-50 transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirmar}
            disabled={processando}
            className="bg-red-600 text-white px-5 py-2.5 rounded-xl font-bold text-sm hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-50"
          >
            {processando ? 'Excluindo...' : 'Excluir definitivamente'}
          </button>
        </div>
      </div>
    </div>
  )
}
