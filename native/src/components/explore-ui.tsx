// Briques de l'onglet Explorer et des ecrans secondaires (genre, chemin, meme son, reglages) :
// tuiles de genre, champ de recherche, attente d'analyse, cartes de reglages groupees.
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { Colors, Radius, Spacing, Type, tileColor } from '@/constants/theme';

type SymbolName = SymbolViewProps['name'];

/** Met une majuscule a chaque mot (« french house » -> « French House »). */
export function titleCase(s: string): string {
  return s
    .split(' ')
    .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(' ');
}

/** Tuile de couleur d'un genre : nom gras en haut a gauche, motif discret en bas a droite. */
export function GenreTile({ name, width, onPress }: { name: string; width: number; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={name}
      style={({ pressed }) => [
        styles.tile,
        { width, backgroundColor: tileColor(name) },
        pressed && styles.pressedScale,
      ]}
    >
      <Text style={styles.tileName} numberOfLines={2}>
        {titleCase(name)}
      </Text>
      <View style={styles.tileMark}>
        <SymbolView name="waveform" tintColor={Colors.text} size={44} />
      </View>
    </Pressable>
  );
}

/** Grille de tuiles en 2 colonnes. */
export function TileGrid({ children }: { children: ReactNode }) {
  return <View style={styles.grid}>{children}</View>;
}

/** Champ de recherche : loupe, texte, croix pour effacer. `light` : champ clair (onglet Explorer). */
export function SearchField({
  value,
  onChangeText,
  placeholder,
  light,
  style,
  ...rest
}: {
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
  light?: boolean;
  style?: StyleProp<ViewStyle>;
} & Pick<TextInputProps, 'autoCapitalize' | 'autoFocus' | 'returnKeyType'>) {
  const ink = light ? Colors.background : Colors.text;
  return (
    <View style={[styles.search, light && styles.searchLight, style]}>
      <SymbolView name="magnifyingglass" tintColor={light ? Colors.background : Colors.textSecondary} size={18} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={light ? Colors.textMuted : Colors.textSecondary}
        style={[styles.searchInput, { color: ink }]}
        autoCorrect={false}
        selectionColor={Colors.accent}
        {...rest}
      />
      {value ? (
        <Pressable onPress={() => onChangeText('')} hitSlop={10} accessibilityLabel="Effacer">
          <SymbolView name="xmark.circle.fill" tintColor={light ? Colors.textMuted : Colors.textSecondary} size={18} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Pochette de remplacement (pas d'image) : carre teinte avec une icone. */
export function PlaceholderArt({ icon, color }: { icon: SymbolName; color?: string }) {
  return (
    <View style={[styles.placeholderArt, color ? { backgroundColor: color } : null]}>
      <SymbolView name={icon} tintColor={Colors.text} size={72} />
    </View>
  );
}

/** Cercle qui respire autour d'une icone : le Pi travaille. */
function Pulse({ icon }: { icon: SymbolName }) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, { toValue: 1, duration: 1100, useNativeDriver: true }),
        Animated.timing(t, { toValue: 0, duration: 1100, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [t]);
  const scale = t.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1.12] });
  const opacity = t.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0.35] });
  return (
    <View style={styles.pulse}>
      <Animated.View style={[styles.pulseRing, { opacity, transform: [{ scale }] }]} />
      <View style={styles.pulseCore}>
        <SymbolView name={icon} tintColor={Colors.accent} size={30} />
      </View>
    </View>
  );
}

