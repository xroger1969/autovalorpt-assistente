import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { Button, colors, IconButton } from './ui';
import { LIVE_CHAT_URL, isLiveChatNavigationAllowed } from './live-chat';

export function LiveChatSheet({ onClose, onOpenBrowser }: { onClose: () => void; onOpenBrowser: () => void }) {
  const [failed, setFailed] = useState(false);
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaProvider>
        <SafeAreaView style={s.root} edges={['top', 'left', 'right', 'bottom']}>
          <View style={s.header}>
            <View style={s.titleBlock}>
              <Text accessibilityRole="header" style={s.title}>Chat em direto</Text>
              <Text style={s.subtitle}>EletriGO · Apoio ao cliente</Text>
            </View>
            <IconButton name="close" label="Fechar chat" light onPress={onClose} />
          </View>
          <Text style={s.notice}>Serviço de chat Tawk.to. Não envies documentos de identificação ou dados bancários por aqui.</Text>
          <Pressable accessibilityRole="link" accessibilityLabel="Abrir o chat no navegador" onPress={onOpenBrowser} style={s.browserLink}>
            <Text style={s.browserLinkText}>Abrir o chat no navegador</Text>
          </Pressable>
          {failed ? (
            <View style={s.center}>
              <Text accessibilityRole="alert" style={s.error}>Não foi possível abrir o chat.</Text>
              <Text style={s.help}>Confirma a ligação à Internet e tenta novamente. Os outros contactos continuam disponíveis na app.</Text>
              <Button title="Tentar novamente" icon="refresh-outline" onPress={() => setFailed(false)} />
              <Button title="Voltar à EletriGO" variant="secondary" onPress={onClose} />
            </View>
          ) : (
            <WebView
              style={s.web}
              source={{ uri: LIVE_CHAT_URL }}
              javaScriptEnabled
              domStorageEnabled
              startInLoadingState
              originWhitelist={['*']}
              onShouldStartLoadWithRequest={request => isLiveChatNavigationAllowed(request.url)}
              allowFileAccess={false}
              allowFileAccessFromFileURLs={false}
              allowUniversalAccessFromFileURLs={false}
              mixedContentMode="never"
              setSupportMultipleWindows={false}
              onError={() => setFailed(true)}
              onContentProcessDidTerminate={() => setFailed(true)}
              onHttpError={event => {
                if (event.nativeEvent.url === LIVE_CHAT_URL) setFailed(true);
              }}
              renderLoading={() => (
                <View style={s.loading}>
                  <ActivityIndicator size="large" color={colors.accent} />
                  <Text style={s.help}>A abrir o chat…</Text>
                </View>
              )}
            />
          )}
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.navy },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12, gap: 12 },
  titleBlock: { flex: 1 },
  title: { color: colors.white, fontSize: 22, fontWeight: '800' },
  subtitle: { color: colors.shellText, fontSize: 13 },
  notice: { backgroundColor: colors.paper, color: colors.ink, fontSize: 13, paddingHorizontal: 16, paddingVertical: 12 },
  browserLink: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: colors.paper },
  browserLinkText: { color: colors.tealInk, fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' },
  web: { flex: 1, backgroundColor: colors.white },
  center: { flex: 1, justifyContent: 'center', padding: 24, gap: 14, backgroundColor: colors.white },
  loading: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: colors.white },
  error: { fontSize: 20, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  help: { fontSize: 14, color: colors.muted, textAlign: 'center' },
});
