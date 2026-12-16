import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { showAppleStoreLinks } from './portal-menu';
import { Button, colors } from './ui';
import { PORTAL_URLS } from './portal';

export type HelpContentProps = {
  open: (url: string) => void;
  onChat?: () => void;
};

/** Native help for the current EletriGO routes; legal texts remain on the portal. */
export function HelpContent({ open, onChat }: HelpContentProps) {
  return <View style={s.stack}>
    <Text style={s.intro}>O teu próximo carro começa aqui. Pesquisa elétricos e híbridos, consulta a ficha e contacta o anunciante.</Text>
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.title}>Encontrar e comparar viaturas</Text>
      <Text style={s.copy}>Em Viaturas, usa a pesquisa e os filtros para encontrar um carro. Abre a ficha para consultar fotografias, dados e contactos. Guarda os teus favoritos e escolhe até três viaturas para comparar.</Text>
      <Button title="Catálogo do site" icon="car-outline" variant="secondary" onPress={() => open(PORTAL_URLS.catalogue)} />
    </View>
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.title}>Conta e anúncios</Text>
      <Text style={s.copy}>Em A minha conta, escolhe a área correspondente à tua conta: Administração EletriGO, Stand ou Particular. Para publicar uma viatura, abre Anunciar e segue os passos no portal.</Text>
      <Button title="A minha conta" icon="person-outline" variant="secondary" onPress={() => open(PORTAL_URLS.account)} />
      <Button title="Anunciar viatura" icon="add-circle-outline" variant="secondary" onPress={() => open(PORTAL_URLS.advertise)} />
    </View>
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.title}>Favoritos e pesquisas</Text>
      <Text style={s.copy}>Em Mais → Favoritos e pesquisas, consulta as pesquisas guardadas e os alertas de stock. Os corações do catálogo guardam a seleção neste dispositivo. Em Favoritos e pesquisas da conta, toca em «Ligar os meus guardados» para consultar a conta do site e importar a seleção local quando quiseres.</Text>
      <Button title="Guardados no site" icon="heart-outline" variant="secondary" onPress={() => open(PORTAL_URLS.saved)} />
    </View>
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.title}>Ferramentas e informação</Text>
      <Text style={s.copy}>{showAppleStoreLinks(Platform.OS)
        ? 'Em Ferramentas, encontra a avaliação de retoma, a comparação de custos de utilização, o simulador de carregamento e o acesso ao SalesFriend.'
        : 'Em Ferramentas, encontra a avaliação de retoma, a comparação de custos de utilização e o simulador de carregamento.'} Notícias e guias abre a informação atual do portal.</Text>
      <Button title="Ferramentas" icon="calculator-outline" variant="secondary" onPress={() => open(PORTAL_URLS.tools)} />
      <Button title="Notícias e guias" icon="newspaper-outline" variant="secondary" onPress={() => open(PORTAL_URLS.news)} />
    </View>
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.title}>Contactar a equipa EletriGO</Text>
      <Text style={s.copy}>O chat permite falar com a equipa do portal. Para perguntar sobre uma viatura ou contactar o vendedor, usa os contactos do anunciante na ficha.</Text>
      {onChat && <Button title="Chat EletriGO" icon="chatbubbles-outline" onPress={onChat} />}
    </View>
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.title}>Privacidade e condições de utilização</Text>
      <Text style={s.copy}>Consulta os documentos atuais do EletriGO no portal.</Text>
      <Button title="Privacidade" icon="lock-closed-outline" variant="secondary" onPress={() => open(PORTAL_URLS.privacy)} />
      <Button title="Condições de utilização" icon="document-text-outline" variant="secondary" onPress={() => open(PORTAL_URLS.terms)} />
    </View>
  </View>;
}

const s = StyleSheet.create({
  stack: { gap: 16 },
  intro: { color: colors.muted, fontSize: 16, lineHeight: 24 },
  card: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 18, padding: 18, gap: 12 },
  title: { color: colors.ink, fontSize: 18, lineHeight: 24, fontWeight: '700' },
  copy: { color: colors.muted, fontSize: 15, lineHeight: 23 },
});
