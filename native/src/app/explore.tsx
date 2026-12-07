// Explorer : l'encyclopedie des genres (MusicBrainz + Wikidata) et les classements entre potes.
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { MiniPlayer } from "@/components/mini-player";
import { GenreChips } from "@/components/rym";
import { Colors, Radius } from "@/constants/theme";
import { genres } from "@/lib/brain";

// pour commencer a creuser quand on ne sait pas quoi chercher
const STARTERS = [
  "shoegaze",
  "post-punk",
  "krautrock",
  "trip hop",
  "ambient",
  "jazz fusion",
  "bossa nova",
  "afrobeat",
  "french house",
  "post-rock",
  "neo-soul",
  "dream pop",
  "idm",
  "city pop",
  "boom bap",
  "chanson française",
];

const plain = (s: string) =>
  s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default function ExploreScreen() {
  const q = useQuery({
    queryKey: ["brain", "genres"],
    queryFn: genres,
    staleTime: 24 * 3600_000,
  });
  const [text, setText] = useState("");
  const search = plain(text.trim());

  const results = useMemo(() => {
    if (!q.data || search.length < 2) return [];
    const all = q.data.genres.filter((g) => plain(g.name).includes(search));
    // ceux qui commencent par la recherche d'abord
    return all.sort(
      (a, b) =>
        Number(!plain(a.name).startsWith(search)) -
        Number(!plain(b.name).startsWith(search)),
    );
  }, [q.data, search]);

  const starters = useMemo(
    () =>
      q.data
        ? STARTERS.map((n) => q.data.genres.find((g) => g.name === n)).filter(
            (g) => !!g,
          )
        : [],
    [q.data],
  );

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <View style={styles.top}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <SymbolView name="chevron.left" tintColor={Colors.text} size={22} />
        </Pressable>
        <Text style={styles.heading}>Explorer</Text>
        <Pressable
          style={styles.chartsButton}
          onPress={() => router.push("/charts")}
        >
          <SymbolView name="trophy" tintColor={Colors.text} size={18} />
          <Text style={styles.chartsText}>Classements</Text>
        </Pressable>
      </View>
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder="Un genre : shoegaze, zouk, krautrock…"
        placeholderTextColor={Colors.textSecondary}
        style={styles.input}
        autoCorrect={false}
        autoCapitalize="none"
        clearButtonMode="while-editing"
      />
      {q.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Colors.textSecondary} />
          <Text style={styles.hint}>
            Chargement des {2000}+ genres de MusicBrainz…
          </Text>
        </View>
      ) : q.isError ? (
        <Text style={[styles.hint, styles.pad]}>
          Genres indisponibles : {String(q.error.message)}
        </Text>
      ) : search.length >= 2 ? (
        <FlatList
          data={results}
          keyExtractor={(g) => g.mbid}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          renderItem={({ item }) => (
            <Pressable
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              onPress={() =>
                router.push({
                  pathname: "/genre/[mbid]",
                  params: { mbid: item.mbid },
                })
              }
            >
              <Text style={styles.rowText}>{item.name}</Text>
              <SymbolView
                name="chevron.right"
                tintColor={Colors.textSecondary}
                size={14}
              />
            </Pressable>
          )}
          ListEmptyComponent={
            <Text style={[styles.hint, styles.pad]}>
              Aucun genre de ce nom.
            </Text>
          }
        />
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled">
          <View style={styles.pad}>
            {!!q.data?.mine.length && (
              <>
                <Text style={styles.section}>Tes genres</Text>
                <GenreChips genres={q.data.mine} />
              </>
            )}
            <Text style={styles.section}>Pour creuser</Text>
            <GenreChips genres={starters} />
            <Text style={[styles.hint, styles.note]}>
              Chaque genre a son canon (les albums qui comptent, d’après
              Wikipédia), ses pépites et ses albums plus obscurs, avec le nombre
              d’auditeurs ListenBrainz. Note ce que tu écoutes : tes potes le
              verront.
            </Text>
          </View>
        </ScrollView>
      )}
      <MiniPlayer />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  heading: { flex: 1, color: Colors.text, fontSize: 24, fontWeight: "800" },
  chartsButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Colors.surfaceHigh,
  },
  chartsText: { color: Colors.text, fontWeight: "700", fontSize: 13 },
  input: {
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceHigh,
    color: Colors.text,
    fontSize: 16,
  },
  center: {
    marginTop: 40,
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 24,
  },
  hint: {
    color: Colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
  note: { marginTop: 24, textAlign: "left" },
  pad: { paddingHorizontal: 16 },
  section: {
    color: Colors.text,
    fontSize: 18,
    fontWeight: "800",
    marginTop: 16,
    marginBottom: 10,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  pressed: { backgroundColor: Colors.surface },
  rowText: { flex: 1, color: Colors.text, fontSize: 16 },
});
