import React from 'react';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';
import { APP_STORE_URL } from './app-store-update';
import { Button, colors } from './ui';

async function openAppStore() {
  try { await Linking.openURL(APP_STORE_URL); }
  catch { Alert.alert('Não foi possível abrir a App Store', 'Tenta novamente mais tarde.'); }
}

export function AppUpdateNotice({ version, onDismiss }: { version: string; onDismiss: () => void }) {
  return <View style={s.notice}>
    <Text style={s.title} accessibilityRole="header">Nova versão disponível</Text>
    <Text style={s.copy}>A EletriGO {version} já está na App Store.</Text>
    <View style={s.actions}>
      <Button title="Atualizar" onPress={() => void openAppStore()} />
      <Button title="Agora não" variant="secondary" onPress={onDismiss} />
    </View>
  </View>;
}

const s = StyleSheet.create({
  notice: { backgroundColor: colors.white, borderColor: colors.line, borderWidth: 1, borderRadius: 16, padding: 14, gap: 6 },
  title: { color: colors.ink, fontWeight: '700', fontSize: 16 },
  copy: { color: colors.muted, fontSize: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
});
