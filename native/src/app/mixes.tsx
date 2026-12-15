// Onglet Mix : tous les mix, en sections. Mix personnalises (Connu / Melange / Inconnu), par artiste, par genre,
// puis par annee et par pays. La recherche est sur l'accueil.
import { ScrollView } from 'react-native';

import { EraMixes } from '@/components/era-mixes';
import { MixSections } from '@/components/mix-sections';
import { EmptyState, Screen, TabHeader, useChromeInset } from '@/components/ui';
import { useLibrary } from '@/lib/library';

export default function MixesScreen() {
  const { user } = useLibrary();
  const bottom = useChromeInset();
  return (
    <Screen>
      <TabHeader title="Mix" />
      {user ? (
        <ScrollView contentContainerStyle={{ paddingBottom: bottom }}>
          <MixSections />
          <EraMixes />
        </ScrollView>
      ) : (
        <EmptyState icon="person.crop.circle" title="Connecte-toi" text="Les mix se font d’après tes écoutes." />
      )}
    </Screen>
  );
}
