import { useState } from 'react'
import { Upload } from 'lucide-react'
import { useToast } from '../contexts/ToastContext'
import { lerImagemRedimensionada } from '../utils/imagemHelper'
import { iniciais } from '../utils/formattingUtils'

export default function ModalFotoSocio({ nome, fotoAtual, salvando, aviso = '', onCancelar, onSalvar }) {
  const toast = useToast()
  const [novaFoto, setNovaFoto] = useState('')

  async function handleArquivo(e) {
    const arquivo = e.target.files?.[0]
    if (!arquivo) return
    try {
      setNovaFoto(await lerImagemRedimensionada(arquivo))
    } catch (err) {
      toast.error(err.message)
    }
  }

  const preview = novaFoto || fotoAtual

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-foto-socio"
        className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6"
      >
        <h2 id="titulo-foto-socio" className="text-[#1a3560] text-xl font-bold mb-1">
          Alterar foto
        </h2>
        <p className="text-sm text-gray-500 mb-5 truncate">{nome}</p>

        {aviso && (
          <div className="mb-5 px-4 py-3 rounded-xl bg-blue-50 border border-blue-200 text-sm text-blue-800">
            {aviso}
          </div>
        )}

        <div className="flex flex-col items-center gap-4 mb-6">
          <div className="w-[140px] h-[140px] rounded-full overflow-hidden bg-[#1a3560] flex items-center justify-center text-white text-4xl font-bold">
            {preview
              ? <img src={preview} alt={`Foto de ${nome}`} className="w-full h-full object-cover" />
              : iniciais(nome)}
          </div>

          <label className="flex items-center gap-2 bg-blue-50 text-blue-700 border border-dashed border-blue-300 px-4 py-3 rounded-xl text-sm font-semibold cursor-pointer hover:bg-blue-100 transition-colors">
            <Upload size={18} />
            {novaFoto ? 'Escolher outra imagem' : 'Escolher imagem'}
            <input
              type="file"
              accept="image/*"
              onChange={handleArquivo}
              disabled={salvando}
              className="hidden"
            />
          </label>
        </div>

        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancelar}
            disabled={salvando}
            className="px-5 py-3 rounded-xl font-bold text-sm bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onSalvar(novaFoto)}
            disabled={salvando || !novaFoto}
            className="px-5 py-3 rounded-xl font-bold text-sm bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {salvando ? 'Salvando...' : aviso ? 'Salvar e gerar cartão' : 'Salvar foto'}
          </button>
        </div>
      </div>
    </div>
  )
}
