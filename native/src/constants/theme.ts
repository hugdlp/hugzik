// Systeme de design hugzik : sombre, pochettes en vedette, une couleur d'accent (orange hugzik).
// Toute couleur / taille de l'app vient d'ici : ne pas ecrire de valeur en dur dans les ecrans.

export const Colors = {
  background: '#0B0B0D',
  /** cartes, lignes pressees */
  surface: '#16161A',
  /** champs, puces, tuiles */
  surfaceHigh: '#232329',
  /** survol / appui sur surfaceHigh */
  surfaceHigher: '#2E2E36',
  border: '#2A2A31',
  text: '#F4F4F6',
  textSecondary: '#A7A7B2',
  textMuted: '#6E6E79',
  accent: '#FF5A36',
  /** accent en fond doux (bandeaux, selection) */
  accentSoft: 'rgba(255, 90, 54, 0.16)',
  onAccent: '#0B0B0D',
  danger: '#FF6B6B',
  /** voile sombre sur les images floutees */
  scrim: 'rgba(11, 11, 13, 0.55)',
} as const;

export const Radius = { xs: 4, sm: 6, md: 10, lg: 16, xl: 24, pill: 999 } as const;

export const Spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** Echelle de texte (fontWeight en chaine pour RN). */
export const Type = {
  display: { fontSize: 34, fontWeight: '900', letterSpacing: -0.8 },
  title: { fontSize: 24, fontWeight: '800', letterSpacing: -0.4 },
  section: { fontSize: 21, fontWeight: '800', letterSpacing: -0.3 },
  headline: { fontSize: 16, fontWeight: '700' },
  body: { fontSize: 15, fontWeight: '500' },
  caption: { fontSize: 13, fontWeight: '500' },
  micro: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
} as const;

/** Hauteurs de la barre du bas (onglets + mini lecteur flottant), hors zone sure. */
export const Chrome = { tabBar: 56, miniPlayer: 64 } as const;

/**
 * Couleurs des tuiles de genres / mixes (fond plein). Choisies pour du texte blanc dessus.
 * `tileColor(cle)` donne toujours la meme couleur pour la meme cle.
 */
export const TilePalette = [
  '#E8115B',
  '#1E3264',
  '#8D67AB',
  '#E1118C',
  '#B49BC8',
  '#509BF5',
  '#27856A',
  '#BA5D07',
  '#477D95',
  '#AF2896',
  '#DC148C',
  '#0D73EC',
  '#8C1932',
  '#148A08',
  '#E91429',
  '#503750',
] as const;

export function tileColor(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return TilePalette[h % TilePalette.length];
}

/**
 * Degrades CSS (RN 0.88, `experimental_backgroundImage`) : pas de module natif, pas de nouveau build.
 * Ex. : `{ experimental_backgroundImage: Gradients.fadeToBackground }`.
 */
export const Gradients = {
  /** haut transparent -> fond de l'app (bas des en-tetes a pochette floutee) */
  fadeToBackground: `linear-gradient(180deg, rgba(11,11,13,0) 0%, rgba(11,11,13,0.6) 55%, ${'#0B0B0D'} 100%)`,
  /** sous la barre d'onglets : le contenu se fond dans le noir */
  tabBar: 'linear-gradient(180deg, rgba(11,11,13,0) 0%, rgba(11,11,13,0.92) 38%, #0B0B0D 100%)',
  /** teinte d'accent en haut de l'accueil */
  homeGlow: 'linear-gradient(180deg, rgba(255,90,54,0.22) 0%, rgba(11,11,13,0) 100%)',
} as const;

/** Degrade vertical d'une couleur vers le fond (en-tetes de mixes, genres, titres likes). */
export function tintGradient(color: string, strength = 0.55): string {
  const alpha = Math.round(strength * 255)
    .toString(16)
    .padStart(2, '0');
  return `linear-gradient(180deg, ${color}${alpha} 0%, rgba(11,11,13,0) 100%)`;
}
