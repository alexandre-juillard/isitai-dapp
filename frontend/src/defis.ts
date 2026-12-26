// Tout ce qui se calcule à partir d'un défi, sans React : son type, sa phase, les gains estimés.
import type { Address } from 'viem'
import { ETAT, HUMAIN, IA } from './blockchain'

export type Defi = {
  auteur: Address
  jeton: Address
  imageCid: string
  finVotes: bigint
  finRevelation: bigint
  etat: number
  reponse: number
  commissionBps: number
  bonusAuteurBps: number
  caution: bigint
  totalIA: bigint
  totalHumain: bigint
  nbVotes: number
}

/** Ce que le joueur connecté a fait sur un défi. */
export type Participation = { choix: number; reclame: boolean; mise: bigint; reclamable: bigint }

/** Un défi, son numéro et la participation du joueur connecté. */
export type LigneDefi = { id: bigint; defi: Defi; participation: Participation }

export const NOM_REPONSE = { [IA]: '🤖 IA', [HUMAIN]: '🧑 Humain' } as Record<number, string>

export type Phase = 'votes' | 'revelation' | 'expire' | 'revele' | 'annule'

export function phaseDefi(defi: Defi, maintenant: bigint): Phase {
  if (defi.etat === ETAT.Annule) return 'annule'
  if (defi.etat === ETAT.Revele) return 'revele'
  if (maintenant < defi.finVotes) return 'votes'
  return maintenant <= defi.finRevelation ? 'revelation' : 'expire'
}

export const memeAdresse = (a?: string, b?: string) => !!a && a.toLowerCase() === b?.toLowerCase()

/** Le joueur peut-il encore miser sur ce défi ? */
export const peutVoter = ({ defi, participation }: LigneDefi, joueur: Address, maintenant: bigint) =>
  phaseDefi(defi, maintenant) === 'votes' && !memeAdresse(defi.auteur, joueur) && participation.mise === 0n

/** Le joueur a-t-il quelque chose à faire avant de perdre de l'argent, ou à récupérer ? */
export const attendUneAction = ({ defi, participation }: LigneDefi, joueur: Address, maintenant: bigint) =>
  participation.reclamable > 0n ||
  (memeAdresse(defi.auteur, joueur) && phaseDefi(defi, maintenant) === 'revelation')

/** Montant reçu si `choix` est la bonne réponse et que les mises ne bougent plus (même calcul que le contrat). */
export function gainEstime(defi: Defi, choix: number, mise: bigint) {
  const [memeCamp, enFace] = choix === IA ? [defi.totalIA, defi.totalHumain] : [defi.totalHumain, defi.totalIA]
  const prelevement = (enFace * BigInt(defi.commissionBps + defi.bonusAuteurBps)) / 10_000n
  return mise + ((enFace - prelevement) * mise) / (memeCamp + mise)
}

/** Compte à rebours lisible : « 2 j 4 h », « 1 h 12 min », « 3 min 05 s » */
export function compteARebours(secondes: bigint) {
  const s = Math.max(0, Number(secondes))
  const j = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (j > 0) return `${j} j ${h} h`
  if (h > 0) return `${h} h ${m} min`
  return `${m} min ${String(s % 60).padStart(2, '0')} s`
}
