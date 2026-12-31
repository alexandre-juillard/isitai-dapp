import { useRef, useState } from 'react'
import type { Address } from 'viem'
import { autoriserSiBesoin, envoyer, ETAT, IA } from '../blockchain'
import { urlImage } from '../config'
import { isitAiAbi } from '../contrats.generated'
import { compteARebours, memeAdresse, NOM_REPONSE, peutVoter, phaseDefi, type LigneDefi, type Phase } from '../defis'
import { lireSecret } from '../secrets'
import { MessagesAction, useAction } from '../useAction'
import { afficher, type Jeton } from '../useJetons'
import { Sauvegarde } from './Sauvegarde'
import { Vote } from './Vote'

const PROLONGATIONS = [
  { texte: '+5 min', secondes: 300n },
  { texte: '+1 h', secondes: 3600n },
  { texte: '+1 jour', secondes: 86400n },
]

export function CarteDefi({
  ligne,
  jeu,
  joueur,
  chainId,
  jeton,
  dureeMax,
  peutModerer,
  maintenant,
}: {
  ligne: LigneDefi
  jeu: Address
  joueur: Address
  chainId: number
  jeton?: Jeton
  dureeMax: bigint
  peutModerer: boolean
  maintenant: bigint
}) {
  const { id, defi, participation } = ligne
  const action = useAction()
  const zoom = useRef<HTMLDialogElement>(null)
  const [imageCassee, setImageCassee] = useState(false)
  const [motif, setMotif] = useState('')

  const phase = phaseDefi(defi, maintenant)
  const estAuteur = memeAdresse(defi.auteur, joueur)
  const total = defi.totalIA + defi.totalHumain
  const pctIA = total > 0n ? Number((defi.totalIA * 100n) / total) : 0
  const secret = estAuteur ? lireSecret(chainId, defi.imageCid) : undefined

  // ---------- Actions ----------
  const ecrire = (etape: (t: string) => void, fonction: string, args: readonly unknown[]) =>
    envoyer({ address: jeu, abi: isitAiAbi, functionName: fonction, args }, etape)

  const voter = (choix: number, montant: bigint) =>
    action.executer(async (etape) => {
      if (!jeton) return
      etape(`Autorisez le jeu à prélever ${afficher(montant, jeton)} dans votre wallet…`)
      await autoriserSiBesoin(jeton.adresse, joueur, jeu, montant)
      await ecrire(etape, 'voter', [id, choix, montant])
      return 'Vote enregistré ! Revenez à la fin du compte à rebours pour connaître la réponse.'
    })

  const prolonger = (secondes: bigint) =>
    action.executer(async (etape) => {
      await ecrire(etape, 'prolonger', [id, defi.finVotes + secondes])
      return 'Compte à rebours prolongé.'
    })

  const reveler = () =>
    action.executer(async (etape) => {
      if (!secret) throw new Error('Réponse secrète introuvable dans ce navigateur.')
      await ecrire(etape, 'reveler', [id, secret.reponse, secret.sel])
      return 'Réponse révélée : votre caution vous a été rendue.'
    })

  const reclamer = () =>
    action.executer(async (etape) => {
      await ecrire(etape, 'reclamer', [id])
      return `${afficher(participation.reclamable, jeton)} récupérés !`
    })

  const annuler = () =>
    action.executer(async (etape) => {
      await ecrire(etape, 'annuler', [id, motif.trim()])
      return 'Défi annulé, les joueurs peuvent se faire rembourser.'
    })

  const solder = () =>
    action.executer(async (etape) => {
      await ecrire(etape, 'solderDefiExpire', [id])
      return 'Défi clos.'
    })

  // ---------- Affichage ----------
  const badges: Record<Phase, string> = {
    votes: `Fin des votes dans ${compteARebours(defi.finVotes - maintenant)}`,
    revelation: `Révélation sous ${compteARebours(defi.finRevelation - maintenant)}`,
    expire: 'Jamais révélé',
    revele: `Réponse : ${NOM_REPONSE[defi.reponse]}`,
    annule: 'Annulé',
  }

  const prolongations =
    estAuteur && phase === 'votes'
      ? PROLONGATIONS.filter((p) => defi.finVotes + p.secondes <= maintenant + dureeMax)
      : []

  return (
    <article className={`carte defi ${phase}`} aria-label={`Défi n° ${id}`}>
      <header>
        <span className={`badge ${phase}`}>{badges[phase]}</span>
        <span className="discret" title={defi.auteur}>
          n° {id.toString()} · {estAuteur ? 'votre défi' : `${defi.auteur.slice(0, 6)}…${defi.auteur.slice(-4)}`}
        </span>
      </header>

      {phase !== 'annule' &&
        (imageCassee ? (
          <div className="image-absente">
            <p>L’image ne s’est pas chargée.</p>
            <button className="secondaire" onClick={() => setImageCassee(false)}>
              Réessayer
            </button>
          </div>
        ) : (
          <>
            <button
              className="image"
              onClick={() => zoom.current?.showModal()}
              aria-label={`Agrandir l’image du défi n° ${id}`}
            >
              <img src={urlImage(defi.imageCid)} alt="" loading="lazy" onError={() => setImageCassee(true)} />
              <span aria-hidden="true">Agrandir</span>
            </button>
            {/* Un clic n'importe où (ou Échap) referme l'image */}
            <dialog ref={zoom} className="zoom" onClick={() => zoom.current?.close()}>
              <img src={urlImage(defi.imageCid)} alt={`Image du défi n° ${id}, en entier`} loading="lazy" />
              <button className="secondaire">Fermer</button>
            </dialog>
          </>
        ))}

      {total > 0n ? (
        <>
          <div className="jauge" aria-hidden="true">
            <div style={{ width: `${pctIA}%` }} />
          </div>
          <p className="repartition">
            <span>
              🤖 IA {pctIA} %<br />
              {afficher(defi.totalIA, jeton)}
            </span>
            <span>
              {defi.nbVotes} vote{defi.nbVotes > 1 ? 's' : ''}
            </span>
            <span>
              🧑 Humain {100 - pctIA} %<br />
              {afficher(defi.totalHumain, jeton)}
            </span>
          </p>
        </>
      ) : (
        <p className="discret">
          {phase === 'votes' && !estAuteur ? 'Aucun vote : soyez le premier à miser.' : 'Aucun vote.'}
        </p>
      )}

      <Bilan ligne={ligne} phase={phase} jeton={jeton} />

      {peutVoter(ligne, joueur, maintenant) && jeton && (
        <Vote id={id} defi={defi} jeton={jeton} occupe={action.occupe} voter={voter} />
      )}

      {participation.reclamable > 0n && (
        <button className="large" onClick={reclamer} disabled={action.occupe}>
          Récupérer {afficher(participation.reclamable, jeton)}
        </button>
      )}

      {estAuteur && phase === 'votes' && (
        <p className="discret">
          Revenez à la fin des votes pour révéler la réponse et reprendre votre caution de{' '}
          {afficher(defi.caution, jeton)}.
        </p>
      )}
      {estAuteur && phase === 'revelation' && secret && (
        <>
          <p>
            Révélez la réponse avant la fin du délai, sinon vous perdez votre caution de {afficher(defi.caution, jeton)}
            .
          </p>
          <button className="large" onClick={reveler} disabled={action.occupe}>
            Révéler la réponse
          </button>
        </>
      )}
      {estAuteur && phase === 'revelation' && !secret && (
        <>
          <p className="erreur">
            La réponse secrète n’est pas dans ce navigateur. Restaurez votre sauvegarde ou utilisez le navigateur qui a
            servi à publier.
          </p>
          <Sauvegarde />
        </>
      )}
      {phase === 'expire' && defi.nbVotes === 0 && (
        <button className="secondaire" onClick={solder} disabled={action.occupe}>
          Clore ce défi
        </button>
      )}

      {prolongations.length > 0 && (
        <details>
          <summary>Prolonger les votes</summary>
          <div className="actions">
            {prolongations.map((p) => (
              <button
                key={p.texte}
                className="secondaire"
                onClick={() => prolonger(p.secondes)}
                disabled={action.occupe}
              >
                {p.texte}
              </button>
            ))}
          </div>
        </details>
      )}
      {peutModerer && defi.etat === ETAT.Ouvert && phase !== 'expire' && (
        <details>
          <summary>Modération</summary>
          <label htmlFor={`motif-${id}`}>Motif de l’annulation (public)</label>
          <input id={`motif-${id}`} value={motif} onChange={(e) => setMotif(e.target.value)} />
          <p className="discret">Les joueurs seront remboursés et l’auteur perdra sa caution. C’est définitif.</p>
          <button className="danger" onClick={annuler} disabled={action.occupe || !motif.trim()}>
            Annuler ce défi
          </button>
        </details>
      )}
      <MessagesAction action={action} />
    </article>
  )
}

/** Ce que le joueur a voté, et ce que ça lui a rapporté. */
function Bilan({ ligne, phase, jeton }: { ligne: LigneDefi; phase: Phase; jeton?: Jeton }) {
  const { defi, participation: p } = ligne
  if (p.mise === 0n) return null

  const totalGagnants = defi.reponse === IA ? defi.totalIA : defi.totalHumain
  let suite = ''
  if (phase === 'annule') suite = 'Défi annulé : votre mise est remboursée.'
  else if (phase === 'expire') suite = 'L’auteur n’a pas révélé : vous reprenez votre mise et une part de sa caution.'
  else if (phase === 'revelation') suite = 'En attente de la révélation par l’auteur.'
  else if (phase === 'revele' && totalGagnants === 0n) suite = 'Personne n’a trouvé : votre mise est remboursée.'
  else if (phase === 'revele') suite = p.choix === defi.reponse ? 'Bien vu, vous avez gagné !' : 'Perdu cette fois.'

  return (
    <p className="bilan">
      Votre vote : <strong>{NOM_REPONSE[p.choix]}</strong> pour {afficher(p.mise, jeton)}
      {suite && <span>{suite}</span>}
      {p.reclame && <span>Montant déjà récupéré.</span>}
    </p>
  )
}
