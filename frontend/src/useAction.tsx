import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { messageErreur } from './blockchain'

/**
 * Gère une action en plusieurs étapes (ex. : autoriser le jeton, puis voter).
 * `etape(texte)` met à jour le message affiché ; à la fin, toutes les lectures
 * de la blockchain sont rafraîchies.
 */
export function useAction() {
  const queryClient = useQueryClient()
  const [etat, setEtat] = useState<string | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [succes, setSucces] = useState<string | null>(null)

  async function executer(action: (etape: (texte: string) => void) => Promise<string | void>) {
    setErreur(null)
    setSucces(null)
    try {
      const message = await action(setEtat)
      if (message) setSucces(message)
    } catch (err) {
      setErreur(messageErreur(err))
    } finally {
      setEtat(null)
      queryClient.invalidateQueries()
    }
  }

  return { executer, etat, erreur, succes, occupe: etat !== null }
}

export function MessagesAction({ action }: { action: ReturnType<typeof useAction> }) {
  if (action.etat) return <p className="etat">⏳ {action.etat}</p>
  if (action.erreur) return <p className="erreur">{action.erreur}</p>
  if (action.succes) return <p className="succes">{action.succes}</p>
  return null
}
