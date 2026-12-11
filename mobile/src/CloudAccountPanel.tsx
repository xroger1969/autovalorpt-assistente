import React from 'react';
import {Alert,StyleSheet,Text,View} from 'react-native';
import {Button,Notice,colors} from './ui';
import {GUARDADOS_URL,prepareSharedSearchImport,sharedQuery,sharedSearchLabel,sharedSearchUrl} from './cloud-guardados';
import {PORTAL_ACCOUNT_ROUTES} from './portal';
import type {CloudGuardados} from './useCloudGuardados';
import {savedSearchIntervalError,type SavedSearch} from './saved-searches';
import type {Vehicle} from './catalogue';
import {accountFavoriteRows} from './favorite-management';
export function CloudAccountPanel({cloud,favorites,searches,items,open,onVehicle,currentSearch,showTitle=true,catalogueConfirmed=false}:{
 cloud:CloudGuardados;favorites:string[];searches:SavedSearch[];items:Vehicle[];open:(url:string)=>void;onVehicle:(id:string)=>void;currentSearch?:SavedSearch;showTitle?:boolean;catalogueConfirmed?:boolean;
}){
 const selection=cloud.selection,q=currentSearch?sharedQuery(currentSearch):'';
 const intervalError=currentSearch?savedSearchIntervalError(currentSearch):null;
 const importLocal=()=>{
  const imported=prepareSharedSearchImport(searches,selection?.searches.map(search=>search.query));
  const skipped=imported.skipped?`\n\n${imported.skipped===1?'Uma pesquisa fica apenas neste dispositivo.':imported.skipped+' pesquisas ficam apenas neste dispositivo.'} As pesquisas limitadas aos favoritos locais, os filtros incompatíveis e as pesquisas sem espaço na conta não são importados. A conta permite até 12 pesquisas.`:'';
  if(!favorites.length&&!imported.queries.length){Alert.alert('Nada para importar','Não existem novos favoritos ou pesquisas compatíveis para juntar à conta. Os guardados locais foram mantidos.'+skipped);return;}
  Alert.alert('Juntar guardados à conta',`${favorites.length} favoritos e ${imported.queries.length} pesquisas serão enviados. A seleção local permanece neste dispositivo. O histórico de alertas não é importado.`+skipped,
   [{text:'Cancelar',style:'cancel'},{text:'Importar',onPress:()=>void cloud.change({action:'import',favorites,searches:imported.queries})}]);
 };
 return <View style={s.card}>
  {showTitle&&<Text accessibilityRole="header" style={s.title}>Favoritos e pesquisas da conta</Text>}
  <Text style={s.text}>Liga os teus guardados ao site EletriGO. Esta ligação não dá acesso à administração nem à gestão de anúncios. Podes consultar e comparar viaturas sem conta.</Text>
  {cloud.error&&<Notice warning message={cloud.error}/>}
  {!selection&&!cloud.pairing&&<Button title="Ligar os meus guardados" disabled={cloud.busy} onPress={()=>void cloud.begin()}/>}
  {!selection&&cloud.pairing&&<>
   <Text style={s.text}>1. Autoriza no portal com este código (válido por 10 minutos). 2. Regressa à aplicação e confirma a ligação.</Text>
   <Text selectable accessibilityLabel="Código de ligação" style={s.code}>{cloud.pairing.code}</Text>
   <Button title="Autorizar no portal" onPress={()=>open(cloud.pairing!.url)} disabled={cloud.busy}/>
   <Button title="Confirmar ligação" variant="secondary" onPress={()=>void cloud.refresh()} disabled={cloud.busy}/>
   <Button title="Cancelar ligação" variant="secondary" onPress={()=>void cloud.disconnect()}/>
  </>}
  {selection&&<>
   <Text style={s.title}>{selection.account.name||'Conta ligada'}</Text>
   <Text style={s.text}>{selection.favorites.length} favoritos · {selection.searches.length} pesquisas partilhadas. A ligação é temporária (até 12 horas) e não guarda a palavra-passe.</Text>
   <Button title="Atualizar guardados e avisos" disabled={cloud.busy} onPress={()=>void cloud.refresh()}/>
   <Button title="Importar favoritos e pesquisas locais" variant="secondary" disabled={cloud.busy} onPress={importLocal}/>
   <Text style={s.title}>Favoritos ({selection.favorites.length})</Text>
   {!selection.favorites.length&&<Text style={s.text}>Ainda não tens favoritos nesta conta.</Text>}
   {accountFavoriteRows(selection.favorites,items,catalogueConfirmed).map(favorite=><View key={favorite.id} style={s.search}>
     <Button title={favorite.title} variant="secondary" onPress={()=>onVehicle(favorite.id)}/>
     {favorite.status!=='available'&&<Text style={s.text}>{favorite.status==='missing'?'Ficha não encontrada no catálogo atual.':'Disponibilidade por confirmar.'}</Text>}
     <Button title="Retirar da conta" variant="secondary" disabled={cloud.busy} onPress={()=>void cloud.change({action:'favorite',id:favorite.id,saved:false})}/>
   </View>)}
   {intervalError&&<Notice warning message={intervalError}/>}
   {q&&<Button title="Guardar pesquisa atual na conta" disabled={cloud.busy} variant="secondary" onPress={()=>void cloud.change({action:'save',query:q})}/>}
   <Text style={s.title}>Pesquisas e avisos da conta</Text>
   <Text style={s.text}>Os avisos de novas viaturas são atualizados ao consultar a conta, sem push ou e-mail. Os alertas locais de preços e disponibilidade continuam separados.</Text>
   {selection.searches.map(search=><View key={search.query} style={s.search}>
     <Text style={s.subtitle}>{sharedSearchLabel(search.query)}</Text>
     <Text style={s.text}>{search.enabled?search.unread.length+' novidade(s)':'Aviso desativado'}</Text>
     <Button title="Abrir pesquisa no EletriGO" variant="secondary" onPress={()=>open(sharedSearchUrl(search.query))}/>
     <Button title={search.enabled?'Desativar aviso':'Ativar aviso'} disabled={cloud.busy} variant="secondary" onPress={()=>void cloud.change({action:search.enabled?'disable':'enable',query:search.query})}/>
     {search.unread.slice(0,20).map(id=><Button key={id} title={items.find(v=>v.id===id||v.aliases?.includes(id))?.title||'Ver viatura'} variant="secondary" onPress={()=>onVehicle(id)}/>)}
     {search.unread.length>0&&<Button title="Marcar novidades como vistas" variant="secondary" disabled={cloud.busy} onPress={()=>void cloud.change({action:'read',query:search.query})}/>}
     <Button title="Retirar pesquisa da conta" variant="secondary" disabled={cloud.busy} onPress={()=>void cloud.change({action:'remove',query:search.query})}/>
   </View>)}
   <Button title="Desligar guardados neste dispositivo" variant="secondary" onPress={()=>void cloud.disconnect()}/>
   <Button title="Apagar guardados da conta" variant="secondary" disabled={cloud.busy} onPress={()=>Alert.alert('Apagar guardados da conta','Apagar todos os favoritos e pesquisas partilhados desta conta? Os guardados locais continuam no dispositivo.',[{text:'Cancelar',style:'cancel'},{text:'Apagar',style:'destructive',onPress:()=>void cloud.change({action:'clear'})}])}/>
  </>}
  <Button title="Áreas EletriGO e gestão da conta" variant="secondary" onPress={()=>open(PORTAL_ACCOUNT_ROUTES.entry)}/>
  <Button title="Gerir guardados no site" variant="secondary" onPress={()=>open(GUARDADOS_URL)}/>
 </View>;
}
const s=StyleSheet.create({card:{gap:10,padding:16,backgroundColor:colors.white,borderWidth:1,borderColor:colors.line,borderRadius:18},title:{fontSize:18,fontWeight:'700',color:colors.ink},subtitle:{fontSize:16,fontWeight:'700',color:colors.ink},text:{color:colors.muted,lineHeight:21,fontSize:14},code:{fontSize:28,fontWeight:'800',color:colors.navy,letterSpacing:2},search:{borderTopColor:colors.line,borderTopWidth:1,paddingTop:12,gap:8}});
