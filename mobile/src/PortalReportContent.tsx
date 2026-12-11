import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { Button, colors, IconButton, Notice } from './ui';
import { portalListingUrl } from './portal';
import { isOfficialPortalUrl, reportNavigationAction, revealPortalReportScript, safeReportExternalUrl } from './portal-report';

/** Uses the existing vehicle Modal; it never creates another native Modal. */
export function PortalReportContent({ id, onClose, open }: { id: string; onClose: () => void; open: (url: string) => void }) {
  const uri = portalListingUrl(id);
  const [failed, setFailed] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const promptOpen = useRef(false);
  const confirmExternal = (url: string) => {
    if (promptOpen.current || !safeReportExternalUrl(url)) return;
    promptOpen.current = true;
    const dismiss = () => { promptOpen.current = false; };
    Alert.alert('Abrir ligação?', url.startsWith('tel:') ? 'Abre a aplicação de chamadas.' : 'Abre ' + new URL(url).hostname + '. Podes regressar ao formulário depois.', [
      { text: 'Continuar aqui', style: 'cancel', onPress: dismiss },
      { text: 'Abrir', onPress: () => { dismiss(); open(url); } },
    ], { cancelable: true, onDismiss: dismiss });
  };
  return <SafeAreaProvider><SafeAreaView style={s.root} edges={['top', 'left', 'right', 'bottom']}>
    <View style={s.header}><Text accessibilityRole="header" style={s.title}>Comunicar um problema</Text>
      <IconButton name="close" label="Voltar à viatura" onPress={onClose} /></View>
    {unavailable && <Notice warning message="Não foi possível localizar automaticamente o formulário. Podes consultar a ficha abaixo ou abrir o site." />}
    {failed ? <View style={s.error}><Text style={s.help}>Não foi possível abrir o formulário oficial. Confirma a ligação e tenta novamente.</Text>
      <Button title="Tentar novamente" onPress={() => { setFailed(false); setUnavailable(false); setAttempt(value => value + 1); }} />
    </View> : <WebView key={`${id}:${attempt}`} source={{ uri }} style={s.web}
      javaScriptEnabled domStorageEnabled startInLoadingState
      javaScriptCanOpenWindowsAutomatically={false} setSupportMultipleWindows
      originWhitelist={['*']} mixedContentMode="never" allowFileAccess={false}
      allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
      injectedJavaScript={revealPortalReportScript(id)}
      onShouldStartLoadWithRequest={request => {
        const action = reportNavigationAction(request);
        if (action === 'confirm-external') confirmExternal(request.url);
        return action === 'allow';
      }}
      onOpenWindow={event => {
        const url = event.nativeEvent.targetUrl;
        if (reportNavigationAction({ url, newWindow: true }) === 'confirm-external') confirmExternal(url);
      }}
      onMessage={event => {
        if (!isOfficialPortalUrl(event.nativeEvent.url)) return;
        try {
          const value = JSON.parse(event.nativeEvent.data);
          if (value.kind === 'portal-report' && value.id === id && ['ready', 'unavailable'].includes(value.state)) setUnavailable(value.state === 'unavailable');
        } catch { /* Ignore unrelated page messages. */ }
      }}
      onError={() => setFailed(true)} onContentProcessDidTerminate={() => setFailed(true)}
      onHttpError={event => { if (event.nativeEvent.url === uri) setFailed(true); }}
      renderLoading={() => <View style={s.loading}><ActivityIndicator size="large" color={colors.accent} /><Text style={s.help}>A abrir o formulário do EletriGO…</Text></View>} />}
    <View style={s.footer}><Button title="Abrir ficha no navegador" icon="open-outline" variant="secondary" onPress={() => open(uri + '#report-reason')} /></View>
  </SafeAreaView></SafeAreaProvider>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.paper },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 12, gap: 12 },
  title: { flex: 1, color: colors.ink, fontSize: 20, fontWeight: '700' },
  web: { flex: 1, backgroundColor: colors.white },
  error: { flex: 1, justifyContent: 'center', padding: 24, gap: 16 },
  help: { color: colors.muted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  footer: { padding: 12 },
  loading: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', gap: 12 },
});
