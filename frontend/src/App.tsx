import { AppKitButton } from '@reown/appkit/react'
import { keepPreviousData, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import type { Address } from 'viem'
import { useConnection, useReadContracts, useSwitchChain, useWatchContractEvent } from 'wagmi'
import { Accueil, Regles } from './composants/Accueil'
import { CarteDefi } from './composants/CarteDefi'
import { MesJetons } from './composants/MesJetons'
import { Publication } from './composants/Publication'
import { projectId } from './config'
import { deploiements, isitAiAbi } from './contrats.generated'
import { attendUneAction, memeAdresse, peutVoter, phaseDefi, type Defi, type LigneDefi } from './defis'
import { useJetons } from './useJetons'
import { useMaintenant } from './useMaintenant'
import './App.css'

const TAILLE_PAGE = 24

export default function App() {
  const { isConnected } = useConnection()
  return (
    <>
      <header className="entete">
        <div>
          <h1>IsitAI</h1>
          <p className="discret">IA ou pas IA ? Misez sur votre intuition.</p>
        </div>
        {/* Déconnecté, le bouton de l'accueil suffit */}
        {projectId && isConnected && <AppKitButton />}
      </header>
      <main>
        {projectId ? (
          <Contenu />
        ) : (
          <p className="carte erreur">
            Il manque <code>VITE_REOWN_PROJECT_ID</code> : copiez <code>.env.example</code> en <code>.env.local</code>,
            remplissez-le, puis relancez <code>npm run dev</code>.
          </p>
        )}
      </main>
    </>
  )
}

function Contenu() {
  const { address, chainId, isConnected, status } = useConnection()
  const { mutate: changerReseau, chains, isPending } = useSwitchChain()

  // Au rechargement de la page, évite d'afficher l'accueil pendant que le wallet se reconnecte
  if (status === 'reconnecting' && !address) return <p role="status">Reconnexion à votre wallet…</p>
  if (!isConnected || !address) return <Accueil />

  const deploiement = chainId ? deploiements[chainId] : undefined
  if (!deploiement) {
    const disponibles = chains.filter((c) => deploiements[c.id])
    return (
      <section className="carte">
        <h2>Changez de réseau pour jouer</h2>
        <p>IsitAI n’est pas disponible sur le réseau choisi dans votre wallet.</p>
        {disponibles.length === 0 && <p className="erreur">Le jeu n’est encore déployé sur aucun réseau.</p>}
        {disponibles.map((c) => (
          <button key={c.id} onClick={() => changerReseau({ chainId: c.id })} disabled={isPending}>
            Passer sur {c.name}
          </button>
        ))}
      </section>
    )
  }
  // `key` : changer de compte ou de réseau repart d'un écran neuf
  return <Jeu key={`${chainId}-${address}`} chainId={chainId!} joueur={address} {...deploiement} />
}

type Filtre = 'tous' | 'voter' | 'votes' | 'defis' | 'action'

const ONGLETS: { cle: Filtre; texte: string; vide: string }[] = [
  { cle: 'tous', texte: 'Tous', vide: 'Aucun défi pour le moment. Publiez le premier !' },
  { cle: 'voter', texte: 'À voter', vide: 'Aucun défi ouvert au vote pour vous. Revenez plus tard, ou publiez le vôtre.' },
  { cle: 'votes', texte: 'Mes votes', vide: 'Vous n’avez pas encore voté.' },
  { cle: 'defis', texte: 'Mes défis', vide: 'Vous n’avez pas encore publié de défi.' },
  { cle: 'action', texte: 'À traiter', vide: 'Rien à faire pour le moment.' },
]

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
  const maintenant = useMaintenant()
  const [taille, setTaille] = useState(TAILLE_PAGE)
  const [filtre, setFiltre] = useState<Filtre>('tous')
  const [publicationOuverte, setPublicationOuverte] = useState(false)

  const lectures = useReadContracts({
    contracts: [
      { address: jeu, abi: isitAiAbi, functionName: 'nombreDefis' },
      { address: jeu, abi: isitAiAbi, functionName: 'lireDefisRecents', args: [0n, BigInt(taille)] },
      { address: jeu, abi: isitAiAbi, functionName: 'owner' },
      { address: jeu, abi: isitAiAbi, functionName: 'estModerateur', args: [joueur] },
      { address: jeu, abi: isitAiAbi, functionName: 'dureeMax' },
    ],
    query: { placeholderData: keepPreviousData },
  })
  const [nombre, page, proprietaire, moderateur, dureeMax] = lectures.data?.map((r) => r.result) ?? []
  const nb = (nombre as bigint | undefined) ?? 0n
  const defis = (page as readonly Defi[] | undefined) ?? []
  const peutModerer = moderateur === true || memeAdresse(proprietaire as string | undefined, joueur)
  const enEchec = lectures.isError || lectures.data?.[1]?.status === 'failure'

  // Le vote et les gains du joueur sur chaque défi affiché (2 lectures par défi, regroupées)
  const participations = useReadContracts({
    contracts: defis.flatMap((_, i) => {
      const id = nb - 1n - BigInt(i)
      return [
        { address: jeu, abi: isitAiAbi, functionName: 'votes', args: [id, joueur] } as const,
        { address: jeu, abi: isitAiAbi, functionName: 'montantReclamable', args: [id, joueur] } as const,
      ]
    }),
    // Un nouveau défi décale la liste : on garde l'écran en place pendant la relecture
    query: { placeholderData: keepPreviousData },
  })
  // Sans ces lectures, un défi déjà voté passerait un instant pour « à voter »
  const chargement = lectures.isLoading || participations.isLoading

  const lignes: LigneDefi[] = defis.map((defi, i) => {
    const [choix, reclame, mise] = (participations.data?.[i * 2]?.result ?? [0, false, 0n]) as readonly [
      number,
      boolean,
      bigint,
    ]
    const reclamable = (participations.data?.[i * 2 + 1]?.result ?? 0n) as bigint
    return { id: nb - 1n - BigInt(i), defi, participation: { choix, reclame, mise, reclamable } }
  })

  // Rafraîchir l'écran dès que quelqu'un agit sur le contrat (événements)…
  useWatchContractEvent({ address: jeu, abi: isitAiAbi, onLogs: () => queryClient.invalidateQueries() })
  // … et quand un défi expire : aucun événement n'est émis, mais les joueurs peuvent alors être remboursés
  const nbExpires = defis.filter((d) => phaseDefi(d, maintenant) === 'expire').length
  useEffect(() => {
    if (nbExpires > 0) void queryClient.invalidateQueries()
  }, [nbExpires, queryClient])

  const listes: Record<Filtre, LigneDefi[]> = {
    tous: lignes,
    voter: lignes.filter((l) => peutVoter(l, joueur, maintenant)),
    votes: lignes.filter((l) => l.participation.mise > 0n),
    defis: lignes.filter((l) => memeAdresse(l.defi.auteur, joueur)),
    action: lignes.filter((l) => attendUneAction(l, joueur, maintenant)),
  }
  const visibles = listes[filtre]
  const nbActions = listes.action.length

  return (
    <>
      {nbActions > 0 && filtre !== 'action' && (
        <div className="alerte" role="status">
          <span>
            {nbActions > 1 ? `${nbActions} défis attendent` : 'Un défi attend'} une action de votre part : gains à
            récupérer ou réponse à révéler.
          </span>
          <button onClick={() => setFiltre('action')}>Voir</button>
        </div>
      )}

      <MesJetons jetons={jetons} iai={iai} camacoin={camacoin} joueur={joueur} />

      <details className="carte">
        <summary>Comment jouer ?</summary>
        <Regles />
      </details>

      <div className="titre-defis">
        <h2>
          Défis
          {peutModerer && <span className="badge">modérateur</span>}
        </h2>
        <button
          className={publicationOuverte ? 'secondaire' : ''}
          aria-expanded={publicationOuverte}
          aria-controls="publication"
          onClick={() => setPublicationOuverte(!publicationOuverte)}
        >
          {publicationOuverte ? 'Fermer le formulaire' : 'Publier un défi'}
        </button>
      </div>

      {/* Masqué plutôt que retiré : le fermer ne perd ni la saisie ni une publication en cours */}
      <section id="publication" className="carte" hidden={!publicationOuverte} aria-label="Publier un défi">
        <Publication jeu={jeu} joueur={joueur} chainId={chainId} jetons={jetons} />
      </section>

      <div className="filtres" role="group" aria-label="Filtrer les défis">
        {ONGLETS.map(({ cle, texte }) => (
          <button key={cle} aria-pressed={filtre === cle} onClick={() => setFiltre(cle)}>
            {texte} <span>{cle === 'tous' ? nb.toString() : listes[cle].length}</span>
          </button>
        ))}
      </div>

      {chargement && <p role="status">Chargement des défis…</p>}
      {enEchec && (
        <p className="erreur" role="alert">
          Impossible de lire les défis. Vérifiez votre connexion, puis rechargez la page.
        </p>
      )}
      {!chargement && !enEchec && visibles.length === 0 && (
        <p className="vide">{ONGLETS.find((o) => o.cle === filtre)?.vide}</p>
      )}

      <div className="grille">
        {!chargement &&
          visibles.map((ligne) => (
            <CarteDefi
              key={`${ligne.id}-${ligne.defi.imageCid}`}
              ligne={ligne}
              jeu={jeu}
              joueur={joueur}
              chainId={chainId}
              jeton={jetons.find((j) => memeAdresse(j.adresse, ligne.defi.jeton))}
              dureeMax={(dureeMax as bigint | undefined) ?? 0n}
              peutModerer={peutModerer}
              maintenant={maintenant}
            />
          ))}
      </div>

      {nb > BigInt(defis.length) && defis.length > 0 && (
        <div className="suite">
          <p className="discret">
            {defis.length} défis chargés sur {nb.toString()}. Les filtres portent sur les défis chargés.
          </p>
          <button className="secondaire" onClick={() => setTaille(taille + TAILLE_PAGE)} disabled={lectures.isFetching}>
            Charger plus de défis
          </button>
        </div>
      )}
    </>
  )
}
