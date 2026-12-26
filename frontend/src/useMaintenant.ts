import { useEffect, useState } from 'react'
import { useBlock } from 'wagmi'

/**
 * L'heure de la BLOCKCHAIN en secondes, mise à jour chaque seconde.
 * Le contrat compare les délais à `block.timestamp`, pas à l'horloge de votre ordinateur :
 * on mesure l'écart entre les deux à chaque nouveau bloc, puis on avance localement.
 */
export function useMaintenant() {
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