/** Etat d'attente d'une analyse du son : indicateur anime, texte, compteurs. */
export function AnalysisWait({
  title,
  text,
  counters,
}: {
  title: string;
  text: string;
  counters: { value: number; label: string }[];
}) {
  return (
    <View style={styles.wait}>
      <Pulse icon="waveform" />
      <Text style={styles.waitTitle}>{title}</Text>
      <Text style={styles.waitText}>{text}</Text>
      <View style={styles.counters}>
        {counters.map((c) => (
          <View key={c.label} style={styles.counter}>
            <Text style={styles.counterValue}>{c.value.toLocaleString('fr-FR')}</Text>
            <Text style={styles.counterLabel}>{c.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Carte de reglages groupee, avec un titre de section au-dessus. */
export function SettingsGroup({ title, children, footer }: { title: string; children: ReactNode; footer?: string }) {
  return (
    <View style={styles.group}>
      <Text style={styles.groupTitle}>{title}</Text>
      <View style={styles.groupCard}>{children}</View>
      {footer ? <Text style={styles.groupFooter}>{footer}</Text> : null}
    </View>
  );
}

/** Ligne de reglage de 52 px : icone, libelle, valeur ou chevron. Separateur au-dessus sauf la premiere. */
export function SettingsRow({
  icon,
  label,
  value,
  onPress,
  danger,
  busy,
  external,
  first,
}: {
  icon: SymbolName;
  label: string;
  value?: string;
  onPress?: () => void;
  danger?: boolean;
  busy?: boolean;
  /** ouvre un lien hors de l'app */
  external?: boolean;
  first?: boolean;
}) {
  const tint = danger ? Colors.danger : Colors.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress || busy}
      style={({ pressed }) => [styles.row, !first && styles.rowBorder, pressed && styles.rowPressed]}
    >
      <View style={[styles.rowIcon, danger && styles.rowIconDanger]}>
        <SymbolView name={icon} tintColor={tint} size={16} />
      </View>
      <Text style={[styles.rowLabel, { color: tint }]} numberOfLines={1}>
        {label}
      </Text>
      {busy ? (
        <ActivityIndicator color={Colors.textSecondary} />
      ) : value ? (
        <Text style={styles.rowValue} numberOfLines={1}>
          {value}
        </Text>
      ) : onPress ? (
        <SymbolView
          name={external ? 'arrow.up.right' : 'chevron.right'}
          tintColor={Colors.textMuted}
          size={external ? 13 : 14}
        />
      ) : null}
    </Pressable>
  );
}

/** Bloc de texte / formulaire a l'interieur d'une carte de reglages. */
export function SettingsBlock({ children, first }: { children: ReactNode; first?: boolean }) {
  return <View style={[styles.block, !first && styles.rowBorder]}>{children}</View>;
}

/** Champ de saisie des reglages (jetons). */
export function SettingsField(props: {
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
  icon: SymbolName;
  secure?: boolean;
}) {
  return (
    <View style={styles.field}>
      <SymbolView name={props.icon} tintColor={Colors.textSecondary} size={16} />
      <TextInput
        value={props.value}
        onChangeText={props.onChangeText}
        placeholder={props.placeholder}
        placeholderTextColor={Colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry={props.secure}
        selectionColor={Colors.accent}
        style={styles.fieldInput}
      />
    </View>
  );
}

/** Bouton pilule : plein (accent) ou fantome (contour). */
export function PillButton({
  label,
  onPress,
  busy,
  kind = 'primary',
  icon,
  disabled,
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  kind?: 'primary' | 'ghost';
  icon?: SymbolName;
  disabled?: boolean;
}) {
  const ghost = kind === 'ghost';
  const ink = ghost ? Colors.text : Colors.onAccent;
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || disabled}
      style={({ pressed }) => [
        styles.button,
        ghost && styles.buttonGhost,
        (disabled || busy) && styles.buttonDisabled,
        pressed && styles.pressedScale,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={ink} />
      ) : (
        <>
          {icon && <SymbolView name={icon} tintColor={ink} size={16} />}
          <Text style={[styles.buttonText, { color: ink }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressedScale: { transform: [{ scale: 0.97 }], opacity: 0.9 },
  tile: {
    height: 96,
    borderRadius: Radius.md,
    padding: Spacing.md,
    overflow: 'hidden',
  },
  tileName: { color: Colors.text, ...Type.headline, fontWeight: '800', maxWidth: '85%' },
  tileMark: {
    position: 'absolute',
    right: -Spacing.sm,
    bottom: -Spacing.sm,
    opacity: 0.28,
    transform: [{ rotate: '-20deg' }],
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    height: 48,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceHigh,
  },
  searchLight: { backgroundColor: Colors.text },
  searchInput: { flex: 1, height: '100%', ...Type.body },
  placeholderArt: {
    width: 232,
    height: 232,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulse: { width: 96, height: 96, alignItems: 'center', justifyContent: 'center' },
  pulseRing: {
    ...StyleSheet.absoluteFill,
    borderRadius: 48,
    backgroundColor: Colors.accentSoft,
    borderWidth: 2,
    borderColor: Colors.accent,
  },
  pulseCore: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wait: {
    alignItems: 'center',
    gap: Spacing.md,
    marginTop: Spacing.xl,
    marginHorizontal: Spacing.lg,
    paddingVertical: Spacing.xl,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.lg,
    backgroundColor: Colors.surface,
  },
  waitTitle: { color: Colors.text, ...Type.headline, textAlign: 'center' },
  waitText: { color: Colors.textSecondary, ...Type.caption, lineHeight: 19, textAlign: 'center' },
  counters: { flexDirection: 'row', gap: Spacing.md, marginTop: Spacing.sm, alignSelf: 'stretch' },
  counter: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceHigh,
  },
  counterValue: { color: Colors.text, ...Type.title, fontVariant: ['tabular-nums'] },
  counterLabel: { color: Colors.textSecondary, ...Type.micro, marginTop: 2 },
  group: { gap: Spacing.sm },
  groupTitle: { color: Colors.textSecondary, ...Type.micro, paddingHorizontal: Spacing.xs },
  groupCard: { backgroundColor: Colors.surface, borderRadius: Radius.lg, overflow: 'hidden' },
  groupFooter: { color: Colors.textMuted, ...Type.caption, lineHeight: 18, paddingHorizontal: Spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    minHeight: 52,
    paddingHorizontal: Spacing.lg,
  },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
  rowPressed: { backgroundColor: Colors.surfaceHigh },
  rowIcon: {
    width: 30,
    height: 30,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowIconDanger: { backgroundColor: Colors.surfaceHigher },
  rowLabel: { flex: 1, ...Type.body },
  rowValue: { color: Colors.textSecondary, ...Type.body, maxWidth: '50%' },
  block: { padding: Spacing.lg, gap: Spacing.md },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    height: 48,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceHigh,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
  },
  fieldInput: { flex: 1, height: '100%', color: Colors.text, ...Type.body },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    height: 48,
    paddingHorizontal: Spacing.xl,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
  },
  buttonGhost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: Colors.surfaceHigher },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { ...Type.headline },
});
