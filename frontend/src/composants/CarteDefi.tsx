import { useEffect, useState } from 'react'
import { parseUnits, type Address } from 'viem'
import { useBlock, useReadContracts } from 'wagmi'
import { autoriserSiBesoin, envoyer, ETAT, HUMAIN, IA } from '../blockchain'
import { urlImage } from '../config'
import { isitAiAbi } from '../contrats.generated'
import { lireSecret } from '../secrets'
import { MessagesAction, useAction } from '../useAction'
import { afficher, type Jeton } from '../useJetons'

export type Defi = {
  auteur: Address
  jeton: Address
  imageCid: string
  finVotes: bigint
  finRevelation: bigint
  etat: number
  reponse: number
  caution: bigint
  totalIA: bigint
  totalHumain: bigint
  nbVotes: number
}

/**
 * L'heure de la BLOCKCHAIN en secondes, mise à jour chaque seconde.
 * Le contrat compare les délais à `block.timestamp`, pas à l'horloge de votre ordinateur :
 * on mesure l'écart entre les deux à chaque nouveau bloc, puis on avance localement.
 */
function useMaintenant() {
  const { data: bloc } = useBlock({ watch: true })
  const [ecart, setEcart] = useState(0)
  const [t, setT] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    if (bloc) setEcart(Number(bloc.timestamp) - Math.floor(Date.now() / 1000))
  }, [bloc])
  useEffect(() => {
    const id = setInterval(() => setT(Math.floor(Date.now() / 1000)), 1000)
    return () => clearInterval(id)
  }, [])
  return BigInt(t + Math.max(ecart, 0))
}

function duree(secondes: bigint) {
  const s = Number(secondes)
  const j = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  return j > 0 ? `${j} j ${h} h` : h > 0 ? `${h} h ${m} min` : `${m} min ${s % 60} s`
}

const NOM_REPONSE = { [IA]: '🤖 IA', [HUMAIN]: '🧑 Humain' } as Record<number, string>

