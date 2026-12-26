import { useState } from 'react'
import { exporterSecrets, importerSecrets } from '../secrets'

/** Exporter / restaurer les réponses secrètes, sans lesquelles l'auteur ne peut pas révéler. */
export function Sauvegarde() {
  const [message, setMessage] = useState<{ texte: string; ok: boolean } | null>(null)

  async function importer(fichier?: File) {
    if (!fichier) return
    try {
      const nb = importerSecrets(await fichier.text())
      setMessage({ ok: true, texte: `Sauvegarde restaurée (${nb} réponse${nb > 1 ? 's' : ''}).` })
    } catch {
      setMessage({ ok: false, texte: 'Ce fichier n’est pas une sauvegarde IsitAI (isitai-secrets.json).' })
    }
  }

  return (
    <div className="sauvegarde">
      <button type="button" className="secondaire" onClick={exporterSecrets}>
        Exporter mes réponses
      </button>
      <label className="bouton secondaire">
        Restaurer une sauvegarde
        <input
          type="file"
          accept="application/json,.json"
          className="visuellement-cache"
          onChange={(e) => {
            void importer(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </label>
      {message && (
        <p className={message.ok ? 'succes' : 'erreur'} role="status">
          {message.texte}
        </p>
      )}
    </div>
  )
}
