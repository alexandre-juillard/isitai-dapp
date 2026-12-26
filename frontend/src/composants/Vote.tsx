import { useState, type FormEvent } from 'react'
import { formatUnits, parseUnits } from 'viem'
import { HUMAIN, IA } from '../blockchain'
import { gainEstime, NOM_REPONSE, type Defi } from '../defis'
import { afficher, type Jeton } from '../useJetons'

/** Lit une saisie de montant ; undefined si elle n'est pas un nombre valide pour ce jeton. */
function lireMontant(texte: string, decimales: number) {
  if (!/^\d+([.,]\d*)?$/.test(texte.trim())) return undefined
  return parseUnits(texte.trim().replace(',', '.'), decimales)
}

/** Choisir sa réponse, régler sa mise, puis confirmer : rien n'est envoyé avant le dernier bouton. */
export function Vote({
  id,
  defi,
  jeton,
  occupe,
  voter,
}: {
  id: bigint
  defi: Defi
  jeton: Jeton
  occupe: boolean
  voter: (choix: number, montant: bigint) => void
}) {
  const [choix, setChoix] = useState(0)
  const [saisie, setSaisie] = useState(() => formatUnits(jeton.miseMin, jeton.decimales))

  const plafond = jeton.solde < jeton.miseMax ? jeton.solde : jeton.miseMax
  const montant = lireMontant(saisie, jeton.decimales)

  let probleme = ''
  if (jeton.solde < jeton.miseMin) {
    probleme = `Il vous faut au moins ${afficher(jeton.miseMin, jeton)} pour voter. Votre solde : ${afficher(jeton.solde, jeton)}.`
  } else if (montant === undefined) {
    probleme = 'Indiquez un montant, par exemple 5.'
  } else if (montant < jeton.miseMin || montant > jeton.miseMax) {
    probleme = `La mise va de ${afficher(jeton.miseMin, jeton)} à ${afficher(jeton.miseMax, jeton)}.`
  } else if (montant > jeton.solde) {
    probleme = `Votre solde est de ${afficher(jeton.solde, jeton)}.`
  }

  function valider(e: FormEvent) {
    e.preventDefault()
    if (choix && montant !== undefined && !probleme) voter(choix, montant)
  }

  return (
    <form className="vote" onSubmit={valider}>
      <div className="reponses" role="group" aria-label="Votre réponse">
        {[IA, HUMAIN].map((c) => (
          <button
            key={c}
            type="button"
            className={`reponse ${c === IA ? 'ia' : 'humain'}`}
            aria-pressed={choix === c}
            onClick={() => setChoix(c)}
            disabled={occupe}
          >
            {NOM_REPONSE[c]}
          </button>
        ))}
      </div>

      {choix !== 0 && (
        <>
          <label htmlFor={`mise-${id}`}>Votre mise en {jeton.symbole}</label>
          <div className="mise">
            <input
              id={`mise-${id}`}
              inputMode="decimal"
              autoComplete="off"
              value={saisie}
              onChange={(e) => setSaisie(e.target.value)}
              disabled={occupe}
              aria-describedby={`aide-${id}`}
            />
            <button
              type="button"
              className="secondaire"
              onClick={() => setSaisie(formatUnits(jeton.miseMin, jeton.decimales))}
              disabled={occupe}
            >
              Min
            </button>
            <button
              type="button"
              className="secondaire"
              onClick={() => setSaisie(formatUnits(plafond, jeton.decimales))}
              disabled={occupe || plafond < jeton.miseMin}
            >
              Max
            </button>
          </div>
          <p id={`aide-${id}`} className={probleme ? 'erreur' : 'discret'}>
            {probleme ||
              `Si vous avez raison : environ ${afficher(gainEstime(defi, choix, montant!), jeton)}, selon les votes à venir.`}
          </p>
          <button type="submit" className="large" disabled={occupe || !!probleme}>
            {probleme ? 'Miser' : `Miser ${afficher(montant!, jeton)} sur ${NOM_REPONSE[choix]}`}
          </button>
        </>
      )}
    </form>
  )
}
