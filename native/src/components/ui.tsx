// Primitives d'interface communes a tous les ecrans (refonte facon lecteur de musique).
// Un ecran s'assemble avec : Screen, TopBar ou HeroHeader, SectionHeader / Shelf, PlayButton, Chip, IconButton.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chrome, Colors, Gradients, Radius, Spacing, Type } from '@/constants/theme';
import { usePlayback, usePlayer } from '@/lib/player';

type SymbolName = SymbolViewProps['name'];

/** Place a laisser en bas d'une liste pour passer sous la barre d'onglets et le mini lecteur. */
export function useChromeInset(): number {
  const insets = useSafeAreaInsets();
  const hasTrack = usePlayback((s) => !!s.current);
  return insets.bottom + Chrome.tabBar + (hasTrack ? Chrome.miniPlayer : 0) + Spacing.lg;
}

/** Fond d'ecran. `edges` : 'top' pour un ecran a barre simple ; rien pour un ecran a en-tete plein bord. */
export function Screen({
  children,
  top = true,
  style,
}: {
  children: ReactNode;
  top?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const insets = useSafeAreaInsets();
  return <View style={[styles.screen, top && { paddingTop: insets.top }, style]}>{children}</View>;
}

export function IconButton({
  name,
  onPress,
  size = 22,
  color = Colors.text,
  label,
  style,
}: {
  name: SymbolName;
  onPress: () => void;
  size?: number;
  color?: string;
  label: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressedFade, style]}
    >
      <SymbolView name={name} tintColor={color} size={size} />
    </Pressable>
  );
}

/** Bouton retour rond, lisible sur une image (en-tetes plein bord). */
export function BackButton({ onImage }: { onImage?: boolean }) {
  return (
    <IconButton
      name="chevron.left"
      label="Retour"
      onPress={() => router.back()}
      style={onImage ? styles.backOnImage : undefined}
    />
  );
}

/** Barre du haut d'un ecran secondaire : retour, titre, actions a droite. */
export function TopBar({ title, right, back = true }: { title?: string; right?: ReactNode; back?: boolean }) {
  return (
    <View style={styles.topBar}>
      {back && <BackButton />}
      <Text numberOfLines={1} style={styles.topTitle}>
        {title ?? ''}
      </Text>
      {right}
    </View>
  );
}

/** Grand titre d'onglet (Accueil, Rechercher, Bibliotheque) avec actions a droite. */
export function TabHeader({ title, left, right }: { title: string; left?: ReactNode; right?: ReactNode }) {
  return (
    <View style={styles.tabHeader}>
      {left}
      <Text style={styles.tabTitle} numberOfLines={1}>
        {title}
      </Text>
      <View style={styles.row}>{right}</View>
    </View>
  );
}

/** Le gros bouton lecture rond (accent). `playing` affiche pause. */
export function PlayButton({
  onPress,
  size = 56,
  playing,
  loading,
  label = 'Lire',
}: {
  onPress: () => void;
  size?: number;
  playing?: boolean;
  loading?: boolean;
  label?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.play,
        { width: size, height: size, borderRadius: size / 2 },
        pressed && { transform: [{ scale: 0.96 }] },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={Colors.onAccent} />
      ) : (
        <SymbolView
          name={playing ? 'pause.fill' : 'play.fill'}
          tintColor={Colors.onAccent}
          size={size * 0.42}
          style={playing ? undefined : { marginLeft: size * 0.04 }}
        />
      )}
    </Pressable>
  );
}

/** Lit la liste ; si un titre de la liste joue deja, met en pause / reprend. */
export function ListPlayButton({ ids, onPlay, size }: { ids: string[]; onPlay: () => void; size?: number }) {
  const { current, playing, toggle } = usePlayer();
  const mine = !!current && ids.includes(current.id);
  return <PlayButton size={size} playing={mine && playing} onPress={mine ? toggle : onPlay} />;
}

export function Chip({
  label,
  active,
  onPress,
  icon,
}: {
  label: string;
  active?: boolean;
  onPress: () => void;
  icon?: SymbolName;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && styles.pressedFade]}
    >
      {icon && <SymbolView name={icon} tintColor={active ? Colors.onAccent : Colors.text} size={14} />}
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

export function SectionHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <View style={styles.sectionHead}>
      <View style={styles.flex}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
      </View>
      {action}
    </View>
  );
}

/**
 * En-tete plein bord des pages de collection (album, mix, artiste, titres likes) :
 * pochette floutee en fond (ou une couleur), degrade vers le fond, pochette nette au centre, titre, meta.
 * `round` : photo ronde (artiste). `tint` : couleur de fond quand il n'y a pas d'image (titres likes, genre).
 */
