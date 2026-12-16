import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { showAppleStoreLinks } from './portal-menu';
import { BrandMark, Button, Icon, colors } from './ui';
import { COMMUNITY_RESOURCES, SOCIAL_CHANNELS } from './community-links';

type Props = { open: (url: string, external?: boolean) => void };

// Reuse the official player, which loads only on request, and keep the same
// return-to-app behaviour as Notícias e guias. No media SDK or autoplay.
export function CommunityPanel({ open }: Props) {
  const { width, fontScale } = useWindowDimensions();
  const tileWidth = fontScale > 1.25 || width < 360 ? '47%' : width >= 650 ? '18%' : '31%';
  const demonstration = COMMUNITY_RESOURCES.demonstration;
  return <View style={s.stack}>
    <View style={s.hero}>
      <BrandMark size={60} />
      <Text accessibilityRole="header" style={s.heroTitle}>Conhece a EletriGO</Text>
      <Text style={s.heroCopy}>Pesquisa, compara e simula. Vê a demonstração de 28 segundos da app e do portal.</Text>
      <View style={s.heroAction} testID="community-video" collapsable={false}>
        <Button title={demonstration.title} icon="play-circle-outline" onPress={() => open(demonstration.url, demonstration.external)} />
      </View>
      <Text style={s.note}>O vídeo abre no portal EletriGO, sem reprodução automática.</Text>
    </View>
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.title}>Segue a EletriGO nas redes sociais</Text>
      <View style={s.tiles}>
        {SOCIAL_CHANNELS.map(channel => <Pressable key={channel.id} testID={'community-social-' + channel.id}
          accessibilityRole="link" accessibilityLabel={channel.title}
          accessibilityHint={channel.id === 'linkedin' ? 'Abre a publicação EletriGO no LinkedIn.' : 'Abre o canal oficial num serviço externo.'}
          onPress={() => open(channel.url, true)}
          style={({ pressed }) => [s.tile, { width: tileWidth }, pressed && s.pressed]}>
          <Icon name={channel.icon} size={26} color={colors.tealInk} />
          <Text style={s.tileLabel}>{channel.title}</Text>
        </Pressable>)}
      </View>
    </View>
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.title}>EletriGO · Aplicação e portal</Text>
      {showAppleStoreLinks(Platform.OS) && (
        <Button title={COMMUNITY_RESOURCES.appStore.title} icon="logo-apple" variant="secondary"
          onPress={() => open(COMMUNITY_RESOURCES.appStore.url, COMMUNITY_RESOURCES.appStore.external)} />
      )}
      <Button title={COMMUNITY_RESOURCES.website.title} icon="globe-outline" variant="secondary"
        onPress={() => open(COMMUNITY_RESOURCES.website.url, COMMUNITY_RESOURCES.website.external)} />
    </View>
    <Text style={s.footer}>EletriGO by AutoValorPT{ '\n' }O teu próximo carro começa aqui.</Text>
  </View>;
}

const s = StyleSheet.create({
  stack: { gap: 16 },
  hero: { backgroundColor: colors.navy, borderRadius: 20, borderWidth: 1, borderColor: colors.shellLine, padding: 20, alignItems: 'center', gap: 12 },
  heroTitle: { color: colors.white, fontSize: 24, fontWeight: '800', textAlign: 'center' },
  heroCopy: { color: colors.shellText, fontSize: 15, lineHeight: 22, textAlign: 'center', maxWidth: 480 },
  heroAction: { width: '100%', maxWidth: 360 },
  note: { color: colors.shellText, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  card: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 18, padding: 16, gap: 12 },
  title: { color: colors.ink, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  tile: { minHeight: 80, borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper, padding: 8, alignItems: 'center', justifyContent: 'center', gap: 6 },
  tileLabel: { color: colors.ink, fontSize: 13, lineHeight: 18, fontWeight: '600', textAlign: 'center' },
  pressed: { opacity: 0.65 },
  footer: { color: colors.muted, fontSize: 12, lineHeight: 19, textAlign: 'center', paddingVertical: 8 },
});
