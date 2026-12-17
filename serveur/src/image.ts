import sharp from "sharp";

/**
 * Nettoie l'image avant toute publication :
 *  - ré-encode en WebP : supprime TOUTES les métadonnées (EXIF, XMP, C2PA…), qui pourraient
 *    révéler l'outil utilisé (« Créé avec Midjourney ») et donc la réponse du défi ;
 *  - applique l'orientation EXIF puis redimensionne (côté max 1536 px) ;
 *  - rejette au passage tout fichier qui n'est pas une vraie image.
 */
export async function nettoyerImage(entree: Buffer): Promise<Buffer> {
  return sharp(entree, { limitInputPixels: 50_000_000 })
    .rotate()
    .resize({ width: 1536, height: 1536, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 85 })
    .toBuffer();
}
