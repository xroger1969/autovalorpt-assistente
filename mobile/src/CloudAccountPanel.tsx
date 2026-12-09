import React from 'react';
import {Alert,StyleSheet,Text,View} from 'react-native';
import {Button,Notice,colors} from './ui';
import {GUARDADOS_URL,sharedQuery,sharedSearchLabel,sharedSearchUrl} from './cloud-guardados';
import type {CloudGuardados} from './useCloudGuardados';
import type {SavedSearch} from './saved-searches';
import type {Vehicle} from './catalogue';
export function CloudAccountPanel({cloud,favorites,searches,items,open,onVehicle,currentSearch}:{
 cloud:CloudGuardados;favorites:string[];searches:SavedSearch[];items:Vehicle[];open:(url:string)=>void;onVehicle:(id:string)=>void;currentSearch?:SavedSearch;
}){
 const selection=cloud.selection,q=currentSearch?sharedQuery(currentSearch):'';
 return <View style={s.card}>
  <Text accessibilityRole="header" style={s.title}>A tua conta EletriGO</Text>
  <Text style={s.text}>Liga a conta para partilhar favoritos e pesquisas com o site. Não precisas de conta para consultar os anúncios ou usar os guardados locais.</Text>
  {cloud.error&&<Notice warning message={cloud.error}/>}
  {!selection&&!cloud.pairing&&<Button title="Ligar conta EletriGO" disabled={cloud.busy} onPress={()=>void cloud.begin()}/>}
  {!selection&&cloud.pairing&&<>
   <Text style={s.text}>Código de ligação (válido por 10 minutos). Introduz este código apenas no portal oficial.</Text>
   <Text selectable accessibilityLabel="Código de ligação" style={s.code}>{cloud.pairing.code}</Text>
   <Button title="Autorizar no portal" onPress={()=>open(cloud.pairing!.url)} disabled={cloud.busy}/>
   <Button title="Confirmar ligação" variant="secondary" onPress={()=>void cloud.refresh()} disabled={cloud.busy}/>
   <Button title="Cancelar ligação" variant="secondary" onPress={()=>void cloud.disconnect()}/>
  </>}
  {selection&&<>
   <Text style={s.title}>{selection.account.name||'Conta ligada'}</Text>
   <Text style={s.text}>{selection.favorites.length} favoritos · {selection.searches.length} pesquisas partilhadas. A ligação é temporária (até 12 horas) e não guarda a palavra-passe.</Text>
   <Button title="Atualizar guardados e avisos" disabled={cloud.busy} onPress={()=>void cloud.refresh()}/>
   <Button title="Importar favoritos e pesquisas locais" variant="secondary" disabled={cloud.busy} onPress={()=>Alert.alert('Juntar guardados à conta','A seleção local permanece neste dispositivo. Só serão importados favoritos e pesquisas, não o histórico de alertas.',[{text:'Cancelar',style:'cancel'},{text:'Importar',onPress:()=>void cloud.change({action:'import',favorites,searches:[...new Set(searches.map(sharedQuery).filter(Boolean))]})}])}/>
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
   <Button title="Desligar conta neste dispositivo" variant="secondary" onPress={()=>void cloud.disconnect()}/>
  </>}
  <Button title="Abrir a minha conta no portal" variant="secondary" onPress={()=>open('https://eletrigo.pt/conta')}/>
  <Button title="Apagar a minha conta EletriGO" variant="secondary" onPress={()=>open('https://eletrigo.pt/apagar-conta')}/>
  <Button title="Gerir guardados no site" variant="secondary" onPress={()=>open(GUARDADOS_URL)}/>
 </View>;
}
const s=StyleSheet.create({card:{gap:10,padding:16,backgroundColor:colors.white,borderWidth:1,borderColor:colors.line,borderRadius:18},title:{fontSize:18,fontWeight:'700',color:colors.ink},subtitle:{fontSize:16,fontWeight:'700',color:colors.ink},text:{color:colors.muted,lineHeight:21,fontSize:14},code:{fontSize:28,fontWeight:'800',color:colors.navy,letterSpacing:2},search:{borderTopColor:colors.line,borderTopWidth:1,paddingTop:12,gap:8}});
