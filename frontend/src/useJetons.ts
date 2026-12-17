import { formatUnits, type Address } from 'viem'
import { useReadContract, useReadContracts } from 'wagmi'
import { isitAiAbi, jetonAbi } from './contrats.generated'

export type Jeton = {
  adresse: Address
  symbole: string
  decimales: number
  autorise: boolean
  miseMin: bigint
  miseMax: bigint
  caution: bigint
  solde: bigint
}

/** Les jetons acceptés par le jeu, avec leurs réglages et le solde du joueur. */
export function useJetons(jeu: Address, joueur: Address) {
  const liste = useReadContract({ address: jeu, abi: isitAiAbi, functionName: 'jetons' })
  const adresses = liste.data ?? []

  // 4 lectures par jeton, regroupées en un seul appel "multicall"
  const details = useReadContracts({
    contracts: adresses.flatMap((adresse) => [
      { address: adresse, abi: jetonAbi, functionName: 'symbol' } as const,
      { address: adresse, abi: jetonAbi, functionName: 'decimals' } as const,
      { address: adresse, abi: jetonAbi, functionName: 'balanceOf', args: [joueur] } as const,
      { address: jeu, abi: isitAiAbi, functionName: 'configJetons', args: [adresse] } as const,
    ]),
  })

  const jetons: Jeton[] = []
  if (details.data) {
    adresses.forEach((adresse, i) => {
      const [symbole, decimales, solde, config] = details.data.slice(i * 4, i * 4 + 4).map((r) => r.result)
      if (config === undefined) return
      const [autorise, miseMin, miseMax, caution] = config as readonly [boolean, bigint, bigint, bigint]
      jetons.push({
        adresse,
        symbole: (symbole as string) ?? '?',
        decimales: Number(decimales ?? 18),
        solde: (solde as bigint) ?? 0n,
        autorise,
        miseMin,
        miseMax,
        caution,
      })
    })
  }
  return { jetons, chargement: liste.isLoading || details.isLoading }
}

/** Affiche un montant de jetons lisiblement : 12.5 IAI */
export const afficher = (montant: bigint, jeton?: Jeton) =>
  jeton ? `${Number(formatUnits(montant, jeton.decimales)).toLocaleString('fr-FR')} ${jeton.symbole}` : '…'
