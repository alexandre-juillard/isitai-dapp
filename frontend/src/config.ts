import { createAppKit } from '@reown/appkit/react'
import { hardhat, sepolia, type AppKitNetwork } from '@reown/appkit/networks'
import { WagmiAdapter } from '@reown/appkit-adapter-wagmi'
import { QueryClient } from '@tanstack/react-query'
import { http } from 'wagmi'

export const projectId = import.meta.env.VITE_REOWN_PROJECT_ID as string | undefined

const networks: [AppKitNetwork, ...AppKitNetwork[]] = import.meta.env.DEV ? [hardhat, sepolia] : [sepolia]
const sepoliaRpc = import.meta.env.VITE_SEPOLIA_RPC_URL as string | undefined

export const wagmiAdapter = new WagmiAdapter({
  projectId: projectId ?? '',
  networks,
  transports: {
    [hardhat.id]: http('http://127.0.0.1:8545'),
    [sepolia.id]: http(sepoliaRpc || undefined), // votre endpoint QuickNode
  },
})

/** Config wagmi, utilisée aussi hors des composants React (actions @wagmi/core). */
export const wagmiConfig = wagmiAdapter.wagmiConfig

export const queryClient = new QueryClient()

if (projectId) {
  createAppKit({
    adapters: [wagmiAdapter],
    networks,
    projectId,
    metadata: {
      name: 'IsitAI',
      description: 'IA ou pas IA ? Misez sur votre intuition.',
      url: window.location.origin,
      icons: [`${window.location.origin}/favicon.svg`],
    },
    features: { analytics: false, email: false, socials: false },
  })
}

const passerelle = (import.meta.env.VITE_IPFS_GATEWAY as string | undefined) || 'https://ipfs.io/ipfs/'

/** URL d'affichage d'une image : IPFS, ou disque du serveur en développement ("local-…"). */
export const urlImage = (cid: string) => (cid.startsWith('local-') ? `/api/images/${cid}` : `${passerelle}${cid}`)
