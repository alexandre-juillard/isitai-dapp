import { parseUnits, type Address } from 'viem'
import { useBalance } from 'wagmi'
import { envoyer } from '../blockchain'
import { jetonAbi, jetonCamaradeAbi } from '../contrats.generated'
import { memeAdresse } from '../defis'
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
  const { data: soldeNatif } = useBalance({ address: joueur })

  const robinet = () =>
    action.executer(async (etape) => {
      await envoyer({ address: iai, abi: jetonAbi, functionName: 'robinet' }, etape)
      return '100 IAI reçus ! Revenez dans 24 h pour en reprendre.'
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

  const sansIai = jetons.some((j) => memeAdresse(j.adresse, iai) && j.solde === 0n)

  return (
    <section className="carte" aria-labelledby="titre-jetons">
      <h2 id="titre-jetons">Mes jetons</h2>
      {sansIai && <p>Pour jouer, commencez par récupérer 100 IAI gratuits.</p>}
      <ul className="jetons">
        {jetons.map((j) => (
          <li key={j.adresse}>
            <span className="solde">{afficher(j.solde, j)}</span>
            {!j.autorise && <span className="discret">retiré du jeu</span>}
            {memeAdresse(j.adresse, iai) && (
              <button className={sansIai ? '' : 'secondaire'} onClick={robinet} disabled={action.occupe}>
                Recevoir 100 IAI
              </button>
            )}
            {memeAdresse(j.adresse, camacoin) && (
              <button className="secondaire" onClick={creerCama} disabled={action.occupe}>
                Créer 100 CAMA (démo)
              </button>
            )}
          </li>
        ))}
      </ul>
      {soldeNatif?.value === 0n && (
        <p className="erreur">
          Votre wallet n’a pas d’ETH sur ce réseau. Il en faut un peu pour payer les frais de transaction.
        </p>
      )}
      <MessagesAction action={action} />
    </section>
  )
}
