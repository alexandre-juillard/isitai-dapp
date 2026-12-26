import { useEffect, useState, type DragEvent, type FormEvent } from 'react'
import type { Address } from 'viem'
import { useReadContracts } from 'wagmi'
import { autoriserSiBesoin, calculerEmpreinte, envoyer, HUMAIN, IA, nouveauSel } from '../blockchain'
import { isitAiAbi } from '../contrats.generated'
import { enregistrerSecret } from '../secrets'
import { MessagesAction, useAction } from '../useAction'
import { afficher, type Jeton } from '../useJetons'
import { Sauvegarde } from './Sauvegarde'

const UNITES = { minutes: 60, heures: 3600, jours: 86400 } as const
const TAILLE_MAX_OCTETS = 8 * 1024 * 1024 // même limite que le serveur de modération

/** 300 → « 5 min », 7200 → « 2 h », 604800 → « 7 j » */
function formaterDuree(secondes: bigint | undefined) {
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
  const [apercu, setApercu] = useState('')
  const [erreurImage, setErreurImage] = useState('')
  const [survol, setSurvol] = useState(false)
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
  const [dureeSaisie, setDuree] = useState<string | null>(null)
  const [unite, setUnite] = useState<keyof typeof UNITES>('minutes')
  const duree = dureeSaisie ?? String(dureeMin ? Math.max(1, Math.ceil(Number(dureeMin) / UNITES[unite])) : 5)
  const secondes = BigInt(Math.round((Number(duree) || 0) * UNITES[unite]))

  const jeton = actifs.find((j) => j.adresse === adresseJeton) ?? actifs[0]

  // Aperçu local de l'image choisie (rien n'est envoyé à ce stade)
  useEffect(() => {
    if (!image) return
    const url = URL.createObjectURL(image)
    setApercu(url)
    return () => URL.revokeObjectURL(url)
  }, [image])

  function choisirImage(fichier?: File) {
    if (!fichier) return
    if (!fichier.type.startsWith('image/')) {
      setErreurImage('Ce fichier n’est pas une image.')
    } else if (fichier.size > TAILLE_MAX_OCTETS) {
      setErreurImage('Cette image dépasse 8 Mo : choisissez-en une plus légère.')
    } else {
      setErreurImage('')
      setImage(fichier)
    }
  }

  function deposer(e: DragEvent) {
    e.preventDefault()
    setSurvol(false)
    if (!action.occupe) choisirImage(e.dataTransfer.files[0])
  }

  if (!jeton) return <p>Aucun jeton n’est accepté par le jeu pour le moment.</p>

  // Ce qui empêche encore de publier, dit clairement sous le bouton
  let manque = ''
  if (!image) manque = 'Choisissez une image pour continuer.'
  else if (!reponse) manque = 'Indiquez la vraie réponse pour continuer.'
  else if (dureeMin === undefined || dureeMax === undefined) manque = 'Chargement des réglages du jeu…'
  else if (secondes < dureeMin || secondes > dureeMax) {
    manque = `La durée des votes va de ${formaterDuree(dureeMin)} à ${formaterDuree(dureeMax)}.`
  } else if (jeton.solde < jeton.caution) {
    manque = `La caution est de ${afficher(jeton.caution, jeton)} et votre solde de ${afficher(jeton.solde, jeton)}.`
  }

  async function publier(e: FormEvent) {
    e.preventDefault()
    if (!image || manque) return

    await action.executer(async (etape) => {
      // 1. Le serveur nettoie l'image, la fait modérer, la publie et signe un certificat
      etape('Vérification de l’image par la modération…')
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
        etape(`Autorisez le jeu à prélever la caution de ${afficher(jeton.caution, jeton)} dans votre wallet…`)
        await autoriserSiBesoin(jeton.adresse, joueur, jeu, jeton.caution)
      }
      await envoyer(
        {
          address: jeu,
          abi: isitAiAbi,
          functionName: 'publier',
          args: [jeton.adresse, imageCid, calculerEmpreinte(reponse, sel), secondes, BigInt(expiration), signature],
        },
        etape,
      )
      setImage(null)
      setReponse(0)
      return 'Défi publié ! Pensez à revenir le révéler, et exportez vos réponses pour ne pas les perdre.'
    })
  }

  return (
    <form className="formulaire" onSubmit={publier}>
      <fieldset disabled={action.occupe}>
        <legend>1. L’image</legend>
        <label
          className={`depot ${survol ? 'survol' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setSurvol(true)
          }}
          onDragLeave={() => setSurvol(false)}
          onDrop={deposer}
        >
          <input
            type="file"
            accept="image/*"
            className="visuellement-cache"
            onChange={(e) => {
              choisirImage(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          {image && apercu ? (
            <>
              <img src={apercu} alt="Aperçu de l’image choisie" />
              <span>{image.name}</span>
              <span className="lien">Changer d’image</span>
            </>
          ) : (
            <>
              <span className="lien">Choisir une image</span>
              <span className="discret">ou la déposer ici, 8 Mo maximum</span>
            </>
          )}
        </label>
        {erreurImage && (
          <p className="erreur" role="alert">
            {erreurImage}
          </p>
        )}
      </fieldset>

      <fieldset disabled={action.occupe}>
        <legend>2. La vraie réponse</legend>
        <p className="discret">Elle reste cachée jusqu’à ce que vous la révéliez.</p>
        <div className="reponses">
          <button type="button" className="reponse ia" aria-pressed={reponse === IA} onClick={() => setReponse(IA)}>
            🤖 Générée par une IA
          </button>
          <button
            type="button"
            className="reponse humain"
            aria-pressed={reponse === HUMAIN}
            onClick={() => setReponse(HUMAIN)}
          >
            🧑 Faite par un humain
          </button>
        </div>
      </fieldset>

      <fieldset disabled={action.occupe}>
        <legend>3. Les réglages</legend>
        <div className="ligne">
          <div>
            <label htmlFor="jeton">Jeton des mises</label>
            <select id="jeton" value={jeton.adresse} onChange={(e) => setAdresseJeton(e.target.value)}>
              {actifs.map((j) => (
                <option key={j.adresse} value={j.adresse}>
                  {j.symbole}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="duree">Durée des votes</label>
            <div className="mise">
              <input id="duree" type="number" min={1} value={duree} onChange={(e) => setDuree(e.target.value)} />
              <select
                aria-label="Unité de la durée"
                value={unite}
                onChange={(e) => setUnite(e.target.value as keyof typeof UNITES)}
              >
                {Object.keys(UNITES).map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
        <ul className="discret conditions">
          <li>Caution de {afficher(jeton.caution, jeton)}, rendue quand vous révélez la réponse.</li>
          <li>
            Après les votes, vous aurez {formaterDuree(delaiRevelation)} pour la révéler. Passé ce délai, la caution est
            perdue.
          </li>
          <li>
            Chaque joueur mise de {afficher(jeton.miseMin, jeton)} à {afficher(jeton.miseMax, jeton)}.
          </li>
        </ul>
      </fieldset>

      <button type="submit" className="large" disabled={!!manque || action.occupe}>
        Publier le défi
      </button>
      {manque && !action.occupe && <p className="discret">{manque}</p>}
      <MessagesAction action={action} />

      <details>
        <summary>Sauvegarder mes réponses secrètes</summary>
        <p className="discret">
          Vos réponses sont gardées uniquement dans ce navigateur. Sans elles, impossible de révéler vos défis.
        </p>
        <Sauvegarde />
      </details>
    </form>
  )
}
