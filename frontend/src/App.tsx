import { AppKitButton } from '@reown/appkit/react'
import { useQueryClient } from '@tanstack/react-query'
import type { Address } from 'viem'
import { useConnection, useReadContracts, useSwitchChain, useWatchContractEvent } from 'wagmi'
import { CarteDefi, type Defi } from './composants/CarteDefi'
import { MesJetons } from './composants/MesJetons'
import { Publication } from './composants/Publication'
import { projectId } from './config'
import { deploiements, isitAiAbi } from './contrats.generated'
import { useJetons } from './useJetons'
import './App.css'

const TAILLE_PAGE = 24n

export default function App() {
  return (
    <main>
      <header className="entete">
        <div>
          <h1>IsitAI</h1>
          <p className="discret">IA ou pas IA ? Misez sur votre intuition.</p>
        </div>
        {projectId && <AppKitButton />}
      </header>
      {projectId ? (
        <Contenu />
      ) : (
        <p className="carte erreur">
          Il manque <code>VITE_REOWN_PROJECT_ID</code> : copiez <code>.env.example</code> en <code>.env.local</code>,
          remplissez-le, puis relancez <code>npm run dev</code>.
        </p>
      )}
    </main>
  )
}

function Contenu() {
  const { address, chainId, isConnected } = useConnection()
  const { mutate: changerReseau, chains } = useSwitchChain()

  if (!isConnected || !address) return <p className="carte">Connectez votre wallet pour jouer.</p>

  const deploiement = chainId ? deploiements[chainId] : undefined
  if (!deploiement) {
    return (
      <div className="carte">
        <p>IsitAI n’est pas déployé sur ce réseau.</p>
        {chains
          .filter((c) => deploiements[c.id])
          .map((c) => (
            <button key={c.id} onClick={() => changerReseau({ chainId: c.id })}>
              Passer sur {c.name}
            </button>
          ))}
      </div>
    )
  }
  return <Jeu chainId={chainId!} joueur={address} {...deploiement} />
}

function Jeu({
  chainId,
  joueur,
  jeu,
  iai,
  camacoin,
}: {
  chainId: number
  joueur: Address
  jeu: Address
  iai: Address
  camacoin?: Address
}) {
  const queryClient = useQueryClient()
  const { jetons } = useJetons(jeu, joueur)

  const lectures = useReadContracts({
    contracts: [
      { address: jeu, abi: isitAiAbi, functionName: 'nombreDefis' },
      { address: jeu, abi: isitAiAbi, functionName: 'lireDefisRecents', args: [0n, TAILLE_PAGE] },
      { address: jeu, abi: isitAiAbi, functionName: 'owner' },
      { address: jeu, abi: isitAiAbi, functionName: 'estModerateur', args: [joueur] },
      { address: jeu, abi: isitAiAbi, functionName: 'dureeMax' },
    ],
  })
  const [nombre, page, proprietaire, moderateur, dureeMax] = lectures.data?.map((r) => r.result) ?? []
  const nb = (nombre as bigint | undefined) ?? 0n
  const defis = (page as readonly Defi[] | undefined) ?? []
  const peutModerer =
    moderateur === true || (proprietaire as string | undefined)?.toLowerCase() === joueur.toLowerCase()

  // Rafraîchir l'écran dès que quelqu'un agit sur le contrat (événements)
  useWatchContractEvent({ address: jeu, abi: isitAiAbi, onLogs: () => queryClient.invalidateQueries() })

  return (
    <>
      <MesJetons jetons={jetons} iai={iai} camacoin={camacoin} joueur={joueur} />
      <Publication jeu={jeu} joueur={joueur} chainId={chainId} jetons={jetons} />
      <h2>
        {nb.toString()} défi{nb > 1n ? 's' : ''}
        {peutModerer && <span className="badge modo">modérateur</span>}
      </h2>
      {lectures.isLoading && <p>Chargement…</p>}
      <div className="grille">
        {defis.map((defi, i) => {
          const id = nb - 1n - BigInt(i)
          return (
            <CarteDefi
              key={`${id}-${defi.imageCid}`}
              id={id}
              defi={defi}
              jeu={jeu}
              joueur={joueur}
              chainId={chainId}
              jeton={jetons.find((j) => j.adresse.toLowerCase() === defi.jeton.toLowerCase())}
              dureeMax={(dureeMax as bigint | undefined) ?? 0n}
              peutModerer={peutModerer}
            />
          )
        })}
      </div>
    </>
  )
}
