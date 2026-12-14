import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, FlatList, Keyboard, Linking, Modal, Platform, Pressable, RefreshControl,
  ScrollView, Share, Switch, StyleSheet, Text, TextInput, View, useWindowDimensions,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import * as WebBrowser from 'expo-web-browser';
import Constants from 'expo-constants';
import { nativeApplicationVersion } from 'expo-application';
import { useCatalogue } from './src/useCatalogue';
import { usePreferences } from './src/storage';
import {useCloudGuardados} from './src/useCloudGuardados';
import { useDisplayedDataRefresh } from './src/useDisplayedDataRefresh';
import {CloudAccountPanel} from './src/CloudAccountPanel';
import {sharedQuery} from './src/cloud-guardados';
import { useSavedSearches } from './src/useSavedSearches';
import { sanitizeSearch, savedSearchKey, savedSearchTitle, savedSearchIntervalError, type SavedSearch } from './src/saved-searches';
import { filterSmartVehicles, parseSmartSearch, smartCriteriaLabel } from './src/smart-search';
import { ADVERTISE_URL } from './src/links';
import { PORTAL_URLS, PORTAL_ACCOUNT_ROUTES, portalCatalogueUrl, portalListingUrl, portalNoticeUrl, portalSortSupported } from './src/portal';
import { PORTAL_ACCESS_TITLE, type PortalMenuDestination } from './src/portal-menu';
import { MoreMenu, PortalAccess, BuyerTools } from './src/MorePortalPages';
import { CommunityPanel } from './src/CommunityPanel';
import { COMMUNITY_RESOURCES } from './src/community-links';
import { HelpContent } from './src/HelpContent';
import { PortalReportContent } from './src/PortalReportContent';
import { favoriteSummary } from './src/favorite-management';
import {
  formatMileage, formatPrice, vehicleFuelCategory, FUEL_LABELS, incomingVehicleId,
  whatsappUrl, vehicleShareMessage, vehicleShareUrl, WHATSAPP_NUMBER, listingContactUrl, sellerLabel, findVehicle, isFavorite,
  SELLER_LABELS, TECHNICAL_FILTER_LABELS, type TechnicalFilter, type SellerFilter, type CatalogueFuelFilter, type SortOrder, type Vehicle,
} from './src/catalogue';
import { BrandMark, Button, Chip, colors, EmptyState, Icon, IconButton, Notice, VehicleImage, type IconName } from './src/ui';
import { VehicleGallery } from './src/VehicleGallery';
import { useStockAlerts } from './src/useStockAlerts';
import { favoriteAlertTypes } from './src/stock-alerts';
import { advertisedTechnicalData, technicalSourceNote, TECHNICAL_EXPLANATION, MISSING_TECHNICAL_EXPLANATION } from './src/technical';
import { modelsForBrand, filtersAfterBrandChange } from './src/model-choices';
import guides from './assets/guias.json';
import { financeListingUrl, type QuickTerm } from './src/quick-finance';
import { QuickFinance } from './src/QuickFinance';
import { PRICE_NOTE_FALLBACK } from './src/price-notes';
// Price notes are delivered by the same validated marketplace catalogue.
import { useAppStoreUpdate } from './src/useAppStoreUpdate';
import { AppUpdateNotice } from './src/AppUpdateNotice';
import { LiveChatSheet } from './src/LiveChatSheet';
import { VehicleDetailPages } from './src/VehicleDetailPages';
import { LIVE_CHAT_URL } from './src/live-chat';

void SplashScreen.preventAutoHideAsync().catch(() => {});
const APP_BUILD = Platform.OS === 'ios'
  ? Constants.platform?.ios?.buildNumber
  : Constants.platform?.android?.versionCode;
const APP_VERSION = `${Constants.expoConfig?.version ?? '1.0.0'}${APP_BUILD != null ? ` (${APP_BUILD})` : ''}`;
type Tab = 'stock' | 'favorites' | 'compare' | 'contact';
type MorePage = 'menu' | 'access' | 'tools' | 'saved' | 'shared' | 'alerts' | 'guides' | 'support' | 'help' | 'community';
const MORE_TITLES: Record<MorePage, string> = {
  menu: 'Mais', access: PORTAL_ACCESS_TITLE, tools: 'Ferramentas', saved: 'Favoritos e pesquisas', community: 'Conhece a EletriGO',
  shared: 'Favoritos e pesquisas da conta', alerts: 'Alertas de stock', guides: 'Guias guardados neste dispositivo (offline)', support: 'Ajuda e informação', help: 'Ajuda e suporte',
};
const MORE_PARENTS: Partial<Record<MorePage, MorePage>> = { access: 'menu', tools: 'menu', saved: 'menu', shared: 'saved', alerts: 'saved', guides: 'support', support: 'menu', help: 'support', community: 'menu' };
const TABS: { id: Tab | 'advertise'; label: string; icon: IconName; selectedIcon: IconName }[] = [
  { id: 'stock', label: 'Viaturas', icon: 'car-outline', selectedIcon: 'car' },
  { id: 'favorites', label: 'Favoritos', icon: 'heart-outline', selectedIcon: 'heart' },
  { id: 'compare', label: 'Comparar', icon: 'swap-horizontal-outline', selectedIcon: 'swap-horizontal' },
  { id: 'advertise', label: 'Anunciar', icon: 'add-circle-outline', selectedIcon: 'add-circle' },
  { id: 'contact', label: 'Mais', icon: 'grid-outline', selectedIcon: 'grid' },
];
// Temporarily suspended at the operator's request; preserve the original component and calculation.
const FINANCE_ENABLED = false;
const SORTS: { id: SortOrder; label: string }[] = [
  { id: 'portal', label: 'Elétricos primeiro · ordem do portal' },
  { id: 'range-desc', label: 'Maior autonomia WLTP' },
  { id: 'battery-desc', label: 'Maior bateria' },
  { id: 'price-asc', label: 'Preço: menor primeiro' }, { id: 'price-desc', label: 'Preço: maior primeiro' },
  { id: 'year-desc', label: 'Mais recentes' }, { id: 'mileage-asc', label: 'Menos quilómetros' },
];
const PRICES = [15000, 20000, 25000, 30000, 40000];
const EXTRA_FILTER_KEYS = ['model', 'minPrice', 'minYear', 'maxYear', 'maxMileage', 'fuelDetail', 'location', 'minRange', 'minBattery', 'technical'] as const;
type ExtraSearch = Pick<SavedSearch, typeof EXTRA_FILTER_KEYS[number]>;
const activeExtraValue = (value: unknown) => value !== undefined && value !== null && value !== '' && value !== 'all';
function extraSearch(search: SavedSearch): ExtraSearch {
  return Object.fromEntries(EXTRA_FILTER_KEYS.filter(key => activeExtraValue(search[key])).map(key => [key, search[key]])) as ExtraSearch;
}
function extraFilterTitle(key: keyof ExtraSearch, value: NonNullable<ExtraSearch[keyof ExtraSearch]>): string {
  if (key === 'technical') return TECHNICAL_FILTER_LABELS[value as TechnicalFilter];
  if (key === 'minPrice') return 'Desde ' + formatPrice(Number(value));
  if (key === 'minYear') return 'Ano desde ' + value;
  if (key === 'maxYear') return 'Ano até ' + value;
  if (key === 'maxMileage') return 'Até ' + Number(value).toLocaleString('pt-PT') + ' km';
  if (key === 'minRange') return 'Autonomia desde ' + value + ' km';
  if (key === 'minBattery') return 'Bateria desde ' + value + ' kWh';
  return String(value);
}

async function openExternal(url: string) {
  try { await Linking.openURL(url); }
  catch { Alert.alert('Não foi possível abrir', 'Tenta novamente ou consulta o contacto na ficha oficial.'); }
}
async function openFinancePortal(url:string) {
  try { await WebBrowser.openBrowserAsync(url); }
  catch { await openExternal(url); }
}
async function openAdvertiserPortal() {
  try { await WebBrowser.openBrowserAsync(ADVERTISE_URL); }
  catch { await openExternal(ADVERTISE_URL); }
}
async function shareVehicle(vehicle: Vehicle) {
  try {
    await Share.share(Platform.OS === 'ios'
      ? { message: vehicleShareMessage(vehicle), url: vehicleShareUrl(vehicle), title: vehicle.title }
      : { message: vehicleShareMessage(vehicle), title: vehicle.title });
  } catch { Alert.alert('Partilha indisponível', 'Tenta partilhar esta viatura novamente.'); }
}
function dateLabel(value?: string | null) {
  if (!value) return 'A confirmar o stock';
  return new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' }).format(new Date(value));
}
export default function App() {
  const [fontsLoaded, fontError] = useFonts(Ionicons.font);
  useEffect(() => { if (fontsLoaded || fontError) void SplashScreen.hideAsync(); }, [fontsLoaded, fontError]);
  if (!fontsLoaded && !fontError) return null;
  return <SafeAreaProvider><CatalogueApp /></SafeAreaProvider>;
}

