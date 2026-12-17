import { parseUnits, type Address } from 'viem'
import { envoyer } from '../blockchain'
import { jetonAbi, jetonCamaradeAbi } from '../contrats.generated'
import { MessagesAction, useAction } from '../useAction'
import { afficher, type Jeton } from '../useJetons'

export function MesJetons({
  jetons,
  iai,
  camacoin,
  joueur,
}: {
  jetons: Jeton[]
  iai: Address
  camacoin?: Address
  joueur: Address
}) {
  const action = useAction()

  const robinet = () =>
    action.executer(async (etape) => {
      await envoyer({ address: iai, abi: jetonAbi, functionName: 'robinet' }, etape)
      return '100 IAI reçus !'
    })

  // Démo locale : le faux coin de camarade laisse tout le monde en créer
  const creerCama = () =>
    action.executer(async (etape) => {
      await envoyer(
        { address: camacoin!, abi: jetonCamaradeAbi, functionName: 'creer', args: [joueur, parseUnits('100', 6)] },
        etape,
      )
      return '100 CAMA créés !'
    })

  return (
    <section className="carte">
      <h2>Mes jetons</h2>
      <ul className="jetons">
        {jetons.map((j) => (
          <li key={j.adresse}>
            <strong>{afficher(j.solde, j)}</strong>
            {!j.autorise && <span className="discret"> (retiré du jeu)</span>}
            {j.adresse === iai && (
              <button className="secondaire" onClick={robinet} disabled={action.occupe}>
                🚰 Robinet : +100 IAI
              </button>
            )}
            {j.adresse === camacoin && (
              <button className="secondaire" onClick={creerCama} disabled={action.occupe}>
                🪙 Créer 100 CAMA (démo)
              </button>
            )}
          </li>
        ))}
      </ul>
      <MessagesAction action={action} />
    </section>
  )
}
