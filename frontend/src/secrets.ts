// La réponse d'un défi et son "sel" ne doivent JAMAIS aller sur la blockchain avant la révélation.
// On les garde dans le navigateur de l'auteur (localStorage). Si ce stockage est effacé,
// l'auteur ne pourra plus révéler : d'où le bouton d'export.

export type Secret = { reponse: number; sel: `0x${string}` }

const CLE = 'isitai-secrets'

function tous(): Record<string, Secret> {
  try {
    return JSON.parse(localStorage.getItem(CLE) ?? '{}')
  } catch {
    return {}
  }
}

const cleDefi = (chainId: number, imageCid: string) => `${chainId}:${imageCid}`

export function enregistrerSecret(chainId: number, imageCid: string, secret: Secret) {
  localStorage.setItem(CLE, JSON.stringify({ ...tous(), [cleDefi(chainId, imageCid)]: secret }))
}

export const lireSecret = (chainId: number, imageCid: string): Secret | undefined =>
  tous()[cleDefi(chainId, imageCid)]

/** Télécharge tous les secrets dans un fichier JSON (sauvegarde). */
export function exporterSecrets() {
  const lien = document.createElement('a')
  lien.href = URL.createObjectURL(new Blob([JSON.stringify(tous(), null, 2)], { type: 'application/json' }))
  lien.download = 'isitai-secrets.json'
  lien.click()
}