function CatalogueApp() {
  const catalogue = useCatalogue();
  const priceNotes = useMemo(()=>new Map((catalogue.snapshot?.items??[]).map(v=>[v.id,v.priceNote??null])),[catalogue.snapshot]);
  const update = useAppStoreUpdate(!catalogue.isLoading, nativeApplicationVersion);
  const preferences = usePreferences();
  const savedSearches = useSavedSearches();
  const cloud=useCloudGuardados();
  const displayedData = useDisplayedDataRefresh(catalogue.refresh, cloud.selection ? cloud.refresh : undefined);
  // Match the portal: catalogue hearts are local, account guardados are explicit.
  const favoriteIds=preferences.favorites;
  const favoriteReady=preferences.isReady;
  const toggleFavorite=(item:Vehicle)=>preferences.toggleFavorite(item.id,item.aliases);
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<Vehicle>>(null);
  const [tab, setTab] = useState<Tab>('stock');
  const [morePage, setMorePage] = useState<MorePage>('menu');
  const alerts = useStockAlerts(preferences.isReady && savedSearches.isReady && !catalogue.isStale && !catalogue.error
    ? catalogue.snapshot : null, preferences.favorites, savedSearches.items);
  const cloudUnread=cloud.selection?.searches.reduce((n,s)=>n+s.unread.length,0)??0;
  const unread = alerts.state.events.filter(e => e.unread).length+alerts.searchUnreadCount+cloudUnread;
  const [months, setMonths] = useState<QuickTerm>(84);
  const [query, setQuery] = useState('');
  const [fuel, setFuel] = useState<CatalogueFuelFilter>('all');
  const [brand, setBrand] = useState('all');
  const [seller,setSeller]=useState<SellerFilter>('all');
  const [extraFilters, setExtraFilters] = useState<ExtraSearch>({});
  const [maxPrice, setMaxPrice] = useState<number | null>(null);
  const [sort, setSort] = useState<SortOrder>('portal');
  const [filtersVisible, setFiltersVisible] = useState(false);
  const [savedVisible, setSavedVisible] = useState(false);
  const pendingSavedVehicle = useRef<string | null>(null);
  const [chatVisible, setChatVisible] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailPage, setDetailPage] = useState<'vehicle' | 'chat' | 'report'>('vehicle');
  const [toast, setToast] = useState<string | null>(null);
  const items = catalogue.snapshot?.items ?? [];
  const catalogueConfirmed = Boolean(catalogue.snapshot && !catalogue.isStale && !catalogue.error && !catalogue.isLoading && !catalogue.isPartial);
  const favoriteCounts = favoriteSummary(favoriteIds, items, catalogueConfirmed);
  const availableWidth = width - insets.left - insets.right;
  const columns = fontScale > 1.35 ? 1 : availableWidth >= 1024 ? 3 : availableWidth >= 650 ? 2 : 1;
  const contentWidth = Math.min(availableWidth, 1180);
  const cardWidth = (contentWidth - 40 - (columns - 1) * 16) / columns;
  const selected = findVehicle(items,selectedId);
  const selectedPriceNote = selected ? priceNotes.get(selected.id) : undefined;
  useEffect(() => { setMonths(84); setDetailPage('vehicle'); }, [selectedId]);
  const favorites = useMemo(() => items.filter(item => isFavorite(item,favoriteIds)), [items, favoriteIds]);
  const comparison = [...new Map(preferences.comparisonIds.map(id => findVehicle(items,id)).filter((item): item is Vehicle => Boolean(item)).map(item=>[item.id,item])).values()];
  const brands = [...new Set(items.map(item => item.brand))].sort((a, b) => a.localeCompare(b, 'pt-PT'));
  const models = modelsForBrand(items, brand);
  const locations = [...new Set(items.map(item => item.location ?? '').filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-PT'));
  const fuelDetails = [...new Set(items.map(item => item.fuel).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-PT'));
  const filtered = useMemo(() => filterSmartVehicles(items, {
    ...extraFilters, query, fuel, brand, seller, maxPrice, sort, favoritesOnly: tab === 'favorites', favoriteIds,
  }), [items, query, fuel, brand, seller, maxPrice, sort, tab, favoriteIds, extraFilters]);
  const activeExtraKeys = EXTRA_FILTER_KEYS.filter(key => activeExtraValue(extraFilters[key]));
  const hasFilters = query.length > 0 || fuel !== 'all' || brand !== 'all' || maxPrice !== null || seller!=='all' || activeExtraKeys.length > 0;
  const advancedFilterCount = Number(brand !== 'all') + Number(maxPrice !== null) + Number(seller!=='all') + activeExtraKeys.length;
  const smartCriteria = useMemo(() => parseSmartSearch(query), [query]);
  const smartLabel = smartCriteriaLabel(smartCriteria, formatPrice);
  const currentSearch: SavedSearch = { ...extraFilters, query, fuel, brand, maxPrice, ...(seller!=='all'?{seller}:{}), ...(tab === 'favorites' ? { favoritesOnly: true } : {}), sort };
  function setExtraFilter<K extends keyof ExtraSearch>(key: K, value: ExtraSearch[K]) {
    setExtraFilters(current => ({ ...current, [key]: value }));
  }
  function chooseBrand(value: string) {
    setExtraFilters(current => filtersAfterBrandChange(current, brand, value));
    setBrand(value);
  }
  function openCurrentPortalSearch() {
    try {
      const url = portalCatalogueUrl(currentSearch);
      const open = () => void openFinancePortal(url);
      if (portalSortSupported(sort)) open();
      else Alert.alert('Ordenação no site', 'O site apresenta esta pesquisa com os elétricos primeiro. A ordenação escolhida na app mantém-se quando regressares.', [
        { text: 'Cancelar', style: 'cancel' }, { text: 'Abrir pesquisa', onPress: open },
      ]);
    } catch (error) {
      Alert.alert('Revê os filtros', error instanceof Error ? error.message : 'Confirma os critérios da pesquisa antes de abrir o site.');
    }
  }
  function showFilteredVehicles() {
    if (!sanitizeSearch(currentSearch, true)) {
      Alert.alert('Revê os filtros', 'Indica preços entre 0 e 10 000 000 € e anos completos entre 1886 e 2100. Podes deixar os campos vazios para pesquisar sem limite.');
      return;
    }
    Keyboard.dismiss(); setFiltersVisible(false);
  }
  const alreadySaved = savedSearches.items.some(search => savedSearchKey(search) === savedSearchKey({ ...currentSearch, query: query.trim() }));

  useEffect(() => {
    void Linking.getInitialURL().then(url => { const id = incomingVehicleId(url); if (id) setSelectedId(id); }).catch(() => {});
    const subscription = Linking.addEventListener('url', ({ url }) => { const id = incomingVehicleId(url); if (id) setSelectedId(id); });
    return () => subscription.remove();
  }, []);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(null), 3500); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => {
    // Retired cars must not occupy invisible comparison slots. Only prune after
    // a confirmed live read; an offline copy must not change the selection.
    if (!catalogue.snapshot || catalogue.isStale || !preferences.isReady) return;
    const currentIds = new Set(catalogue.snapshot.items.flatMap(item => [item.id,...item.aliases||[]]));
    for (const id of preferences.comparisonIds) if (!currentIds.has(id)) preferences.toggleComparison(id);
  }, [catalogue.snapshot, catalogue.isStale, preferences.isReady, preferences.comparisonIds, preferences.toggleComparison]);
  const resetFilters = useCallback(() => { setQuery(''); setFuel('all'); setBrand('all'); setSeller('all'); setMaxPrice(null); setExtraFilters({}); }, []);
  const changeTab = (next: Tab) => { listRef.current?.scrollToOffset({ offset: 0, animated: false }); setTab(next); setMorePage('menu'); resetFilters(); };
  const navigateMore = (destination: PortalMenuDestination) => {
    if (destination === 'stands' || destination === 'news') void openFinancePortal(PORTAL_URLS[destination]);
    else setMorePage(destination);
  };
  const saveCurrentSearch = () => {
    const result = savedSearches.save(currentSearch);
    if (result === 'saved') setToast('Pesquisa guardada neste dispositivo');
    else if (result === 'duplicate') setToast('Esta pesquisa já está guardada');
    else if (result === 'invalid-range') Alert.alert('Revê o intervalo', savedSearchIntervalError(currentSearch) || 'O valor mínimo não pode ultrapassar o máximo.');
    else if (result === 'storage-limit') Alert.alert('Armazenamento das pesquisas cheio', 'Retira algumas pesquisas para guardar outra. As existentes foram mantidas.');
    else Alert.alert('Pesquisa por guardar', 'Indica uma pesquisa ou escolhe pelo menos um filtro.');
  };
  const applySavedSearch = (search: SavedSearch) => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    setTab(search.favoritesOnly ? 'favorites' : 'stock'); setQuery(search.query); setFuel(search.fuel); setBrand(search.brand);
    setMaxPrice(search.maxPrice); setSeller(search.seller??'all'); setExtraFilters(extraSearch(search)); setSort(search.sort); setSavedVisible(false);
  };
  const saveCurrentSearchToAccount = () => {
    const canonical = sharedQuery(currentSearch);
    if (!canonical) return;
    if (cloud.selection) void cloud.change({ action: 'save', query: canonical });
    else void openFinancePortal(PORTAL_URLS.saved + '?' + new URLSearchParams({ pesquisa: canonical }));
  };
  const toggleSavedSearchAlert = (search: SavedSearch) => {
    const result = alerts.toggleSearch(search);
    if (result === 'unavailable') Alert.alert('Atualiza o stock', 'É preciso confirmar o catálogo para ativar os avisos desta pesquisa.');
    else if (result === 'limit') Alert.alert('Limite de avisos', 'Desativa os avisos de outra pesquisa antes de ativar esta.');
    else if (result === 'ineligible') Alert.alert('Revê a pesquisa', 'Guarda pelo menos um critério válido para acompanhar alterações.');
  };
  const compareVehicle = (vehicle: Vehicle) => {
    if (!preferences.isReady) return;
    const existing=preferences.comparisonIds.filter(id=>id===vehicle.id||vehicle.aliases?.includes(id));
    const wasSelected=existing.length>0;
    if(wasSelected){for(const id of existing)preferences.toggleComparison(id);setToast('Viatura retirada da comparação');return;}
    if (!preferences.toggleComparison(vehicle.id)) {
      Alert.alert('Compara até 3 viaturas', 'Retira uma viatura da comparação para adicionar outra.'); return;
    }
    setToast(wasSelected ? 'Viatura retirada da comparação' : 'Viatura adicionada à comparação');
  };
  const openVehicle = (vehicle: Vehicle) => { setSelectedId(vehicle.id); };
  const openSavedVehicle = (id: string) => {
    // On iOS wait for the first native sheet to dismiss before presenting a new one.
    if (Platform.OS === 'ios' && savedVisible) { pendingSavedVehicle.current = id; setSavedVisible(false); }
    else { setSavedVisible(false); setSelectedId(id); }
  };
  const closeVehicle = () => { setDetailPage('vehicle'); setSelectedId(null); };
  const closeDetailPage = () => { if (detailPage === 'vehicle') closeVehicle(); else setDetailPage('vehicle'); };
  const removeUnavailableFavorites = () => {
    if (!catalogueConfirmed || !favoriteCounts.missingIds.length) return;
    const ids = [...favoriteCounts.missingIds];
    Alert.alert('Remover favoritos indisponíveis?', 'Remove apenas da tua seleção neste dispositivo os anúncios que já não aparecem no catálogo confirmado.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Remover da seleção', onPress: () => preferences.removeFavorites(ids) },
    ]);
  };
  // Background checks must not reveal iOS's pull-to-refresh control or move the list.
  const refreshControl = <RefreshControl refreshing={displayedData.isRefreshing && !catalogue.isLoading}
    onRefresh={() => void displayedData.refresh()} tintColor={colors.teal} colors={[colors.teal]} />;

  const catalogueHeader = (<View style={[s.catalogueHeader, { maxWidth: 1180 }]}>
          <View style={s.headingRow}><View style={s.flex}><View style={s.heroKicker}><View style={s.orangeRule} /><Text style={s.heroEyebrow}>{tab === 'favorites' ? 'A TUA SELEÇÃO' : 'ESCOLHE COM CONFIANÇA'}</Text></View>
            <Text accessibilityRole="header" style={s.heroTitle}>{tab === 'favorites' ? 'Os teus favoritos' : <>O teu próximo <Text style={s.heroAccent}>automóvel</Text></>}</Text>
            {tab === 'stock' && <Text style={s.heroLead}>O teu próximo carro começa aqui.</Text>}</View>
            <View style={s.countBadge}><Text style={s.countText}>{tab === 'favorites' ? favoriteCounts.total : items.length}</Text></View></View>
          <View style={s.searchRow}>
            <View style={s.searchBox}><Icon name="search-outline" size={20} color={colors.muted} />
              <TextInput value={query} onChangeText={setQuery} placeholder="Elétrico até 25 mil €" placeholderTextColor={colors.muted}
                accessibilityLabel="Pesquisar por viatura, anunciante, localidade, motorização, preço ou quilometragem" maxLength={200} style={s.searchInput} returnKeyType="search" autoCorrect={false} />
              {!!query && <IconButton name="close" label="Limpar pesquisa" onPress={() => setQuery('')} />}</View>
            <Pressable onPress={() => setFiltersVisible(true)} style={s.filterButton} accessibilityRole="button"
              accessibilityLabel={`Filtros e ordenação${advancedFilterCount ? `, ${advancedFilterCount} filtros ativos` : ''}`}>
              <Icon name="options-outline" color={colors.navy} />
              {advancedFilterCount > 0 && <View style={s.filterDot} />}
            </Pressable>
          </View>
          {smartLabel ? <View style={s.smartBanner}><Icon name="sparkles-outline" size={16} color={colors.teal} /><Text style={s.smartText}>{smartLabel}</Text></View> : null}
          {tab === 'favorites' && <View style={s.savedActions}><Pressable onPress={()=>{changeTab('contact');setMorePage('shared');}} style={s.savedShortcut} accessibilityRole="button"><Icon name="person-outline" size={18} color={colors.teal}/><Text style={s.savedShortcutText}>Favoritos e pesquisas da conta</Text></Pressable></View>}
          {(tab === 'stock' || tab === 'favorites') && <View style={s.savedActions}>
            <Pressable onPress={() => setSavedVisible(true)} accessibilityRole="button" style={s.savedShortcut}>
              <Icon name="bookmark-outline" size={18} color={colors.teal} /><Text style={s.savedShortcutText}>Pesquisas guardadas{savedSearches.items.length ? ' (' + savedSearches.items.length + ')' : ''}</Text>
            </Pressable>
            <Pressable onPress={() => { changeTab('contact'); setMorePage('alerts'); }} accessibilityRole="button" style={s.savedShortcut}>
              <Icon name="notifications-outline" size={18} color={colors.teal} /><Text style={s.savedShortcutText}>{unread ? 'Alertas (' + unread + ')' : 'Alertas'}</Text>
            </Pressable>
            {(hasFilters || tab === 'favorites') && <Pressable disabled={!savedSearches.isReady || alreadySaved} onPress={saveCurrentSearch} accessibilityRole="button"
              accessibilityState={{ disabled: !savedSearches.isReady || alreadySaved }} style={[s.saveAction, (!savedSearches.isReady || alreadySaved) && { opacity: 0.6 }]}>
              <Icon name={alreadySaved ? 'checkmark-circle-outline' : 'add-circle-outline'} size={18} color={colors.navy} /><Text style={s.saveActionText}>{alreadySaved ? 'Guardada' : 'Guardar'}</Text>
            </Pressable>}
            {sharedQuery(currentSearch) !== '' && <Pressable disabled={cloud.busy} onPress={saveCurrentSearchToAccount} accessibilityRole="button" accessibilityState={{ disabled: cloud.busy }} style={s.savedShortcut}>
              <Icon name="person-outline" size={18} color={colors.teal} /><Text style={s.savedShortcutText}>Guardar pesquisa na conta</Text>
            </Pressable>}
          </View>}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips} keyboardShouldPersistTaps="handled">
            {(['all', 'electric', 'hybrid'] as const).map(value =>
              <Chip key={value} title={FUEL_LABELS[value]} selected={fuel === value} onPress={() => setFuel(value)} />)}
          </ScrollView>
          <View style={s.resultRow}><Text style={s.resultLabel}>{filtered.length} {filtered.length === 1 ? 'viatura' : 'viaturas'}{hasFilters ? (filtered.length === 1 ? ' encontrada' : ' encontradas') : ' em stock'}</Text>
            <Pressable onPress={() => void displayedData.refresh()} accessibilityRole="button" accessibilityLabel="Atualizar stock e guardados" style={s.refreshButton}>
              <Icon name="refresh-outline" size={15} color={colors.shellText} /><Text style={s.updatedLabel}>{catalogue.isRefreshing || displayedData.isRefreshing ? 'A atualizar…' : 'Consulta: '+dateLabel(catalogue.lastChecked)}</Text>
            </Pressable></View>
          {tab === 'stock' && <Pressable onPress={() => void openFinancePortal(PORTAL_URLS.tools)} accessibilityRole="button"
            accessibilityLabel="Abrir ferramentas e simulações do EletriGO" style={({ pressed }) => [s.toolsShortcut, pressed && { opacity: 0.7 }]}>
            <Icon name="calculator-outline" size={20} color={colors.teal} /><Text style={s.toolsShortcutText}>Ferramentas e simulações</Text>
            <Icon name="chevron-forward" size={18} color={colors.teal} />
          </Pressable>}
        </View>);

  return <View style={s.root}>
    <StatusBar style="light" />
    <View style={{ backgroundColor: colors.navy }}><SafeAreaView edges={['top', 'left', 'right']}>
      <View style={s.header}>
        <View style={s.headerText}><Text style={s.brandName}>Eletri<Text style={{ color: colors.accent }}>GO</Text></Text>
          <Text style={s.brandSubtitle}>by AutoValorPT</Text></View>
        <Button title="Chat" icon="chatbubbles-outline" style={s.headerChat} onPress={() => setChatVisible(true)} />
        <IconButton name="call-outline" label="Telefonar para a equipa EletriGO" light onPress={() => void openExternal(`tel:+${WHATSAPP_NUMBER}`)} />
      </View>
    </SafeAreaView></View>
    <SafeAreaView edges={['left', 'right']} style={s.main}>
      {(tab === 'stock' || tab === 'favorites') && <>
        <FlatList ref={listRef} key={`catalogue-${columns}`} data={filtered} numColumns={columns} keyExtractor={item => item.id}
          keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" refreshControl={refreshControl}
          style={s.list} contentContainerStyle={[s.listContent, { maxWidth: 1180, width: '100%', alignSelf: 'center' }]}
          columnWrapperStyle={columns > 1 ? s.cardRow : undefined}
          ListHeaderComponent={<View style={s.notices}>
            {tab === 'stock' && update.version && <AppUpdateNotice version={update.version} onDismiss={update.dismiss} />}
            {catalogueHeader}
            {catalogue.isPartial && <Notice warning message="Parte do catálogo está temporariamente indisponível. A mostrar os anúncios que o site conseguiu confirmar. As tuas seleções foram mantidas." />}
            {!catalogue.isPartial && catalogue.error && <Notice warning message={catalogue.snapshot ? `${catalogue.error} A mostrar o último stock guardado.` : catalogue.error} />}
            {!catalogue.isPartial && !catalogue.error && catalogue.isStale && <Notice warning message="O stock precisa de confirmação. Atualiza a lista e confirma a disponibilidade com o anunciante." />}
            {preferences.storageError && <Notice warning message={preferences.storageError} />}
            {cloud.error && <Notice warning message={cloud.error} />}
            {savedSearches.storageError && <Notice warning message={savedSearches.storageError} />}
            {tab === 'favorites' && <Text style={s.infoCopy}>Os favoritos do catálogo ficam neste dispositivo. {favoriteCounts.available} disponíveis{favoriteCounts.missing !== null ? ' · ' + favoriteCounts.missing + ' indisponíveis' : ' · disponibilidade por confirmar'}.</Text>}
            {tab === 'favorites' && Boolean(favoriteCounts.missing) && <Button title={`Remover ${favoriteCounts.missing} ${favoriteCounts.missing === 1 ? 'favorito indisponível' : 'favoritos indisponíveis'}`} icon="trash-outline" variant="secondary" onPress={removeUnavailableFavorites} />}
            {advancedFilterCount > 0 && <View style={s.activeFilters}>
              {brand !== 'all' && <Chip title={`${brand} ×`} selected onPress={() => chooseBrand('all')} />}
              {maxPrice !== null && <Chip title={`Até ${formatPrice(maxPrice)} ×`} selected onPress={() => setMaxPrice(null)} />}
              {seller !== 'all' && <Chip title={`${SELLER_LABELS[seller]} ×`} selected onPress={() => setSeller('all')} />}
              {activeExtraKeys.map(key => <Chip key={key} title={extraFilterTitle(key, extraFilters[key]!) + ' ×'} selected onPress={() => setExtraFilter(key, undefined)} />)}
            </View>}
          </View>}
          renderItem={({ item }) => <VehicleCard vehicle={item} priceNote={priceNotes?.get(item.id)} width={cardWidth} favorite={isFavorite(item,favoriteIds)}
            comparing={isFavorite(item,preferences.comparisonIds)} preferencesReady={favoriteReady&&preferences.isReady}
            onOpen={() => openVehicle(item)} onFavorite={() => toggleFavorite(item)} onCompare={() => compareVehicle(item)} />}
          ListEmptyComponent={<EmptyState loading={catalogue.isLoading}
            icon={tab === 'favorites' ? 'heart-outline' : 'search-outline'}
            title={catalogue.isLoading ? 'A carregar as viaturas' : !catalogue.snapshot ? 'Não foi possível abrir o catálogo' : tab === 'favorites' && !favorites.length ? 'Guarda as tuas preferidas' : 'Sem viaturas para mostrar'}
            message={catalogue.isLoading ? 'Estamos a consultar todos os anúncios do EletriGO.' : !catalogue.snapshot ? 'Verifica a ligação à Internet e tenta novamente.' : tab === 'favorites' && !favorites.length ? 'Toca no coração de uma viatura para a encontrares aqui. A tua seleção fica guardada neste dispositivo.' : hasFilters ? 'Experimenta outra pesquisa ou ajusta os filtros.' : 'Volta em breve para consultar as novas entradas.'}
            action={!catalogue.snapshot && !catalogue.isLoading ? 'Tentar novamente' : hasFilters ? 'Limpar filtros' : tab === 'favorites' ? 'Explorar viaturas' : undefined}
            onAction={!catalogue.snapshot ? () => void displayedData.refresh() : hasFilters ? resetFilters : () => changeTab('stock')} />}
          ListFooterComponent={tab === 'stock' ? <View style={{ gap: 10 }}>
            {filtered.length > 0 && <Text style={[s.listFooter, s.catalogueFooter]}>Disponibilidade sujeita a confirmação.{ '\\n' }Desliza para baixo para atualizar.</Text>}
            <Pressable testID="catalogue-community" accessibilityRole="button" accessibilityLabel="Conhece a EletriGO, vídeo e redes sociais" onPress={() => { setTab('contact'); setMorePage('community'); }} style={({ pressed }) => [s.toolsShortcut, pressed && { opacity: 0.7 }]}>
              <Icon name="play-circle-outline" size={24} color={colors.teal} /><Text style={s.toolsShortcutText}>Conhece a EletriGO · Vídeo e redes sociais</Text><Icon name="chevron-forward" size={18} color={colors.teal} />
            </Pressable>
          </View> : filtered.length > 0 ? <Text style={[s.listFooter, s.catalogueFooter]}>Disponibilidade sujeita a confirmação.{ '\\n' }Só aparecem favoritos que continuam no stock atual.</Text> : undefined}
        />
      </>}
      {tab === 'compare' && <ScrollView refreshControl={refreshControl} contentContainerStyle={s.pageContent}>
        <Text style={s.eyebrow}>LADO A LADO</Text><Text accessibilityRole="header" style={s.pageTitle}>Compara com calma</Text>
        <Text style={s.lead}>Escolhe até 3 viaturas e compara os dados que interessam.</Text>
        {catalogue.isPartial ? <Notice warning message="Parte do catálogo está temporariamente indisponível. A seleção de comparação foi mantida; algumas fichas poderão reaparecer após atualizar." /> : catalogue.isStale && <Notice warning message="A mostrar stock guardado. Confirma a disponibilidade das viaturas." />}
        {comparison.length === 0 ? <><EmptyState icon="swap-horizontal-outline" title="Qual é a melhor para ti?"
          message="Adiciona viaturas à comparação através do símbolo de duas setas em cada cartão."
          action="Escolher viaturas" onAction={() => changeTab('stock')} />
          {preferences.comparisonIds.length > 0 && <Button title="Limpar seleção guardada" variant="secondary" onPress={() => preferences.clearComparison()} />}</> : <>
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={s.compareScroller}>
            {comparison.map(item => <View key={item.id} style={[s.comparisonCard, { width: Math.max(235, Math.min(300, contentWidth - 65)) }]}>
              <VehicleImage uri={item.image} fallbackUris={item.images} title={item.title} contentFit="cover" />
              <View style={s.compareBody}><View style={s.compareTitleRow}><Text style={s.compareBrand}>{item.brand.toUpperCase()}</Text>
                <IconButton name="close" label={`Retirar ${item.title} da comparação`} onPress={() => compareVehicle(item)} /></View>
                <Text style={s.compareTitle} numberOfLines={3}>{item.title}</Text>
                <CompareRow label="Preço" value={formatPrice(item.price)} strong />
                {priceNotes?.get(item.id) && <Text style={s.priceNote}>{priceNotes.get(item.id)}</Text>}
                <CompareRow label="Ano" value={item.year?.toString() ?? 'Por confirmar'} />
                <CompareRow label="Quilómetros" value={formatMileage(item.mileage)} />
                <CompareRow label="Combustível" value={item.fuel || 'Por confirmar'} />
                <CompareRow label="Capacidade da bateria" value={advertisedTechnicalData(item).battery || 'Não indicada'} />
                <CompareRow label="Autonomia WLTP anunciada" value={advertisedTechnicalData(item).range || 'Não indicada'} />
                <CompareRow label="Localização" value={item.location || 'Sem indicação'} />
                <CompareRow label="Tipo de anunciante" value={sellerLabel(item)} />
                <CompareRow label="Contacto comercial" value={item.contactName || 'Sem indicação'} />
                <ComparisonTechnical vehicle={item} confirmed={!catalogue.isStale&&!catalogue.error} />
                <Button title="Ver viatura" onPress={() => openVehicle(item)} />
              </View>
            </View>)}
          </ScrollView>
          <Notice message="Compara apenas os valores indicados pelos anunciantes. Autonomia WLTP não equivale à autonomia real, e capacidade em kWh não mede a saúde da bateria." />
          <Button title="Escolher mais viaturas" icon="add" variant="secondary" onPress={() => changeTab('stock')} />
          <Button title="Limpar comparação" variant="secondary" onPress={() => preferences.clearComparison()} />
        </>}
      </ScrollView>}
      {tab === 'contact' && <ScrollView key={morePage} testID="more-scroll" contentContainerStyle={[s.pageContent, { maxWidth: 700 }]}>
        {morePage !== 'menu' && <Pressable accessibilityRole="button" testID="more-back" accessibilityLabel={'Voltar a ' + MORE_TITLES[MORE_PARENTS[morePage] ?? 'menu']} onPress={() => setMorePage(MORE_PARENTS[morePage] ?? 'menu')} style={s.backLink}>
          <Icon name="chevron-back" color={colors.tealInk} /><Text style={s.sourceLink}>{MORE_TITLES[MORE_PARENTS[morePage] ?? 'menu']}</Text>
        </Pressable>}
        <Text accessibilityRole="header" style={s.pageTitle}>{MORE_TITLES[morePage]}</Text>
        {morePage === 'menu' && <MoreMenu onDestination={navigateMore} onSaved={() => setMorePage('saved')} onSupport={() => setMorePage('support')} onCommunity={() => setMorePage('community')} />}
        {morePage === 'community' && <CommunityPanel open={(url, external) => void (external ? openExternal(url) : openFinancePortal(url))} />}
        {morePage === 'access' && <PortalAccess open={url => void openFinancePortal(url)} />}
        {morePage === 'tools' && <BuyerTools open={(url, external) => void (external ? openExternal(url) : openFinancePortal(url))} />}
        {morePage === 'saved' && <>
          <Button title="Favoritos" icon="heart-outline" variant="secondary" onPress={() => changeTab('favorites')} />
          <Button title="Pesquisas guardadas" icon="bookmark-outline" variant="secondary" onPress={() => setSavedVisible(true)} />
          <Button title={unread ? 'Alertas de stock (' + unread + ')' : 'Alertas de stock'} icon="notifications-outline" variant="secondary" onPress={() => setMorePage('alerts')} />
          <Button title="Favoritos e pesquisas da conta" icon="person-outline" variant="secondary" onPress={() => setMorePage('shared')} />
          <Text style={s.infoCopy}>{cloud.selection ? 'A tua conta está ligada. Podes consultar e atualizar os guardados partilhados.' : 'Podes guardar favoritos e pesquisas neste dispositivo e ligá-los à tua conta quando quiseres.'}</Text>
        </>}
        {morePage === 'shared' && <CloudAccountPanel showTitle={false} cloud={cloud} favorites={preferences.favorites} searches={savedSearches.items} items={items} catalogueConfirmed={catalogueConfirmed} open={url=>void openFinancePortal(url)} onVehicle={id=>setSelectedId(id)} currentSearch={currentSearch}/>}
        {morePage === 'alerts' && <>
          <Text style={s.lead}>Os avisos aparecem quando abres ou atualizas a app. Com a app fechada, não são enviadas notificações.</Text>
          <Button title={'Avisos da conta'+(cloudUnread?' ('+cloudUnread+')':'')} variant="secondary" onPress={()=>setMorePage('shared')}/>
          <Text style={s.articleMeta}>Alertas locais neste dispositivo</Text>
          {alerts.error && <Notice warning message="O armazenamento de alertas está indisponível. As alterações ficam nesta sessão." />}
          {catalogue.isStale && <Notice warning message="A aguardar stock atualizado para verificar novos alertas." />}
          {alerts.migrationMessage && <Notice message={alerts.migrationMessage} />}
          <Button title={'Avisos das pesquisas guardadas' + (alerts.searchUnreadCount ? ' (' + alerts.searchUnreadCount + ')' : '')} icon="bookmark-outline" variant="secondary" onPress={() => setSavedVisible(true)} />
          <View style={s.technicalCard}>{(Object.keys(favoriteAlertTypes) as (keyof typeof favoriteAlertTypes)[]).map(kind =>
            <View style={s.technicalHeading} key={kind}><Text style={s.technicalLabel}>{favoriteAlertTypes[kind]}</Text>
              <Switch accessibilityLabel={favoriteAlertTypes[kind]} disabled={!alerts.ready} value={alerts.state.enabled[kind]} onValueChange={() => alerts.toggle(kind)} />
            </View>)}</View>
          {!alerts.state.events.length ? <EmptyState loading={!alerts.ready} icon="notifications-outline" title={alerts.ready ? 'Sem avisos de preço ou disponibilidade' : 'A carregar avisos'}
            message="As alterações dos favoritos aparecem aqui. Consulta os avisos de novas viaturas em Pesquisas guardadas." /> : <>
            {alerts.state.events.some(e=>e.unread) && <Button title="Marcar todos como lidos" variant="secondary" onPress={alerts.markRead} />}
            {alerts.state.events.map(event => <View key={event.key} style={s.technicalCard}>
              <Text style={s.articleMeta}>{[event.unread ? 'Por ler' : '', dateLabel(event.date)].filter(Boolean).join(' · ')}</Text>
              <Text style={s.externalTitle}>{event.title}</Text><Text style={s.infoCopy}>{event.detail}</Text>
              {items.some(v => v.id === event.id) && <Button title="Ver viatura" variant="secondary" onPress={() => setSelectedId(event.id)} />}
            </View>)}
          </>}
        </>}
        {morePage === 'guides' && <>
        <Notice message={`Cópia dos conteúdos do EletriGO guardada em ${dateLabel(guides[0]?.cachedAt)}. Consulta Notícias e guias para ler as atualizações do site.`} />
        <Button title="Notícias e guias atualizados" icon="newspaper-outline" variant="secondary" onPress={() => void openFinancePortal(PORTAL_URLS.news)} />
        {guides.map(article => <View key={article.id} style={s.technicalCard}>
          <Text style={s.articleMeta}>{article.topic} · {article.date.split('-').reverse().join('/')}</Text>
          <Text accessibilityRole="header" style={s.externalTitle}>{article.title}</Text><Text style={s.infoCopy}>{article.body}</Text>
          <Pressable accessibilityRole="link" onPress={() => void openExternal(article.url)} style={s.backLink}>
            <Text style={s.sourceLink}>{article.source}</Text><Icon name="open-outline" color={colors.tealInk} size={16} />
          </Pressable>
          {article.links.map(link => <Pressable key={link.url} accessibilityRole="link" onPress={() => void openFinancePortal(link.url)} style={s.backLink}>
            <Text style={s.sourceLink}>{link.title}</Text><Icon name="open-outline" color={colors.tealInk} size={16} />
          </Pressable>)}
        </View>)}</>}
        {morePage === 'support' && <>
        <Text accessibilityRole="header" style={s.sectionTitle}>Informação do portal</Text>
        <Button title="Guias de compra" icon="book-outline" variant="secondary" onPress={() => void openFinancePortal(PORTAL_URLS.guides)} />
        <View testID="more-offline-guides" collapsable={false}><Button title="Guias guardados neste dispositivo (offline)" icon="newspaper-outline" variant="secondary" onPress={() => setMorePage('guides')} /></View>
        <Button title="Abrir EletriGO.pt" icon="open-outline" variant="secondary" onPress={() => void openFinancePortal(PORTAL_URLS.home)} />
        <Button title="Catálogo do site" icon="car-outline" variant="secondary" onPress={() => void openFinancePortal(PORTAL_URLS.catalogue)} />
        <Text accessibilityRole="header" style={s.sectionTitle}>Contactar a equipa EletriGO</Text>
        <View style={s.contactCard}><BrandMark size={70} style={s.contactAvatar} />
          <Text style={s.contactName}>Equipa EletriGO</Text><Text style={s.contactNumber}>+351 965 637 736</Text>
          <Button title="Chat EletriGO" icon="chatbubbles-outline" onPress={() => setChatVisible(true)} />
          <Button title="Conversar no WhatsApp" icon="logo-whatsapp" variant="whatsapp" onPress={() => void openExternal(whatsappUrl())} />
          <Button title="Telefonar" icon="call-outline" variant="secondary" onPress={() => void openExternal(`tel:+${WHATSAPP_NUMBER}`)} />
        </View>
        <Button title="Redes sociais e vídeo de demonstração" icon="people-outline" variant="secondary" onPress={() => setMorePage('community')} />
        <View style={s.infoCard}><Icon name="shield-checkmark-outline" size={26} color={colors.green} /><View style={s.flex}>
          <Text style={s.infoTitle}>A tua seleção, no teu dispositivo</Text><Text style={s.infoCopy}>Podes consultar o catálogo, guardar favoritos e pesquisas e comparar viaturas sem criar uma conta.</Text></View></View>
        <View style={s.infoCard}><Icon name="sync-outline" size={26} color={colors.green} /><View style={s.flex}>
          <Text style={s.infoTitle}>Stock atualizado</Text><Text style={s.infoCopy}>A app consulta o stock ao abrir e enquanto a utilizas. Última consulta: {dateLabel(catalogue.lastChecked)}. Data da origem: {dateLabel(catalogue.snapshot?.sourceUpdatedAt)}.</Text></View></View>
        <Text accessibilityRole="header" style={s.sectionTitle}>Privacidade e conta</Text>
        <Button title="Pedir apagamento da conta" icon="trash-outline" variant="secondary" onPress={() => void openFinancePortal(PORTAL_ACCOUNT_ROUTES.deletion)} />
        <Button title="Privacidade" icon="lock-closed-outline" variant="secondary" onPress={() => void openFinancePortal(PORTAL_URLS.privacy)} />
        <Button title={COMMUNITY_RESOURCES.statistics.title} icon="options-outline" variant="secondary" onPress={() => void openFinancePortal(COMMUNITY_RESOURCES.statistics.url)} />
        <Text style={s.infoCopy}>A preferência de estatísticas é gerida no rodapé da página web oficial e aplica-se a esse navegador.</Text>
        <Button title="Condições de utilização" icon="document-text-outline" variant="secondary" onPress={() => void openFinancePortal(PORTAL_URLS.terms)} />
        <Button title="Notificar conteúdo ilícito" icon="flag-outline" variant="secondary" onPress={() => void openFinancePortal(PORTAL_URLS.notice)} />
        <Button title="Ajuda e suporte" icon="help-circle-outline" variant="secondary" onPress={() => setMorePage('help')} />
        <Text style={s.listFooter}>EletriGO · by AutoValorPT · Versão {APP_VERSION}{`\n`}Preços e disponibilidade sujeitos a confirmação.</Text>
        </>}
        {morePage === 'help' && <HelpContent open={url => void openFinancePortal(url)} onChat={() => setChatVisible(true)} />}
      </ScrollView>}
    </SafeAreaView>
    {toast && <View pointerEvents="none" accessibilityLiveRegion="polite" style={[s.toast, { bottom: Math.max(insets.bottom, 12) + 70 }]}><Text style={s.toastText}>{toast}</Text></View>}
    <View style={[s.tabBar, { paddingBottom: Math.max(insets.bottom, 10), paddingLeft: Math.max(insets.left, 8), paddingRight: Math.max(insets.right, 8) }]}>
      {TABS.map(item => { const active = tab === item.id; const count = item.id === 'favorites' ? favoriteCounts.total : item.id === 'compare' ? comparison.length : 0;
        const id = item.id;
        const isAdvertiseAction = id === 'advertise';
        const onPress = isAdvertiseAction ? openAdvertiserPortal : () => changeTab(id);
        return <Pressable key={id} onPress={onPress}
          accessibilityRole={isAdvertiseAction ? 'button' : 'tab'} accessibilityState={isAdvertiseAction ? undefined : { selected: active }}
          accessibilityHint={isAdvertiseAction ? 'Anunciar como particular ou registar o teu stand no portal EletriGO.' : undefined}
          accessibilityLabel={`${item.label}${count ? `, ${count} ${count === 1 ? 'viatura' : 'viaturas'}` : ''}`} style={[s.tabItem, active && s.tabItemActive]}>
          <View><Icon name={active ? item.selectedIcon : item.icon} size={23} color={active ? colors.teal : colors.shellText} />
            {count > 0 && <View style={s.tabBadge}><Text style={s.tabBadgeText}>{count}</Text></View>}</View>
          <Text style={[s.tabLabel, active && s.tabLabelActive]}>{item.label}</Text>
        </Pressable>; })}
    </View>

    {chatVisible && <LiveChatSheet onClose={() => setChatVisible(false)} onOpenBrowser={() => void openExternal(LIVE_CHAT_URL)} />}
    <Modal visible={savedVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSavedVisible(false)} onDismiss={() => {
      const id = pendingSavedVehicle.current; pendingSavedVehicle.current = null;
      if (id) setSelectedId(id);
    }}>
      <SafeAreaProvider><SafeAreaView style={s.modalRoot} edges={['top', 'bottom', 'left', 'right']}>
        <StatusBar style="dark" />
        <View style={s.modalHeader}><Text accessibilityRole="header" style={s.modalTitle}>Pesquisas guardadas</Text><IconButton name="close" label="Fechar pesquisas" onPress={() => setSavedVisible(false)} /></View>
        <ScrollView contentContainerStyle={s.filterContent}>
          <Text style={s.lead}>Guarda as tuas preferências e volta a pesquisar no stock atual sem configurar tudo novamente.</Text>
          <Button title="Pesquisas e avisos da conta" variant="secondary" onPress={()=>{setSavedVisible(false);changeTab('contact');setMorePage('shared');}}/>
          {sharedQuery(currentSearch)!==''&&<Button title="Guardar pesquisa atual na conta" disabled={cloud.busy} variant="secondary" onPress={saveCurrentSearchToAccount}/>}
          {savedSearches.storageError && <Notice warning message={savedSearches.storageError} />}
          {alerts.error && <Notice warning message="O armazenamento de alertas está indisponível. As alterações ficam nesta sessão." />}
          {alerts.migrationMessage && <Notice message={alerts.migrationMessage} />}
          <Text style={s.detailNote}>Ativa os avisos nas pesquisas que queres acompanhar. São verificados quando abres ou atualizas a app.</Text>
          {!savedSearches.isReady ? <EmptyState loading title="A carregar pesquisas" message="A consultar as preferências deste dispositivo." /> :
            savedSearches.items.length === 0 ? <EmptyState icon="bookmark-outline" title="Ainda não guardaste pesquisas" message="Pesquisa por uma marca, um orçamento ou uma motorização e toca em Guardar." action="Explorar viaturas" onAction={() => { setSavedVisible(false); changeTab('stock'); }} /> :
            savedSearches.items.map(search => {
              const status = alerts.searchStatus(search);
              const title = savedSearchTitle(search, formatPrice);
              return <View key={savedSearchKey(search)} style={s.savedSearchCard}>
                <View style={s.technicalHeading}><Pressable style={s.flex} onPress={() => applySavedSearch(search)} accessibilityRole="button" accessibilityLabel={'Abrir pesquisa: ' + title}>
                  <Text style={s.savedCardTitle}>{title}</Text>
                  <Text style={s.savedCardHint}>Consultar stock com esta pesquisa →</Text>
                </Pressable><IconButton name="trash-outline" label={'Remover pesquisa: ' + title} onPress={() => savedSearches.remove(search)} /></View>
                {status.eligible && <View style={s.technicalHeading}><Text style={s.technicalLabel}>{status.enabled ? 'Avisos desta pesquisa ativos' : 'Ativar avisos desta pesquisa'}</Text>
                  <Switch accessibilityLabel={'Avisos da pesquisa: ' + title} disabled={!alerts.ready || !status.eligible || (!status.enabled && !status.canEnable)} value={status.enabled} onValueChange={() => toggleSavedSearchAlert(search)} /></View>
                }
                {status.eligible && !status.available && <Text style={s.detailNote}>Atualiza o stock para confirmar os avisos.</Text>}
                {status.unread > 0 && <Button title={`Ver ${status.unread} ${status.unread === 1 ? 'novo resultado' : 'novos resultados'}`} icon="notifications-outline" variant="secondary" onPress={() => applySavedSearch(search)} />}
                {status.ids.slice(0, 5).map(id => <Button key={id} title={findVehicle(items, id)?.title || 'Ver viatura'} icon="car-outline" variant="secondary" onPress={() => openSavedVehicle(id)} />)}
                {status.ids.length > 5 && <Text style={s.detailNote}>Mais {status.ids.length - 5} novidades nesta pesquisa.</Text>}
                {status.unread > 0 && <Button title="Marcar novidades como vistas" variant="secondary" onPress={() => alerts.readSearch(search)} />}
              </View>;
            })}
        </ScrollView>
      </SafeAreaView></SafeAreaProvider>
    </Modal>

    <Modal visible={filtersVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={showFilteredVehicles}>
      <SafeAreaProvider><SafeAreaView style={s.modalRoot} edges={['top', 'bottom', 'left', 'right']}>
        <StatusBar style="dark" />
        <View style={s.modalHeader}><Text accessibilityRole="header" style={s.modalTitle}>Encontra a combinação certa</Text><Button title="Concluir" variant="secondary" style={s.filterDone} onPress={showFilteredVehicles} /></View>
        <ScrollView contentContainerStyle={s.filterContent} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets>
          <Text style={s.sectionTitle}>Marca</Text><View style={s.wrap}><Chip title="Todas" selected={brand === 'all'} onPress={() => chooseBrand('all')} />
            {brands.map(value => <Chip key={value} title={value} selected={brand === value} onPress={() => chooseBrand(value)} />)}</View>
          <SearchChoiceField key={'model-' + brand} label="Modelo" options={models} value={extraFilters.model ?? ''} onChange={value => setExtraFilter('model', value)} />
          <Text style={s.sectionTitle}>Motorização</Text><View style={s.wrap}>
            {(['all', 'electric', 'hybrid'] as const).map(value => <Chip key={value} title={FUEL_LABELS[value]} selected={fuel === value} onPress={() => setFuel(value)} />)}
          </View>
          <Text style={s.filterLabel}>Combustível anunciado</Text><View style={s.wrap}>
            <Chip title="Todos" selected={!extraFilters.fuelDetail} onPress={() => setExtraFilter('fuelDetail', '')} />
            {fuelDetails.map(value => <Chip key={value} title={value} selected={extraFilters.fuelDetail === value} onPress={() => setExtraFilter('fuelDetail', value)} />)}
          </View>
          <Text style={s.sectionTitle}>Tipo de anunciante</Text><View style={s.wrap}>{(Object.keys(SELLER_LABELS) as SellerFilter[]).map(value=><Chip key={value} title={SELLER_LABELS[value]} selected={seller===value} onPress={()=>setSeller(value)} />)}</View>
          <SearchChoiceField label="Localidade" options={locations} value={extraFilters.location ?? ''} onChange={value => setExtraFilter('location', value)} />
          <Text style={s.sectionTitle}>Preço</Text><View style={s.filterFields}>
            <SearchNumberField label="Desde (€)" accessibilityLabel="Preço desde, em euros" value={extraFilters.minPrice} onChange={value => setExtraFilter('minPrice', value)} />
            <SearchNumberField label="Até (€)" accessibilityLabel="Preço até, em euros" value={maxPrice} onChange={setMaxPrice} />
          </View>
          <View style={s.wrap}><Chip title="Sem preço máximo" selected={maxPrice === null} onPress={() => setMaxPrice(null)} />
            {PRICES.map(value => <Chip key={value} title={formatPrice(value)} selected={maxPrice === value} onPress={() => setMaxPrice(value)} />)}</View>
          <Text style={s.sectionTitle}>Ano e quilómetros</Text><View style={s.filterFields}>
            <SearchNumberField label="Ano desde" value={extraFilters.minYear} onChange={value => setExtraFilter('minYear', value)} max={2100} />
            <SearchNumberField label="Ano até" value={extraFilters.maxYear} onChange={value => setExtraFilter('maxYear', value)} max={2100} />
            <SearchNumberField label="Quilómetros até" value={extraFilters.maxMileage} onChange={value => setExtraFilter('maxMileage', value)} max={10000000} />
          </View>
          <Text style={s.sectionTitle}>Bateria e autonomia</Text><View style={s.filterFields}>
            <SearchNumberField label="Bateria desde (kWh)" value={extraFilters.minBattery} onChange={value => setExtraFilter('minBattery', value)} decimal max={1000} />
            <SearchNumberField label="Autonomia desde (km WLTP)" value={extraFilters.minRange} onChange={value => setExtraFilter('minRange', value)} max={2000} />
          </View>
          <Text style={s.filterLabel}>Dados técnicos disponíveis</Text><View style={s.wrap}>
            {(Object.keys(TECHNICAL_FILTER_LABELS) as TechnicalFilter[]).map(value => <Chip key={value} title={TECHNICAL_FILTER_LABELS[value]} selected={(extraFilters.technical ?? 'all') === value} onPress={() => setExtraFilter('technical', value)} />)}
          </View>
          <Text style={s.infoCopy}>Bateria e autonomia são dados facultativos. Ao aplicares estes filtros, só aparecem anúncios que indiquem os valores pedidos.</Text>
          <Text style={s.sectionTitle}>Ordenar por</Text><View style={s.sortOptions}>{SORTS.map(value =>
            <Pressable key={value.id} onPress={() => setSort(value.id)} accessibilityRole="radio" accessibilityState={{ checked: sort === value.id }} style={s.sortOption}>
              <Text style={s.sortLabel}>{value.label}</Text><Icon name={sort === value.id ? 'radio-button-on' : 'radio-button-off'} color={sort === value.id ? colors.navy : colors.muted} />
            </Pressable>)}</View>
          <Button title="Limpar filtros" variant="secondary" onPress={resetFilters} />
          <Button title="Continuar esta pesquisa no site" icon="open-outline" variant="secondary" onPress={openCurrentPortalSearch} />
        </ScrollView>
        <View style={s.modalFooter}><Button title={`Mostrar ${filtered.length} ${filtered.length === 1 ? 'viatura' : 'viaturas'}`} onPress={showFilteredVehicles} /></View>
      </SafeAreaView></SafeAreaProvider>
    </Modal>

    <Modal visible={selectedId !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeDetailPage}>
      <VehicleDetailPages showVehicle={detailPage === 'vehicle'} overlay={
        detailPage === 'chat' ? <LiveChatSheet embedded vehicle={selected ?? null} onClose={() => setDetailPage('vehicle')} onOpenBrowser={() => void openExternal(LIVE_CHAT_URL)} /> :
        selectedId && detailPage === 'report' ? <PortalReportContent key={selectedId} id={selectedId} onClose={() => setDetailPage('vehicle')} open={url => void openExternal(url)} /> : null
      }>
      <SafeAreaProvider><SafeAreaView style={s.modalRoot} edges={['top', 'bottom', 'left', 'right']}>
        {detailPage === 'vehicle' && <StatusBar style="dark" />}
        <View style={s.modalHeader}><Text style={s.modalTitle}>A tua próxima viatura</Text><View style={s.inlineActions}>
          {selected && <IconButton name={isFavorite(selected,favoriteIds) ? 'heart' : 'heart-outline'}
            selected={isFavorite(selected,favoriteIds)} disabled={!favoriteReady}
            label={isFavorite(selected,favoriteIds) ? 'Retirar dos favoritos' : 'Guardar nos favoritos'} onPress={() => toggleFavorite(selected)} />}
          <IconButton name="close" label="Fechar viatura" onPress={closeVehicle} /></View></View>
        {selected ? <>
          <ScrollView contentContainerStyle={s.detailContent}>
            <VehicleGallery key={selected.id} vehicle={selected} />
            <View style={s.detailBody}>
              <View style={s.detailBrandRow}><Text style={s.eyebrow}>{selected.brand.toUpperCase()}</Text><Text style={s.fuelText}>{selected.fuel || 'Combustível por confirmar'}</Text></View>
              <Text accessibilityRole="header" style={s.detailTitle}>{selected.title}</Text><Text style={s.articleMeta}>{sellerLabel(selected)}{selected.contactName && selected.contactName !== sellerLabel(selected) ? ' · ' + selected.contactName : ''}</Text><Text style={s.detailPrice}>{formatPrice(selected.price)}</Text>
              {selectedPriceNote !== null && <Text style={s.priceNote}>{selectedPriceNote ?? PRICE_NOTE_FALLBACK}</Text>}
              {(selected.seller === 'stand' || selected.seller === 'particular') && <>
                <Text style={s.detailNote}>Anúncio de terceiro. Os dados e a venda são da responsabilidade do anunciante; confirma o estado, o preço final e a disponibilidade antes de negociar.</Text>
                <Pressable accessibilityRole="link" onPress={() => void openFinancePortal(PORTAL_URLS.terms + '#responsabilidade-anunciante')} style={s.backLink}>
                  <Text style={s.sourceLink}>Responsabilidade do anunciante e papel do EletriGO</Text><Icon name="open-outline" color={colors.tealInk} size={16} />
                </Pressable>
              </>}
              {catalogue.isPartial ? <Notice warning message="O site confirmou esta ficha, mas parte do catálogo está temporariamente indisponível. Consulta o contacto na ficha oficial." /> : catalogue.isStale && <Notice warning message="Estes dados estão guardados no dispositivo. Confirma o preço e a disponibilidade com o anunciante." />}
              <View style={s.specsGrid}>
                <Spec icon="calendar-outline" label="Ano" value={selected.year?.toString() ?? 'Por confirmar'} />
                <Spec icon="speedometer-outline" label="Quilómetros" value={formatMileage(selected.mileage)} />
                <Spec icon="flash-outline" label="Combustível" value={selected.fuel || 'Por confirmar'} />
                <Spec icon="car-sport-outline" label="Marca" value={selected.brand} />
                {!!selected.model && <Spec icon="car-outline" label="Modelo" value={selected.model} />}
                {!!selected.trim && <Spec icon="car-sport-outline" label="Versão" value={selected.trim} />}
                <Spec icon="battery-charging-outline" label="Bateria" value={advertisedTechnicalData(selected).battery || 'Não indicada'} />
                <Spec icon="speedometer-outline" label="Autonomia WLTP anunciada" value={advertisedTechnicalData(selected).range || 'Não indicada'} />
                {!!selected.location && <Spec icon="location-outline" label="Localidade" value={selected.location} />}
              </View>
              <TechnicalInformation vehicle={selected} />
              {selected.description ? <View style={s.descriptionBlock}>
                <Text accessibilityRole="header" style={s.sectionTitle}>Descrição</Text>
                <Text selectable style={s.descriptionText}>{selected.description}</Text>
              </View> : null}
              {FINANCE_ENABLED && <QuickFinance key={selected.id} vehicle={selected} hasPriceNote={Boolean(selectedPriceNote)} months={months} onChangeTerm={setMonths} onOpenFull={url => void openFinancePortal(url)} />}
              <View style={s.wrap}><Button title="Partilhar" icon="share-outline" variant="secondary" onPress={() => void shareVehicle(selected)} style={s.flex} />
                <Button title={isFavorite(selected,preferences.comparisonIds) ? 'Na comparação' : 'Comparar'} icon="swap-horizontal-outline" variant="secondary"
                  disabled={!preferences.isReady} onPress={() => compareVehicle(selected)} style={s.flex} /></View>
              <Button title="Guardar na conta" icon="person-add-outline" variant="secondary" onPress={() => void openFinancePortal(PORTAL_URLS.saved + '?' + new URLSearchParams({ viatura: selected.id }))} />
              <Button title="Chat sobre esta viatura" icon="chatbubbles-outline" variant="secondary" onPress={() => setDetailPage('chat')} />
              <Button title={selected.whatsapp&&!catalogue.isStale&&!catalogue.error?'WhatsApp do anunciante':'Consultar contacto do anunciante'} icon="chatbubbles-outline" variant="secondary" onPress={() => void openExternal(listingContactUrl(selected,!catalogue.isStale&&!catalogue.error))} />
              {!!selected.phone&&!catalogue.isStale&&!catalogue.error&&<Button title="Telefonar ao anunciante" icon="call-outline" variant="secondary" onPress={() => void openExternal('tel:'+selected.phone)} />}
              <Button title="Ver anúncio no EletriGO" icon="open-outline" variant="secondary" onPress={() => void openFinancePortal(portalListingUrl(selected.id))} />
              {selected.seller==='stand'&&<Text style={s.detailNote}>Consulta na ficha oficial todas as condições declaradas pelo stand e os acessos ao seu stock profissional.</Text>}
              <Button title="Comunicar problema com o anúncio" icon="flag-outline" variant="secondary" onPress={() => setDetailPage('report')} />
              <Button title="Notificar conteúdo ilícito" variant="secondary" onPress={() => void openFinancePortal(portalNoticeUrl(selected.id))} />
              <Text style={s.detailNote}>Fotografias da viatura. Disponibilidade e dados sujeitos a confirmação.</Text>
            </View>
          </ScrollView>
          <View style={s.modalFooter}><Button title={FINANCE_ENABLED ? 'Pedir contacto / Financiamento' : catalogueConfirmed && (selected.whatsapp || selected.phone) ? 'Contactar ' + (selected.contactName || 'anunciante') : 'Consultar contacto do anunciante'} icon="chatbubbles-outline" onPress={() => void (FINANCE_ENABLED ? openFinancePortal(financeListingUrl(selected.id, months)) : openExternal(listingContactUrl(selected, catalogueConfirmed)))} />
            <Text style={s.whatsappHint}>{FINANCE_ENABLED ? 'Consulta o destinatário do pedido e as condições indicativas na ficha oficial. O envio é feito por ti.' : 'Contacta diretamente quem anunciou esta viatura para confirmar o estado, o preço e a disponibilidade.'}</Text></View>
        </> : <EmptyState loading={catalogue.isLoading} title={catalogue.isLoading ? 'A consultar a viatura' : 'Viatura indisponível'}
          message={catalogue.isLoading ? 'Estamos a atualizar o catálogo.' : 'Esta viatura já não consta do stock disponível ou não foi possível confirmar os seus dados.'}
          action="Voltar ao catálogo" onAction={closeVehicle} />}
        {toast && <View pointerEvents="none" accessibilityLiveRegion="polite" style={[s.toast, { bottom: 125 }]}><Text style={s.toastText}>{toast}</Text></View>}
      </SafeAreaView></SafeAreaProvider>
      </VehicleDetailPages>
    </Modal>
  </View>;
}