export function CarteDefi({
  id,
  defi,
  jeu,
  joueur,
  chainId,
  jeton,
  dureeMax,
  peutModerer,
}: {
  id: bigint
  defi: Defi
  jeu: Address
  joueur: Address
  chainId: number
  jeton?: Jeton
  dureeMax: bigint
  peutModerer: boolean
}) {
  const maintenant = useMaintenant()
  const action = useAction()
  const [mise, setMise] = useState('')

  const lectures = useReadContracts({
    contracts: [
      { address: jeu, abi: isitAiAbi, functionName: 'votes', args: [id, joueur] },
      { address: jeu, abi: isitAiAbi, functionName: 'montantReclamable', args: [id, joueur] },
    ],
  })
  const [choixVote, , miseVote] = (lectures.data?.[0]?.result ?? [0, false, 0n]) as readonly [number, boolean, bigint]
  const reclamable = (lectures.data?.[1]?.result ?? 0n) as bigint

  const estAuteur = defi.auteur.toLowerCase() === joueur.toLowerCase()
  const ouvert = defi.etat === ETAT.Ouvert
  const votesOuverts = ouvert && maintenant < defi.finVotes
  const phaseRevelation = ouvert && maintenant >= defi.finVotes && maintenant <= defi.finRevelation
  const expire = ouvert && maintenant > defi.finRevelation
  const total = defi.totalIA + defi.totalHumain
  const pctIA = total > 0n ? Number((defi.totalIA * 100n) / total) : 50

  // ---------- Actions ----------
  const ecrire = (etape: (t: string) => void, fonction: string, args: readonly unknown[]) =>
    envoyer({ address: jeu, abi: isitAiAbi, functionName: fonction, args }, etape)

  const voter = (choix: number) =>
    action.executer(async (etape) => {
      if (!jeton) return
      const montant = parseUnits(mise || '0', jeton.decimales)
      if (montant < jeton.miseMin || montant > jeton.miseMax) {
        throw new Error(`La mise doit être entre ${afficher(jeton.miseMin, jeton)} et ${afficher(jeton.miseMax, jeton)}.`)
      }
      etape(`Autorisation de prélever ${afficher(montant, jeton)}…`)
      await autoriserSiBesoin(jeton.adresse, joueur, jeu, montant)
      await ecrire(etape, 'voter', [id, choix, montant])
      return 'Vote enregistré !'
    })

  const prolonger = (secondes: bigint) =>
    action.executer(async (etape) => {
      await ecrire(etape, 'prolonger', [id, defi.finVotes + secondes])
      return 'Compte à rebours prolongé.'
    })

  const reveler = () =>
    action.executer(async (etape) => {
      const secret = lireSecret(chainId, defi.imageCid)
      if (!secret) throw new Error('Réponse secrète introuvable dans ce navigateur.')
      await ecrire(etape, 'reveler', [id, secret.reponse, secret.sel])
      return 'Réponse révélée : votre caution vous a été rendue.'
    })

  const reclamer = () =>
    action.executer(async (etape) => {
      await ecrire(etape, 'reclamer', [id])
      return `${afficher(reclamable, jeton)} récupérés !`
    })

  const annuler = () =>
    action.executer(async (etape) => {
      const motif = window.prompt('Motif de l’annulation ?')
      if (!motif) return
      await ecrire(etape, 'annuler', [id, motif])
      return 'Défi annulé, les joueurs peuvent se faire rembourser.'
    })

  const solder = () =>
    action.executer(async (etape) => {
      await ecrire(etape, 'solderDefiExpire', [id])
    })

  // ---------- Affichage ----------
  let badge = ''
  if (defi.etat === ETAT.Annule) badge = '🚫 Annulé'
  else if (defi.etat === ETAT.Revele) badge = `Réponse : ${NOM_REPONSE[defi.reponse]}`
  else if (votesOuverts) badge = `⏱️ ${duree(defi.finVotes - maintenant)}`
  else if (phaseRevelation) badge = `🔒 Révélation sous ${duree(defi.finRevelation - maintenant)}`
  else badge = '⌛ Expiré (jamais révélé)'

  const peutProlonger = estAuteur && votesOuverts
  const maxFin = maintenant + dureeMax

  return (
    <article className={`carte defi ${defi.etat === ETAT.Annule ? 'annule' : ''}`}>
      <header>
        <span className="badge">{badge}</span>
        <span className="discret">
          #{id.toString()} · {estAuteur ? 'votre défi' : `${defi.auteur.slice(0, 6)}…${defi.auteur.slice(-4)}`}
        </span>
      </header>

      {defi.etat !== ETAT.Annule && <img src={urlImage(defi.imageCid)} alt={`Défi ${id}`} loading="lazy" />}

      <div className="jauge" title={`${pctIA} % des mises sur IA`}>
        <div style={{ width: `${pctIA}%` }} />
      </div>
      <p className="repartition">
        <span>🤖 IA : {afficher(defi.totalIA, jeton)}</span>
        <span>{defi.nbVotes} vote(s)</span>
        <span>🧑 Humain : {afficher(defi.totalHumain, jeton)}</span>
      </p>

      {miseVote > 0n && (
        <p className="discret">
          Votre vote : {NOM_REPONSE[choixVote]} pour {afficher(miseVote, jeton)}
        </p>
      )}

      {/* Voter */}
      {votesOuverts && !estAuteur && miseVote === 0n && jeton && (
        <div className="vote">
          <input
            type="number"
            min={0}
            step="any"
            placeholder={`Mise (${afficher(jeton.miseMin, jeton)} – ${afficher(jeton.miseMax, jeton)})`}
            value={mise}
            onChange={(e) => setMise(e.target.value)}
          />
          <button onClick={() => voter(IA)} disabled={action.occupe || !mise}>
            🤖 C’est de l’IA
          </button>
          <button onClick={() => voter(HUMAIN)} disabled={action.occupe || !mise}>
            🧑 C’est humain
          </button>
        </div>
      )}

      <div className="actions">
        {peutProlonger && defi.finVotes + 300n <= maxFin && (
          <button className="secondaire" onClick={() => prolonger(300n)} disabled={action.occupe}>
            ⏩ +5 min
          </button>
        )}
        {peutProlonger && defi.finVotes + 3600n <= maxFin && (
          <button className="secondaire" onClick={() => prolonger(3600n)} disabled={action.occupe}>
            ⏩ +1 h
          </button>
        )}
        {peutProlonger && defi.finVotes + 86400n <= maxFin && (
          <button className="secondaire" onClick={() => prolonger(86400n)} disabled={action.occupe}>
            ⏩ +1 jour
          </button>
        )}
        {estAuteur && phaseRevelation && (
          <button onClick={reveler} disabled={action.occupe}>
            🔓 Révéler la réponse
          </button>
        )}
        {reclamable > 0n && (
          <button onClick={reclamer} disabled={action.occupe}>
            💰 Réclamer {afficher(reclamable, jeton)}
          </button>
        )}
        {expire && defi.nbVotes === 0 && (
          <button className="secondaire" onClick={solder} disabled={action.occupe}>
            Clore ce défi
          </button>
        )}
        {peutModerer && ouvert && (
          <button className="danger" onClick={annuler} disabled={action.occupe}>
            🚩 Annuler (modération)
          </button>
        )}
      </div>
      {estAuteur && phaseRevelation && !lireSecret(chainId, defi.imageCid) && (
        <p className="erreur">Réponse secrète absente de ce navigateur : impossible de révéler ici.</p>
      )}
      <MessagesAction action={action} />
    </article>
  )
}
