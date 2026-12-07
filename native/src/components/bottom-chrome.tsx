// Bas de l'ecran, commun a toute l'app : mini lecteur flottant + barre d'onglets (Accueil, Rechercher, Explorer,
// Bibliotheque), sur un degrade qui fond le contenu dans le noir. Rendu une fois par le layout racine, par-dessus
// la pile ; cache sur le lecteur plein ecran et la connexion. Les listes laissent `useChromeInset()` en bas.
import { router, usePathname } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MiniPlayer } from '@/components/mini-player';
import { Chrome, Colors, Gradients } from '@/constants/theme';

type Tab = {
  href: '/' | '/search' | '/explore' | '/library';
  label: string;
  icon: SymbolViewProps['name'];
  on: SymbolViewProps['name'];
};

const TABS: Tab[] = [
  { href: '/', label: 'Accueil', icon: 'house', on: 'house.fill' },
  { href: '/search', label: 'Rechercher', icon: 'magnifyingglass', on: 'magnifyingglass' },
  { href: '/explore', label: 'Explorer', icon: 'safari', on: 'safari.fill' },
  { href: '/library', label: 'Bibliothèque', icon: 'books.vertical', on: 'books.vertical.fill' },
];

const HIDDEN = ['/player', '/connexion', '/taste'];

export function BottomChrome() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  // onglet actif : celui de la page si c'en est un, sinon le dernier choisi (pages ouvertes depuis cet onglet)
  const [last, setLast] = useState<Tab['href']>('/');
  const here = TABS.find((t) => t.href === pathname)?.href;
  // garde l'onglet de la page en memoire (mise a jour pendant le rendu, motif React autorise)
  if (here && here !== last) setLast(here);
  if (HIDDEN.includes(pathname)) return null;
  const active = here ?? last;

  const go = (href: Tab['href']) => {
    if (pathname === href) return;
    setLast(href);
    // onglet deja dans l'historique : on y revient (son etat est garde) ; sinon il remplace l'ecran du dessus.
    // L'accueil marche aussi quand il n'est pas au fond de la pile (lien profond, rechargement).
    // (un seul ecran dans la pile : dismissTo ne fait rien, on remplace)
    if (router.canDismiss()) router.dismissTo(href);
    else router.replace(href);
  };

  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.fade]} />
      <MiniPlayer />
      <View style={[styles.bar, { paddingBottom: insets.bottom }]}>
        {TABS.map((t) => {
          const on = t.href === active;
          return (
            <Pressable
              key={t.href}
              onPress={() => go(t.href)}
              style={styles.tab}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
            >
              <SymbolView name={on ? t.on : t.icon} tintColor={on ? Colors.text : Colors.textSecondary} size={24} />
              <Text style={[styles.label, on && styles.labelOn]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 28 },
  fade: { experimental_backgroundImage: Gradients.tabBar },
  // fond plein sous les onglets : lisible meme si le degrade n'est pas dessine (web)
  bar: { flexDirection: 'row', minHeight: Chrome.tabBar, backgroundColor: 'rgba(11, 11, 13, 0.97)' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, paddingTop: 6, height: Chrome.tabBar },
  label: { color: Colors.textSecondary, fontSize: 10, fontWeight: '600' },
  labelOn: { color: Colors.text },
});