function SearchChoiceField({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (value: string) => void }) {
  const [query, setQuery] = useState('');
  const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  const matches = options.filter(option => fold(option).includes(fold(query)));
  const visible = [...new Set([...(value ? [value] : []), ...matches.slice(0, 12)])];
  return <View style={s.filterTextField}>
    <Text style={s.filterLabel}>{label}</Text>
    {options.length > 8 && <TextInput value={query} onChangeText={setQuery} accessibilityLabel={'Procurar ' + label.toLowerCase()} placeholder={'Procurar ' + label.toLowerCase()} placeholderTextColor={colors.muted} maxLength={100} autoCorrect={false} returnKeyType="done" onSubmitEditing={Keyboard.dismiss} style={s.filterInput} />}
    <View style={s.wrap}>
      <Chip title="Todos" selected={!value} onPress={() => { onChange(''); setQuery(''); }} />
      {visible.map(option => <Chip key={option} title={option} selected={value === option} onPress={() => { onChange(option); Keyboard.dismiss(); }} />)}
    </View>
    {matches.length > 12 && <Text style={s.detailNote}>Escreve para encontrar mais opções.</Text>}
    {!matches.length && !!query && <Text style={s.detailNote}>Sem opções para este texto no catálogo atual.</Text>}
  </View>;
}

