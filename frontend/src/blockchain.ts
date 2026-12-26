// Fonctions utilitaires pour parler aux contrats en dehors des hooks React
// (pratique pour enchaîner plusieurs transactions : approve PUIS voter, etc.).
import { getConnection, getPublicClient, readContract, waitForTransactionReceipt, writeContract } from '@wagmi/core'
import {
  BaseError,
  ContractFunctionRevertedError,
  encodeAbiParameters,
  keccak256,
  toHex,
  UserRejectedRequestError,
  type Abi,
  type Address,
  type Hash,
} from 'viem'
import { wagmiConfig } from './config'
import { jetonAbi } from './contrats.generated'

export const IA = 1
export const HUMAIN = 2
export const ETAT = { Ouvert: 0, Revele: 1, Annule: 2 } as const

/** Attend qu'une transaction soit incluse dans un bloc, et vérifie qu'elle a réussi. */
export async function attendre(hash: Hash) {
  const recu = await waitForTransactionReceipt(wagmiConfig, { hash })
  if (recu.status !== 'success') throw new Error('La transaction a échoué.')
  return recu
}

type Appel = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[]; value?: bigint }

/**
 * Envoie une transaction en 3 temps :
 *  1. SIMULATION : on exécute l'appel "à blanc" sur le nœud. S'il échoue, on obtient
 *     l'erreur exacte du contrat (ex. « VotesFermes ») sans rien dépenser ;
 *  2. ESTIMATION DU GAZ : calculée ici, avec une marge de 20 %, plutôt que laissée au wallet
 *     (qui peut se tromper s'il n'a pas encore vu le dernier bloc, ex. juste après un approve) ;
 *  3. ENVOI : le wallet demande la signature, puis on attend l'inclusion dans un bloc.
 */
export async function envoyer(appel: Appel, etape?: (texte: string) => void) {
  const { address: compte } = getConnection(wagmiConfig)
  const client = getPublicClient(wagmiConfig)
  if (!compte || !client) throw new Error('Wallet non connecté.')

  etape?.('Vérification de la transaction…')
  const { request } = await client.simulateContract({ ...appel, account: compte })
  const gaz = await client.estimateContractGas({ ...appel, account: compte })

  etape?.('Confirmez dans votre wallet…')
  const hash = await writeContract(wagmiConfig, { ...request, gas: (gaz * 12n) / 10n } as Parameters<
    typeof writeContract
  >[1])
  etape?.('Inscription dans un bloc…')
  return attendre(hash)
}

/**
 * ERC-20 : un contrat ne peut prélever vos jetons que si vous l'y avez AUTORISÉ.
 * On vérifie l'autorisation actuelle (allowance) et on la demande seulement si elle est insuffisante.
 */
export async function autoriserSiBesoin(jeton: Address, proprietaire: Address, contrat: Address, montant: bigint) {
  const deja = await readContract(wagmiConfig, {
    address: jeton,
    abi: jetonAbi,
    functionName: 'allowance',
    args: [proprietaire, contrat],
  })
  if (deja >= montant) return false
  await envoyer({ address: jeton, abi: jetonAbi, functionName: 'approve', args: [contrat, montant] })
  return true
}

/** Empreinte de la réponse cachée : exactement le calcul du contrat. */
export function calculerEmpreinte(reponse: number, sel: `0x${string}`) {
  return keccak256(encodeAbiParameters([{ type: 'uint8' }, { type: 'bytes32' }], [reponse, sel]))
}

/** 32 octets aléatoires : sans eux, on devinerait la réponse en testant IA puis Humain. */
export const nouveauSel = () => toHex(crypto.getRandomValues(new Uint8Array(32)))

// Les erreurs personnalisées du contrat, traduites pour l'utilisateur
const messagesErreurs: Record<string, string> = {
  JetonNonAutorise: "Ce jeton n'est pas accepté par le jeu.",
  JetonNonStandard: 'Ce jeton ne se comporte pas comme un ERC-20 standard.',
  DureeInvalide: 'Durée hors des limites autorisées.',
  CertificatInvalide: 'Certificat de modération invalide.',
  CertificatExpire: 'Certificat de modération expiré : republiez l’image.',
  ImageDejaUtilisee: 'Cette image a déjà été publiée.',
  VotesFermes: 'Les votes sont fermés.',
  VotesEncoreOuverts: 'Les votes sont encore ouverts.',
  RevelationTerminee: 'Le délai de révélation est dépassé.',
  PasAutorise: 'Action non autorisée pour ce compte.',
  AuteurNePeutPasVoter: 'Vous ne pouvez pas voter sur votre propre défi.',
  DejaVote: 'Vous avez déjà voté sur ce défi.',
  MiseHorsLimites: 'Mise hors des limites autorisées.',
  MauvaiseReponse: 'La réponse ne correspond pas à l’empreinte publiée.',
  RienAReclamer: 'Rien à réclamer.',
  ERC20InsufficientBalance: 'Solde de jetons insuffisant.',
  RobinetTropTot: 'Vous avez déjà reçu vos 100 IAI : réessayez 24 h après votre dernier passage.',
}

export function messageErreur(err: unknown): string {
  if (err instanceof BaseError) {
    if (err.walk((e) => e instanceof UserRejectedRequestError)) return 'Transaction refusée dans le wallet.'
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError)
    if (revert instanceof ContractFunctionRevertedError && revert.data?.errorName) {
      return messagesErreurs[revert.data.errorName] ?? `Refusé par le contrat : ${revert.data.errorName}`
    }
    return err.shortMessage
  }
  return err instanceof Error ? err.message : String(err)
}
