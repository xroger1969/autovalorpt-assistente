import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewProps } from 'react-native-webview';
import * as WebBrowser from 'expo-web-browser';
import { Button, colors, IconButton } from './ui';
import type { Vehicle } from './catalogue';
import {
  LIVE_CHAT_BASE_URL, LIVE_CHAT_URL, createLiveChatDocument, isOfficialChatLink,
  liveChatContextScript, liveChatNavigationAction, publicChatContext, readLiveChatStatus,
} from './live-chat';

export type LiveChatSheetProps = {
  vehicle?: Vehicle | null;
  onClose: () => void;
  onOpenBrowser: () => void;
  /** Reuse a vehicle sheet's Modal instead of presenting two native Modals. */
  embedded?: boolean;
};

export function LiveChatSheet({ vehicle, onClose, onOpenBrowser, embedded = false }: LiveChatSheetProps) {
  const context = publicChatContext(vehicle);
  const contextScript = liveChatContextScript(context);
  const latestContextScript = useRef(contextScript);
  latestContextScript.current = contextScript;
  const webView = useRef<WebView<unknown>>(null);
  const initialDocument = useRef(true);
  // Changing the selected vehicle must not navigate/reload an active chat.
  // Only an explicit retry replaces this document and its WebView instance.
  const [source, setSource] = useState(() => ({ html: createLiveChatDocument(context), baseUrl: LIVE_CHAT_BASE_URL }));
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [contextUnavailable, setContextUnavailable] = useState(false);
  const browserOpen = useRef(false);
  const windowPromptOpen = useRef(false);

  useEffect(() => { webView.current?.injectJavaScript(contextScript); }, [contextScript]);

  const retry = () => {
    initialDocument.current = true;
    setStatus('loading');
    setContextUnavailable(false);
    setSource({ html: createLiveChatDocument(context), baseUrl: LIVE_CHAT_BASE_URL });
    setAttempt(value => value + 1);
  };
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
  const content = (
      <SafeAreaProvider>
        <SafeAreaView style={s.root} edges={['top', 'left', 'right', 'bottom']}>
          <View style={s.header}>
            <View style={s.titleBlock}>
              <Text accessibilityRole="header" style={s.title}>Chat em direto</Text>
              <Text style={s.subtitle}>EletriGO · Apoio ao cliente</Text>
            </View>
            <IconButton name="close" label={embedded ? 'Voltar à viatura' : 'Fechar chat'} light onPress={onClose} />
          </View>
          {context && <View style={s.context}>
            <Text style={s.contextTitle} numberOfLines={2}>{context.title}</Text>
            <Text style={s.contextSeller}>{context.kind} · {context.advertiser}</Text>
            <Text style={s.contextHelp}>Apoio da equipa EletriGO sobre este anúncio. Os contactos do anunciante estão na ficha da viatura.</Text>
          </View>}
          <Text style={s.notice}>Serviço de chat Tawk.to. Não envies documentos de identificação ou dados bancários por aqui.</Text>
          <Pressable accessibilityRole="link" accessibilityLabel="Abrir o chat no navegador" onPress={onOpenBrowser} style={s.browserLink}>
            <Text style={s.browserLinkText}>Abrir o chat no navegador</Text>
          </Pressable>
          <Text style={s.browserHelp}>{context
            ? 'No navegador, indica a viatura na mensagem. O contexto não é transferido automaticamente.'
            : 'O navegador usa a sua própria sessão de chat.'}</Text>
          {contextUnavailable && <Text accessibilityRole="alert" style={s.contextWarning}>{context
            ? 'Não foi possível associar o contexto ao chat. Indica a viatura na mensagem.'
            : 'Não foi possível atualizar o contexto de apoio. Podes continuar a falar com a equipa EletriGO.'}</Text>}
          <View style={s.webFrame}>
            <WebView<unknown>
              ref={webView}
              key={attempt}
              {...windowProps}
              style={s.web}
              source={source}
              javaScriptEnabled
              javaScriptCanOpenWindowsAutomatically={false}
              domStorageEnabled
              originWhitelist={['*']}
              onShouldStartLoadWithRequest={request => {
                const action = liveChatNavigationAction(request, initialDocument.current);
                if (action === 'allow' && request.url === LIVE_CHAT_BASE_URL) initialDocument.current = false;
                if (action === 'open-external') void openOfficialLink(request.url);
                return action === 'allow';
              }}
              onMessage={event => {
                const next = readLiveChatStatus(event.nativeEvent.data, event.nativeEvent.url);
                if (next === 'boot' || next === 'ready') {
                  initialDocument.current = false;
                  webView.current?.injectJavaScript(latestContextScript.current);
                }
                if (next === 'ready') setStatus('ready');
                if (next === 'unavailable') setStatus('unavailable');
                if (next === 'context-unavailable') setContextUnavailable(true);
                if (next === 'context-synced') setContextUnavailable(false);
              }}
              onLoadEnd={() => webView.current?.injectJavaScript(latestContextScript.current)}
              allowFileAccess={false}
              allowFileAccessFromFileURLs={false}
              allowUniversalAccessFromFileURLs={false}
              mixedContentMode="never"
              setSupportMultipleWindows
              onError={() => setStatus('unavailable')}
              onContentProcessDidTerminate={() => setStatus('unavailable')}
              onHttpError={event => {
                if ([LIVE_CHAT_URL, LIVE_CHAT_BASE_URL].includes(event.nativeEvent.url)) setStatus('unavailable');
              }}
            />
            {status === 'loading' && <View pointerEvents="none" style={s.loading}>
              <ActivityIndicator size="large" color={colors.accent} />
              <Text style={s.help}>A abrir o chat…</Text>
            </View>}
            {status === 'unavailable' && <View style={s.center}>
              <Text accessibilityRole="alert" style={s.error}>Não foi possível abrir o chat.</Text>
              <Text style={s.help}>Confirma a ligação à Internet e tenta novamente. Os outros contactos continuam disponíveis na app.</Text>
              <Button title="Tentar novamente" icon="refresh-outline" onPress={retry} />
              <Button title="Voltar à EletriGO" variant="secondary" onPress={onClose} />
            </View>}
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
  );
  return embedded ? content : <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>{content}</Modal>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.navy },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12, gap: 12 },
  titleBlock: { flex: 1 },
  title: { color: colors.white, fontSize: 22, fontWeight: '800' },
  subtitle: { color: colors.shellText, fontSize: 13 },
  context: { backgroundColor: colors.paper, paddingHorizontal: 16, paddingTop: 12, gap: 4 },
  contextTitle: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  contextSeller: { color: colors.tealInk, fontSize: 13, fontWeight: '600' },
  contextHelp: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  notice: { backgroundColor: colors.paper, color: colors.ink, fontSize: 13, paddingHorizontal: 16, paddingVertical: 12 },
  browserLink: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: colors.paper },
  browserLinkText: { color: colors.tealInk, fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' },
  browserHelp: { backgroundColor: colors.paper, color: colors.muted, fontSize: 12, lineHeight: 17, paddingHorizontal: 16, paddingBottom: 10 },
  contextWarning: { backgroundColor: colors.paper, color: colors.ink, fontSize: 13, lineHeight: 18, paddingHorizontal: 16, paddingBottom: 10 },
  webFrame: { flex: 1 },
  web: { flex: 1, backgroundColor: colors.white },
  center: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, justifyContent: 'center', padding: 24, gap: 14, backgroundColor: colors.white },
  loading: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: colors.white },
  error: { fontSize: 20, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  help: { fontSize: 14, color: colors.muted, textAlign: 'center' },
});