function SearchNumberField({ label, accessibilityLabel = label, value, onChange, decimal = false, max = 10000000 }: {
  label: string; accessibilityLabel?: string; value?: number | null; onChange: (value: number | null) => void; decimal?: boolean; max?: number;
}) {
  const [draft, setDraft] = useState(value == null ? '' : String(value).replace('.', ','));
  const committed = useRef(value);
  useEffect(() => {
    if (value !== committed.current) {
      committed.current = value;
      setDraft(value == null ? '' : String(value).replace('.', ','));
    }
  }, [value]);
  const change = (raw: string) => {
    if (!(decimal ? /^\d*(?:[.,]\d{0,2})?$/ : /^\d*$/).test(raw) || raw === '.' || raw === ',') return;
    const next = raw === '' ? null : Number(raw.replace(',', '.'));
    if (next !== null && (!Number.isFinite(next) || next > max)) return;
    setDraft(raw); committed.current = next; onChange(next);
  };
  return <View style={s.filterField}>
    <Text style={s.filterLabel}>{label}</Text>
    <TextInput value={draft} onChangeText={change} accessibilityLabel={accessibilityLabel} keyboardType={decimal ? 'decimal-pad' : 'number-pad'} placeholder="Sem limite" placeholderTextColor={colors.muted} maxLength={10} style={s.filterInput} />
  </View>;
}

