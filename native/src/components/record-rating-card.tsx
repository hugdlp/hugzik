// Carte « Ta note » de la fiche album : note en demi-etoiles, moyenne des potes, notes des potes (initiales + etoiles).
import { StyleSheet, Text, View } from 'react-native';

import { StarRating, stars } from '@/components/rym';
import { Colors, Radius, Spacing, tileColor, Type } from '@/constants/theme';
import type { FriendRating } from '@/lib/brain';

const AVATAR = 32;

export function RecordRatingCard({
  myRating,
  average,
  friends,
  onRate,
}: {
  myRating: number | null;
  average: number | null;
  friends: FriendRating[];
  onRate: (v: number | null) => void;
}) {
  const votes = friends.length + (myRating ? 1 : 0);
  return (
    <View style={styles.card}>
      <View style={styles.mine}>
        <Text style={styles.kicker}>Ta note</Text>
        <StarRating value={myRating} onChange={onRate} size={38} />
        <Text style={styles.mineHint}>
          {myRating
            ? `${stars(myRating)} / 5 · touche ta note pour la retirer`
            : 'Touche une étoile (moitié gauche = ½)'}
        </Text>
      </View>

      {(average != null || friends.length > 0) && <View style={styles.divider} />}

      {average != null && (
        <View style={styles.average}>
          <Text style={styles.averageValue}>{average.toLocaleString('fr-FR')}</Text>
          <View style={styles.averageTexts}>
            <Text style={styles.averageLabel}>Moyenne des potes</Text>
            <Text style={styles.averageVotes}>
              sur 5 · {votes} note{votes > 1 ? 's' : ''}
            </Text>
          </View>
        </View>
      )}

      {friends.map((f) => (
        <View key={f.name} style={styles.friend}>
          <View style={[styles.avatar, { backgroundColor: tileColor(f.name) }]}>
            <Text style={styles.avatarText}>{initials(f.name)}</Text>
          </View>
          <Text numberOfLines={1} style={styles.friendName}>
            {f.name}
          </Text>
          <StarRating value={f.rating} size={14} />
          <Text style={styles.friendScore}>{stars(f.rating)}</Text>
        </View>
      ))}
    </View>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2);
  return letters.toUpperCase();
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: Spacing.lg,
    padding: Spacing.lg,
    borderRadius: Radius.lg,
    backgroundColor: Colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.border,
    gap: Spacing.md,
  },
  mine: { alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.sm },
  kicker: { color: Colors.textSecondary, ...Type.micro },
  mineHint: { color: Colors.textMuted, ...Type.caption, fontSize: 12, textAlign: 'center' },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.border },
  average: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  averageValue: { color: Colors.accent, ...Type.title, fontVariant: ['tabular-nums'] },
  averageTexts: { flex: 1, gap: 2 },
  averageLabel: { color: Colors.text, ...Type.headline, fontSize: 15 },
  averageVotes: { color: Colors.textSecondary, ...Type.caption, fontSize: 12 },
  friend: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: Colors.text, ...Type.caption, fontSize: 12, fontWeight: '800' },
  friendName: { flex: 1, color: Colors.text, ...Type.body, fontSize: 14, fontWeight: '600' },
  friendScore: {
    minWidth: 28,
    textAlign: 'right',
    color: Colors.textSecondary,
    ...Type.caption,
    fontVariant: ['tabular-nums'],
  },
});
