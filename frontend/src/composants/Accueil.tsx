import { useAppKit } from '@reown/appkit/react'

/** Les règles du jeu en trois étapes : sur l'accueil, puis derrière « Comment jouer ? ». */
export function Regles() {
  return (
    <ol className="regles">
      <li>
        <strong>Observez l’image</strong>
        <span>Photo réelle, dessin humain ou image générée par une IA ?</span>
      </li>
      <li>
        <strong>Misez sur votre réponse</strong>
        <span>Les jetons du jeu sont gratuits et n’ont aucune valeur marchande.</span>
      </li>
      <li>
        <strong>Récupérez vos gains</strong>
        <span>À la révélation, les gagnants reprennent leur mise et se partagent celles des perdants.</span>
      </li>
    </ol>
  )
}

export function Accueil() {
  const { open } = useAppKit()
  return (
    <section className="accueil">
      <h2>Saurez-vous reconnaître une image générée par une IA ?</h2>
      <p>Des joueurs publient des images. À vous de deviner qui les a faites.</p>
      <button className="grand" onClick={() => open()}>
        Connecter mon wallet
      </button>
      <p className="discret">Il vous faut un wallet comme MetaMask. La connexion ne coûte rien.</p>
      <Regles />
    </section>
  )
}
