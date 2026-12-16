import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Icon, colors, type IconName } from './ui';
import {
  ACCOUNT_AREAS, buyerToolsForPlatform, PORTAL_ACCESS_INTRO, PUBLIC_MORE_MENU,
  type PortalMenuDestination,
} from './portal-menu';

type OpenPortal = (url: string, external?: boolean) => void;

function MenuRow({ id, title, icon, onPress, last = false, secondary = false }: {
  id: string; title: string; icon: IconName; onPress: () => void; last?: boolean; secondary?: boolean;
}) {
  return <Pressable testID={id} accessibilityRole="button" accessibilityLabel={title} onPress={onPress}
    style={({ pressed }) => [s.row, !last && s.rowDivider, pressed && s.pressed]}>
    <Icon name={icon} color={colors.tealInk} />
    <Text style={[s.rowTitle, secondary && s.secondaryTitle]}>{title}</Text>
    <Icon name="chevron-forward" size={18} color={colors.muted} />
  </Pressable>;
}

export function MoreMenu({ onDestination, onSaved, onSupport, onCommunity }: {
  onDestination: (destination: PortalMenuDestination) => void;
  onSaved: () => void;
  onSupport: () => void;
  onCommunity?: () => void;
}) {
  return <View style={s.stack}>
    <View style={s.menu}>
      {PUBLIC_MORE_MENU.map((item, index) => <MenuRow key={item.id} id={'more-' + item.id}
        title={item.title} icon={item.icon} onPress={() => onDestination(item.id)}
        last={index === PUBLIC_MORE_MENU.length - 1} />)}
    </View>
    <View style={s.menu}>
      <MenuRow id="more-saved" title="Favoritos e pesquisas" icon="heart-outline" onPress={onSaved} secondary />
      <MenuRow id="more-support" title="Ajuda e informação" icon="help-circle-outline" onPress={onSupport} secondary last={!onCommunity} />
      {onCommunity && <MenuRow id="more-community" title="Conhece a EletriGO" icon="play-circle-outline" onPress={onCommunity} secondary last />}
    </View>
  </View>;
}

function PortalAction({ id, label, onPress, secondary = false }: {
  id: string; label: string; onPress: () => void; secondary?: boolean;
}) {
  // Keep the shared native Button and give automation its exact touch frame.
  return <View testID={id} collapsable={false}>
    <Button title={label} onPress={onPress} variant={secondary ? 'secondary' : 'primary'} />
  </View>;
}

export function PortalAccess({ open }: { open: OpenPortal }) {
  return <View style={s.stack}>
    <Text style={s.intro}>{PORTAL_ACCESS_INTRO}</Text>
    {ACCOUNT_AREAS.map(area => <View key={area.id} testID={'account-area-' + area.id} collapsable={false} style={s.card}>
      <View style={s.cardHeading}>
        <View style={s.iconFrame}><Icon name={area.icon} size={25} color={colors.tealInk} /></View>
        <View style={s.flex}>
          <Text style={s.eyebrow}>{area.eyebrow}</Text>
          <Text accessibilityRole="header" style={s.cardTitle}>{area.title}</Text>
        </View>
      </View>
      <Text style={s.description}>{area.description}</Text>
      <PortalAction id={'account-' + area.id + '-enter'} label={area.actionLabel} onPress={() => open(area.url)} />
      {area.registration && <PortalAction id={'account-' + area.id + '-register'}
        label={area.registration.label} onPress={() => open(area.registration!.url)} secondary />}
    </View>)}
  </View>;
}

export function BuyerTools({ open }: { open: OpenPortal }) {
  return <View style={s.stack}>
    {buyerToolsForPlatform(Platform.OS).map(tool => <Pressable key={tool.id} testID={'buyer-tool-' + tool.id}
      accessibilityRole="link" accessibilityLabel={tool.title} accessibilityHint={tool.description}
      onPress={() => open(tool.url, tool.external)} style={({ pressed }) => [s.card, s.toolCard, pressed && s.pressed]}>
      <View style={s.iconFrame}><Icon name={tool.icon} size={25} color={colors.tealInk} /></View>
      <View style={[s.flex, s.toolCopy]}>
        <Text style={s.cardTitle}>{tool.title}</Text>
        <Text style={s.description}>{tool.description}</Text>
      </View>
      <Icon name="open-outline" size={18} color={colors.muted} />
    </Pressable>)}
  </View>;
}

const s = StyleSheet.create({
  stack: { gap: 16 },
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
  menu: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 18, overflow: 'hidden' },
  row: { minHeight: 60, paddingHorizontal: 16, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  rowTitle: { flex: 1, color: colors.ink, fontSize: 17, fontWeight: '700' },
  secondaryTitle: { fontSize: 15, fontWeight: '600', color: colors.muted },
  intro: { fontSize: 16, lineHeight: 24, color: colors.muted },
  card: { padding: 18, gap: 12, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 18 },
  cardHeading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconFrame: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paper },
  eyebrow: { color: colors.tealInk, fontSize: 12, fontWeight: '700', marginBottom: 4 },
  cardTitle: { color: colors.ink, fontSize: 18, lineHeight: 24, fontWeight: '700' },
  description: { color: colors.muted, fontSize: 15, lineHeight: 23 },
  toolCard: { flexDirection: 'row', alignItems: 'center' },
  toolCopy: { gap: 6 },
});
