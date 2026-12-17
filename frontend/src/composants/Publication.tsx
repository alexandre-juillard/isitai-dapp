import { useState, type FormEvent } from 'react'
import type { Address } from 'viem'
import { useReadContracts } from 'wagmi'
import { autoriserSiBesoin, calculerEmpreinte, envoyer, HUMAIN, IA, nouveauSel } from '../blockchain'
import { isitAiAbi } from '../contrats.generated'
import { enregistrerSecret, exporterSecrets } from '../secrets'
import { MessagesAction, useAction } from '../useAction'
import { afficher, type Jeton } from '../useJetons'

const UNITES = { minutes: 60, heures: 3600, jours: 86400 } as const

/** 300 → « 5 min », 7200 → « 2 h », 604800 → « 7 j » */
export function formaterDuree(secondes: bigint | undefined) {
  if (secondes === undefined) return '…'
  const s = Number(secondes)
  if (s % 86400 === 0) return `${s / 86400} j`
  if (s % 3600 === 0) return `${s / 3600} h`
  return `${Math.round((s / 60) * 10) / 10} min`
}

export function Publication({
  jeu,
  joueur,
  chainId,
  jetons,
}: {
  jeu: Address
  joueur: Address
  chainId: number
  jetons: Jeton[]
}) {
  const actifs = jetons.filter((j) => j.autorise)
  const [image, setImage] = useState<File | null>(null)
  const [reponse, setReponse] = useState<number>(0)
  const [adresseJeton, setAdresseJeton] = useState<string>('')
  const action = useAction()

  // Les durées autorisées viennent du contrat (réglées par contracts/.env, voir scripts/appliquer-durees.ts)
  const reglages = useReadContracts({
    contracts: [
      { address: jeu, abi: isitAiAbi, functionName: 'dureeMin' },
      { address: jeu, abi: isitAiAbi, functionName: 'dureeMax' },
      { address: jeu, abi: isitAiAbi, functionName: 'delaiRevelation' },
    ],
  })
  const [dureeMin, dureeMax, delaiRevelation] = (reglages.data ?? []).map((r) => r.result as bigint | undefined)

  // Par défaut, le formulaire propose la durée de vote minimale (5 min si DUREE_VOTE_MINUTES=5)
  const [dureeSaisie, setDuree] = useState<number | null>(null)
  const [unite, setUnite] = useState<keyof typeof UNITES>('minutes')
  const duree = dureeSaisie ?? (dureeMin ? Math.max(1, Math.ceil(Number(dureeMin) / UNITES[unite])) : 5)

  const jeton = actifs.find((j) => j.adresse === adresseJeton) ?? actifs[0]

  async function publier(e: FormEvent) {
    e.preventDefault()
    if (!image || !reponse || !jeton) return

    await action.executer(async (etape) => {
      // 1. Le serveur nettoie l'image, la fait modérer, la publie et signe un certificat
      etape('Modération de l’image…')
      const formulaire = new FormData()
      formulaire.append('image', image)
      formulaire.append('auteur', joueur)
      formulaire.append('chainId', String(chainId))
      const rep = await fetch('/api/moderer', { method: 'POST', body: formulaire })
      const corps = await rep.json().catch(() => ({ erreur: 'Serveur de modération injoignable.' }))
      if (!rep.ok) throw new Error(corps.erreur ?? `Erreur ${rep.status}`)
      const { imageCid, expiration, signature } = corps as {
        imageCid: string
        expiration: string
        signature: `0x${string}`
      }

      // 2. On cache la réponse : seule son empreinte part sur la blockchain
      const sel = nouveauSel()
      enregistrerSecret(chainId, imageCid, { reponse, sel })

      // 3. Autoriser le jeu à prélever la caution, puis publier
      if (jeton.caution > 0n) {
        etape(`Autorisation de prélever la caution (${afficher(jeton.caution, jeton)})…`)
        await autoriserSiBesoin(jeton.adresse, joueur, jeu, jeton.caution)
      }
      await envoyer(
        {
          address: jeu,
          abi: isitAiAbi,
          functionName: 'publier',
          args: [
            jeton.adresse,
            imageCid,
            calculerEmpreinte(reponse, sel),
            BigInt(duree * UNITES[unite]),
            BigInt(expiration),
            signature,
          ],
        },
        etape,
      )
      setImage(null)
      setReponse(0)
      return 'Défi publié ! Votre réponse secrète est gardée dans ce navigateur : pensez à l’exporter.'
    })
  }

  if (actifs.length === 0) return null

  return (
    <form className="carte formulaire" onSubmit={publier}>
      <h2>Publier un défi</h2>

      <label className="fichier">
        📷 {image ? image.name : 'Choisir une image'}
        <input type="file" accept="image/*" onChange={(e) => setImage(e.target.files?.[0] ?? null)} />
      </label>

      <fieldset className="choix">
        <legend>La vraie réponse (cachée jusqu’à la révélation)</legend>
        <label>
          <input type="radio" checked={reponse === IA} onChange={() => setReponse(IA)} /> 🤖 Générée par IA
        </label>
        <label>
          <input type="radio" checked={reponse === HUMAIN} onChange={() => setReponse(HUMAIN)} /> 🧑 Faite par un humain
        </label>
      </fieldset>

      <div className="ligne">
        <label>
          Jeton{' '}
          <select value={jeton?.adresse} onChange={(e) => setAdresseJeton(e.target.value)}>
            {actifs.map((j) => (
              <option key={j.adresse} value={j.adresse}>
                {j.symbole}
              </option>
            ))}
          </select>
        </label>
        <label>
          Votes ouverts pendant{' '}
          <input type="number" min={1} value={duree} onChange={(e) => setDuree(Math.max(1, Number(e.target.value)))} />
          <select value={unite} onChange={(e) => setUnite(e.target.value as keyof typeof UNITES)}>
            {Object.keys(UNITES).map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="discret">
        Votes : de {formaterDuree(dureeMin)} à {formaterDuree(dureeMax)} · puis {formaterDuree(delaiRevelation)} pour
        révéler la réponse
        <br />
        Caution : {afficher(jeton.caution, jeton)} (rendue à la révélation) · mises de {afficher(jeton.miseMin, jeton)} à{' '}
        {afficher(jeton.miseMax, jeton)}
      </p>

      <button type="submit" disabled={!image || !reponse || action.occupe}>
        Publier
      </button>
      <button type="button" className="secondaire" onClick={exporterSecrets}>
        💾 Exporter mes réponses secrètes
      </button>
      <MessagesAction action={action} />
    </form>
  )
}