export function HeroHeader({
  image,
  title,
  kicker,
  meta,
  round,
  tint,
  art,
  children,
}: {
  image?: string | null;
  title: string;
  kicker?: string;
  meta?: string;
  round?: boolean;
  tint?: string;
  /** remplace la pochette (ex. tuile de couleur avec icone) */
  art?: ReactNode;
  /** sous le titre : boutons (lecture, like...) */
  children?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.hero, { paddingTop: insets.top + 48 }]}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: tint ?? Colors.surface }]}>
        {image ? <Image source={image} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={40} /> : null}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: Colors.scrim }]} />
        <View style={[StyleSheet.absoluteFill, { experimental_backgroundImage: Gradients.fadeToBackground }]} />
      </View>
      <View style={[styles.heroBack, { top: insets.top + 4 }]}>
        <BackButton onImage />
      </View>
      {art ??
        (image ? (
          <Image
            source={image}
            style={[styles.heroArt, round && styles.heroArtRound]}
            contentFit="cover"
            transition={200}
          />
        ) : null)}
      <View style={styles.heroTexts}>
        {kicker ? <Text style={styles.heroKicker}>{kicker}</Text> : null}
        <Text style={styles.heroTitle} numberOfLines={3}>
          {title}
        </Text>
        {meta ? (
          <Text style={styles.heroMeta} numberOfLines={2}>
            {meta}
          </Text>
        ) : null}
      </View>
      {children ? <View style={styles.heroActions}>{children}</View> : null}
    </View>
  );
}

/** Etat vide / erreur centre. */
export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon?: SymbolName;
  title?: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <View style={styles.empty}>
      {icon && <SymbolView name={icon} tintColor={Colors.textMuted} size={40} />}
      {title ? <Text style={styles.emptyTitle}>{title}</Text> : null}
      <Text style={styles.emptyText}>{text}</Text>
      {action}
    </View>
  );
}

/** Roue de chargement, avec une phrase si l'attente est longue. */
export function Loading({ label }: { label?: string } = {}) {
  if (!label) return <ActivityIndicator style={styles.loading} color={Colors.textSecondary} />;
  return (
    <View style={[styles.loading, styles.loadingLabelled]}>
      <ActivityIndicator color={Colors.textSecondary} />
      <Text style={styles.loadingText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  loadingLabelled: { alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.xl },
  loadingText: { color: Colors.textSecondary, ...Type.caption, textAlign: 'center', lineHeight: 19 },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.lg },
  pressedFade: { opacity: 0.6 },
  iconButton: { minWidth: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  backOnImage: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.45)' },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.lg, height: 48 },
  topTitle: { flex: 1, color: Colors.text, ...Type.headline, textAlign: 'left' },
  tabHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.md,
  },
  tabTitle: { flex: 1, color: Colors.text, ...Type.title },
  play: { backgroundColor: Colors.accent, alignItems: 'center', justifyContent: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
  },
  chipActive: { backgroundColor: Colors.accent },
  chipText: { color: Colors.text, ...Type.caption, fontWeight: '600' },
  chipTextActive: { color: Colors.onAccent },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.md,
  },
  sectionTitle: { color: Colors.text, ...Type.section },
  sectionSubtitle: { color: Colors.textSecondary, ...Type.caption, marginTop: 2 },
  hero: { alignItems: 'center', paddingHorizontal: Spacing.xl, paddingBottom: Spacing.lg, overflow: 'hidden' },
  heroBack: { position: 'absolute', left: Spacing.md, zIndex: 2 },
  heroArt: {
    width: 232,
    height: 232,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceHigh,
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
  },
  heroArtRound: { borderRadius: 116 },
  heroTexts: { alignSelf: 'stretch', marginTop: Spacing.xl, gap: 6 },
  heroKicker: { color: Colors.textSecondary, ...Type.micro },
  heroTitle: { color: Colors.text, ...Type.display },
  heroMeta: { color: Colors.textSecondary, ...Type.caption },
  heroActions: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.lg,
    marginTop: Spacing.lg,
  },
  empty: { alignItems: 'center', gap: Spacing.md, paddingHorizontal: Spacing.xxl, marginTop: 56 },
  emptyTitle: { color: Colors.text, ...Type.headline, textAlign: 'center' },
  emptyText: { color: Colors.textSecondary, ...Type.caption, textAlign: 'center', lineHeight: 19 },
  loading: { marginTop: 48 },
});