function VehicleCard({ vehicle, priceNote, width, favorite, comparing, preferencesReady, onOpen, onFavorite, onCompare }: {
  vehicle: Vehicle; priceNote?: string | null; width: number; favorite: boolean; comparing: boolean; preferencesReady: boolean; onOpen: () => void; onFavorite: () => void; onCompare: () => void;
}) {
  const category = vehicleFuelCategory(vehicle);
  const technical = advertisedTechnicalData(vehicle);
  return <View style={[s.card, { width }]}>
    <View><Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Ver ${vehicle.title}`}><VehicleImage uri={vehicle.image} fallbackUris={vehicle.images} title={vehicle.title} contentFit="cover" /></Pressable>
      <View style={[s.cardFuel, category === 'electric' && s.cardFuelElectric, category === 'hybrid' && s.cardFuelHybrid]}><Text style={s.cardFuelText}>{vehicle.fuel || 'Viatura'}</Text></View>
      <View style={s.cardFavorite}><IconButton name={favorite ? 'heart' : 'heart-outline'} selected={favorite} disabled={!preferencesReady}
        label={`${favorite ? 'Retirar' : 'Guardar'} ${vehicle.title} ${favorite ? 'dos' : 'nos'} favoritos`} onPress={onFavorite} /></View>
    </View>
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={[vehicle.title, formatPrice(vehicle.price), priceNote, 'ver detalhes'].filter(Boolean).join(', ')} style={s.cardMain}>
      <Text style={s.cardBrand}>{vehicle.brand.toUpperCase()} · {sellerLabel(vehicle)}</Text><Text style={s.cardTitle} numberOfLines={2}>{vehicle.title}</Text>
      <Text style={s.cardPrice}>{formatPrice(vehicle.price)}</Text>
      {priceNote && <Text style={s.priceNote}>{priceNote}</Text>}
      <View style={s.cardSpecs}><View style={s.smallSpec}><Icon name="calendar-outline" size={15} color={colors.muted} /><Text style={s.cardSpecText}>{vehicle.year ?? 'Ano a confirmar'}</Text></View>
        <View style={s.smallSpec}><Icon name="speedometer-outline" size={15} color={colors.muted} /><Text style={s.cardSpecText}>{formatMileage(vehicle.mileage)}</Text></View></View>
      {!!vehicle.location && <View style={s.smallSpec}><Icon name="location-outline" size={15} color={colors.muted} /><Text style={s.cardSpecText}>{vehicle.location}</Text></View>}
      {!!technical.summary && <Text style={s.cardSpecText}>{technical.summary}</Text>}
      <View style={s.cardBottom}><Text style={s.cardDetails}>Ver detalhes</Text><Icon name="arrow-forward" size={20} color={colors.tealInk} /></View>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityState={{ selected: comparing, disabled: !preferencesReady }}
      accessibilityLabel={`${comparing ? 'Retirar' : 'Adicionar'} ${vehicle.title} ${comparing ? 'da' : 'à'} comparação`}
      disabled={!preferencesReady} onPress={onCompare} style={[s.compareButton, comparing && s.compareButtonActive]}>
      <Icon name={comparing ? 'checkmark-circle-outline' : 'swap-horizontal-outline'} size={17} color={comparing ? colors.green : colors.muted} />
      <Text style={[s.compareButtonText, comparing && { color: colors.green }]}>{comparing ? 'Na comparação' : 'Comparar viatura'}</Text>
    </Pressable>
  </View>;
}
function ComparisonTechnical({ vehicle,confirmed }: { vehicle: Vehicle;confirmed:boolean }) {
  const [expanded, setExpanded] = useState(false);
  return <View style={s.compareTechnical}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={s.compareTechnicalToggle}>
      <Text style={s.sourceLink}>Dados técnicos e fontes</Text><Icon name={expanded ? 'chevron-up' : 'chevron-down'} color={colors.tealInk} size={18} />
    </Pressable>
    {expanded && <>
      <TechnicalInformation vehicle={vehicle} />
      <Button title="Pedir dados técnicos" icon="logo-whatsapp" variant="secondary" onPress={() => void openExternal(listingContactUrl(vehicle, confirmed, true))} />
    </>}
  </View>;
}
function TechnicalInformation({ vehicle }: { vehicle: Vehicle }) {
  const technical = advertisedTechnicalData(vehicle);
  const source = technicalSourceNote(vehicle.technicalSource);
  return <View style={s.compareTechnical}>
    <Text style={s.detailNote}>{TECHNICAL_EXPLANATION}</Text>
    {source && <Text selectable style={s.detailNote}>{source}</Text>}
    {(!technical.battery || !technical.range) && <Text style={s.detailNote}>{MISSING_TECHNICAL_EXPLANATION}</Text>}
    <Pressable accessibilityRole="link" onPress={() => void openFinancePortal(PORTAL_URLS.guides + '#bateria')} style={s.backLink}>
      <Text style={s.sourceLink}>O que verificar na bateria e na autonomia</Text><Icon name="open-outline" color={colors.tealInk} size={16} />
    </Pressable>
  </View>;
}
function CompareRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <View style={s.compareRow}><Text style={s.compareRowLabel}>{label}</Text><Text style={[s.compareRowValue, strong && s.comparePrice]}>{value}</Text></View>;
}
function Spec({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return <View style={s.spec}><Icon name={icon} color={colors.muted} size={21} /><Text style={s.specLabel}>{label}</Text><Text style={s.specValue}>{value}</Text></View>;
}

const s = StyleSheet.create({
  filterFields: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  filterTextField: { gap: 9 },
  filterField: { flexGrow: 1, flexBasis: 140, minWidth: 140, gap: 7 },
  filterLabel: { color: colors.ink, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  filterInput: { minHeight: 48, borderWidth: 1, borderColor: colors.line, borderRadius: 12, backgroundColor: colors.white, color: colors.ink, fontSize: 16, paddingHorizontal: 13, paddingVertical: 12 },
  filterDone: { minHeight: 44, paddingHorizontal: 12, paddingVertical: 8 },
  smartBanner: { flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 10, padding: 10, backgroundColor: colors.navyLight, marginTop: 9 },
  smartText: { flex: 1, color: colors.teal, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  savedActions: { flexDirection: 'row', alignItems: 'stretch', gap: 8, marginTop: 10, flexWrap: 'wrap' },
  savedShortcut: { minHeight: 44, flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 7, borderColor: colors.shellLine, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 9, backgroundColor: colors.navyLight, borderRadius: 12 },
  savedShortcutText: { flexShrink: 1, color: colors.white, fontSize: 12, fontWeight: '700' },
  saveAction: { minHeight: 44, borderRadius: 12, backgroundColor: colors.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8 },
  saveActionText: { color: colors.navy, fontSize: 12, fontWeight: '800' },
  savedCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 15, backgroundColor: colors.white, borderRadius: 15, borderWidth: 1, borderColor: colors.line },
  savedSearchCard: { gap: 12, padding: 15, backgroundColor: colors.white, borderRadius: 15, borderWidth: 1, borderColor: colors.line },
  savedCardTitle: { color: colors.ink, fontSize: 16, fontWeight: '700', lineHeight: 22 },
  savedCardHint: { color: colors.tealInk, fontSize: 12, lineHeight: 18, marginTop: 4, fontWeight: '700' },
  backLink: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 5 },
  sourceLink: { flexShrink: 1, color: colors.tealInk, fontWeight: '700', fontSize: 15 },
  articleMeta: { color: colors.tealInk, fontWeight: '700', fontSize: 13 },
  technicalCard: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 18, padding: 16, gap: 12 },
  compareTechnical: { gap: 8 },
  compareTechnicalToggle: { minHeight: 44, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  technicalHeading: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  technicalLabel: { flex: 1, color: colors.ink, fontSize: 13, lineHeight: 18 },
  root: { flex: 1, backgroundColor: colors.paper }, flex: { flex: 1 }, main: { flex: 1 },
  header: { width: '100%', maxWidth: 1180, alignSelf: 'center', paddingHorizontal: 20, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerChat: { minHeight: 44, borderRadius: 22, paddingHorizontal: 12, paddingVertical: 7 },
  headerText: { flex: 1 }, brandName: { color: colors.white, fontSize: 23, fontWeight: '900', letterSpacing: -0.8 },
  brandSubtitle: { fontSize: 11, marginTop: 3, color: '#B8C8D1' },
  catalogueHeader: { paddingHorizontal: 0, paddingTop: 18, alignSelf: 'center', width: '100%' },
  headingRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 17, backgroundColor: colors.navy, borderRadius: 20, borderWidth: 1, borderColor: colors.shellLine, padding: 18 },
  heroKicker: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 10 },
  orangeRule: { width: 21, height: 3, borderRadius: 2, backgroundColor: colors.accent },
  heroEyebrow: { flexShrink: 1, fontSize: 10, lineHeight: 16, letterSpacing: 1.1, fontWeight: '800', color: colors.teal },
  heroTitle: { fontSize: 30, lineHeight: 36, letterSpacing: -1.1, color: colors.white, fontWeight: '900' },
  heroAccent: { color: colors.accent },
  heroLead: { color: colors.shellText, fontSize: 13, lineHeight: 19, marginTop: 8 },
  eyebrow: { fontSize: 10, lineHeight: 16, letterSpacing: 1.7, fontWeight: '700', color: colors.muted },
  pageTitle: { fontSize: 25, lineHeight: 32, letterSpacing: -0.7, color: colors.ink, fontWeight: '800' },
  countBadge: { minWidth: 36, minHeight: 36, padding: 8, borderRadius: 12, backgroundColor: colors.teal, alignItems: 'center', justifyContent: 'center' }, countText: { color: colors.navy, fontWeight: '800', fontSize: 15 },
  searchRow: { flexDirection: 'row', gap: 10 }, searchBox: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 14, paddingRight: 3, borderWidth: 1, borderColor: colors.line, borderRadius: 14, backgroundColor: colors.white },
  searchInput: { flex: 1, minWidth: 0, color: colors.ink, fontSize: 15, paddingVertical: 12 },
  filterButton: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: colors.accent }, filterDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.navy, position: 'absolute', top: 8, right: 8 },
  chips: { gap: 8, paddingVertical: 12 }, resultRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 5, paddingBottom: 8 },
  resultLabel: { color: colors.shellText, fontSize: 12, fontWeight: '700' }, refreshButton: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 4 }, updatedLabel: { color: colors.shellText, fontSize: 11 },
  toolsShortcut: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, backgroundColor: colors.navyLight, borderWidth: 1, borderColor: colors.shellLine, borderRadius: 13, paddingHorizontal: 14, paddingVertical: 11, marginTop: 5 }, toolsShortcutText: { flex: 1, color: colors.white, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  list: { flex: 1, backgroundColor: colors.shell }, listContent: { paddingHorizontal: 20, paddingBottom: 20, gap: 16 }, cardRow: { gap: 16, alignItems: 'stretch' }, notices: { gap: 10 }, activeFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { backgroundColor: colors.white, borderRadius: 18, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
  cardFuel: { position: 'absolute', left: 12, top: 12, backgroundColor: colors.white, borderRadius: 20, paddingVertical: 6, paddingHorizontal: 11, maxWidth: '70%' }, cardFuelElectric: { backgroundColor: colors.teal }, cardFuelHybrid: { backgroundColor: colors.accent }, cardFuelText: { fontSize: 11, fontWeight: '800', color: colors.navy },
  cardFavorite: { position: 'absolute', top: 8, right: 8 }, cardMain: { flex: 1, padding: 17 }, cardBrand: { fontSize: 10, lineHeight: 14, letterSpacing: 1.8, fontWeight: '700', color: colors.muted },
  cardTitle: { fontSize: 19, lineHeight: 25, minHeight: 50, fontWeight: '700', letterSpacing: -0.5, color: colors.ink, marginTop: 6 },
  cardSpecs: { flexDirection: 'row', flexWrap: 'wrap', gap: 13, marginTop: 11, marginBottom: 17 }, smallSpec: { flexDirection: 'row', alignItems: 'center', gap: 5 }, cardSpecText: { fontSize: 12, color: colors.muted },
  cardBottom: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 'auto' }, cardPrice: { fontSize: 28, fontWeight: '900', color: colors.accentInk, letterSpacing: -0.8, flexShrink: 1, marginTop: 8 }, cardDetails: { color: colors.tealInk, fontWeight: '800', fontSize: 13 },
  compareButton: { minHeight: 44, borderTopWidth: 1, borderTopColor: '#EAF0EE', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, padding: 10 }, compareButtonActive: { backgroundColor: colors.greenLight }, compareButtonText: { fontSize: 12, color: colors.muted, fontWeight: '600' },
  listFooter: { fontSize: 12, color: colors.muted, lineHeight: 20, textAlign: 'center', paddingVertical: 14 }, catalogueFooter: { color: colors.shellText },
  pageContent: { width: '100%', maxWidth: 1180, alignSelf: 'center', padding: 22, paddingBottom: 32, gap: 14 }, lead: { color: colors.muted, fontSize: 16, lineHeight: 24, maxWidth: 590, marginBottom: 6 },
  compareScroller: { gap: 14, paddingBottom: 16 }, comparisonCard: { backgroundColor: colors.white, borderRadius: 18, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' }, compareBody: { padding: 16 },
  compareTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, compareBrand: { fontSize: 10, color: colors.muted, letterSpacing: 1.4, fontWeight: '700' }, compareTitle: { fontSize: 19, lineHeight: 25, minHeight: 75, fontWeight: '700', color: colors.ink, marginBottom: 12 },
  compareRow: { minHeight: 78, borderTopColor: colors.line, borderTopWidth: 1, paddingVertical: 13, gap: 6 }, compareRowLabel: { fontSize: 12, color: colors.muted }, compareRowValue: { fontSize: 16, lineHeight: 22, color: colors.ink, fontWeight: '600' }, comparePrice: { fontSize: 25, fontWeight: '800', lineHeight: 30, color: colors.accentInk },
  contactCard: { padding: 24, gap: 14, borderRadius: 20, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line }, contactAvatar: { width: 70, height: 70, borderRadius: 24, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  externalCard: { minHeight: 98, flexDirection: 'row', alignItems: 'center', gap: 13, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  externalIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: '#D8F5F1', alignItems: 'center', justifyContent: 'center' }, externalTitle: { color: colors.ink, fontSize: 17, lineHeight: 23, fontWeight: '700' }, externalDescription: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 4 }, externalHint: { color: colors.muted, fontSize: 12, lineHeight: 19, marginBottom: 6 },
  contactName: { color: colors.ink, fontSize: 24, fontWeight: '800', textAlign: 'center' }, contactNumber: { color: colors.muted, fontSize: 17, textAlign: 'center', marginBottom: 7 }, infoCard: { flexDirection: 'row', gap: 13, paddingVertical: 12 }, infoTitle: { color: colors.ink, fontSize: 15, fontWeight: '700', marginBottom: 5 }, infoCopy: { color: colors.muted, fontSize: 14, lineHeight: 22 },
  tabBar: { backgroundColor: colors.navy, borderTopWidth: 1, borderTopColor: colors.shellLine, paddingTop: 8, flexDirection: 'row', gap: 4 }, tabItem: { flex: 1, minHeight: 54, borderRadius: 13, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, gap: 4 }, tabItemActive: { backgroundColor: colors.navyLight }, tabLabel: { fontSize: 10, color: colors.shellText, fontWeight: '600' }, tabLabelActive: { color: colors.teal, fontWeight: '800' }, tabBadge: { position: 'absolute', right: -10, top: -5, minWidth: 16, height: 16, paddingHorizontal: 3, backgroundColor: colors.accent, borderRadius: 8, alignItems: 'center', justifyContent: 'center' }, tabBadgeText: { fontSize: 9, fontWeight: '800', color: colors.navy },
  toast: { position: 'absolute', alignSelf: 'center', backgroundColor: colors.navy, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 18, maxWidth: '90%', zIndex: 5 }, toastText: { color: colors.white, fontSize: 13, textAlign: 'center' },
  modalRoot: { flex: 1, backgroundColor: colors.paper }, modalHeader: { paddingHorizontal: 18, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: colors.line, backgroundColor: colors.white }, modalTitle: { flex: 1, fontSize: 17, lineHeight: 23, fontWeight: '700', color: colors.ink }, inlineActions: { flexDirection: 'row', gap: 5 }, modalFooter: { padding: 18, gap: 7, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.line },
  filterContent: { padding: 22, gap: 15 }, sectionTitle: { color: colors.ink, fontSize: 18, fontWeight: '700', marginTop: 5 }, wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 }, sortOptions: { backgroundColor: colors.white, borderRadius: 14, borderWidth: 1, borderColor: colors.line, overflow: 'hidden', marginBottom: 12 }, sortOption: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, gap: 12 }, sortLabel: { fontSize: 15, color: colors.ink, flex: 1 },
  priceNote: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  descriptionBlock: { gap: 8 }, descriptionText: { color: colors.ink, fontSize: 15, lineHeight: 23 },
  detailContent: { width: '100%', maxWidth: 850, alignSelf: 'center', paddingBottom: 14 }, detailBody: { padding: 22, gap: 17 }, detailBrandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }, fuelText: { color: colors.green, fontSize: 12, fontWeight: '600' }, detailTitle: { fontSize: 28, lineHeight: 35, fontWeight: '800', color: colors.ink, letterSpacing: -0.7 }, detailPrice: { fontSize: 36, lineHeight: 44, fontWeight: '800', color: colors.accentInk, letterSpacing: -1 },
  specsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 }, spec: { flexGrow: 1, flexBasis: '44%', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 15, gap: 7 }, specLabel: { color: colors.muted, fontSize: 12 }, specValue: { color: colors.ink, fontSize: 16, lineHeight: 23, fontWeight: '700' }, detailNote: { color: colors.muted, fontSize: 12, lineHeight: 19 }, whatsappHint: { color: colors.muted, fontSize: 11, textAlign: 'center' },
});
