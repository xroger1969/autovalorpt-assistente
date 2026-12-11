import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewProps } from 'react-native-webview';
import * as WebBrowser from 'expo-web-browser';
import { Button, colors, IconButton } from './ui';
import { LIVE_CHAT_URL, isOfficialChatLink, liveChatNavigationAction } from './live-chat';

export function LiveChatSheet({ onClose, onOpenBrowser }: { onClose: () => void; onOpenBrowser: () => void }) {
  const [failed, setFailed] = useState(false);
  const browserOpen = useRef(false);
  const windowPromptOpen = useRef(false);
  const openOfficialLink = async (url: string) => {
    if (browserOpen.current || !isOfficialChatLink(url)) return;
    browserOpen.current = true;
    try { await WebBrowser.openBrowserAsync(url); }
    catch { Alert.alert('Não foi possível abrir a ligação', 'Tenta novamente. A conversa continua disponível.'); }
    finally { browserOpen.current = false; }
  };

  // WebView's new-window event has no user-gesture metadata, on either
  // platform. Require a native action instead of trusting page scripts.
  const requestOfficialWindow = (url: string) => {
    if (liveChatNavigationAction({ url, newWindow: true }) !== 'confirm-external' ||
      browserOpen.current || windowPromptOpen.current) return;
    windowPromptOpen.current = true;
    const dismiss = () => { windowPromptOpen.current = false; };
    Alert.alert('Abrir ligação EletriGO?', 'Podes voltar ao chat depois de consultar a página.', [
      { text: 'Continuar no chat', style: 'cancel', onPress: dismiss },
      { text: 'Abrir página', onPress: () => { dismiss(); void openOfficialLink(url); } },
    ], { cancelable: true, onDismiss: dismiss });
  };
  const windowProps: Pick<WebViewProps, 'onOpenWindow'> = {
    onOpenWindow: event => requestOfficialWindow(event.nativeEvent.targetUrl),
  };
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
              {...windowProps}
              style={s.web}
              source={{ uri: LIVE_CHAT_URL }}
              javaScriptEnabled
              javaScriptCanOpenWindowsAutomatically={false}
              domStorageEnabled
              startInLoadingState
              originWhitelist={['*']}
              onShouldStartLoadWithRequest={request => {
                const action = liveChatNavigationAction(request);
                if (action === 'open-external') void openOfficialLink(request.url);
                return action === 'allow';
              }}
              allowFileAccess={false}
              allowFileAccessFromFileURLs={false}
              allowUniversalAccessFromFileURLs={false}
              mixedContentMode="never"
              setSupportMultipleWindows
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
