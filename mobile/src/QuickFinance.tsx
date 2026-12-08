import React, { useEffect, useRef } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Vehicle } from './catalogue';
import { Button, colors, Icon } from './ui';
import { financeListingUrl, monthlySavings, QUICK_TERMS, type QuickTerm } from './quick-finance';
const euro=new Intl.NumberFormat('pt-PT',{minimumFractionDigits:2,maximumFractionDigits:2});

export function QuickFinance({vehicle,hasPriceNote,months,onChangeTerm,onOpenFull}:{
  hasPriceNote:boolean;vehicle:Vehicle;months:QuickTerm;onChangeTerm:(months:QuickTerm)=>void;onOpenFull:(url:string)=>void;
}){
  const index=QUICK_TERMS.indexOf(months);
  const trackWidth=useRef(1),gestureStart=useRef(index),indexRef=useRef(index),onTermRef=useRef(onChangeTerm);
  useEffect(()=>{indexRef.current=index;onTermRef.current=onChangeTerm;},[index,onChangeTerm]);
  const chooseIndex=(value:number)=>{
    const next=Math.max(0,Math.min(QUICK_TERMS.length-1,value));
    indexRef.current=next;onTermRef.current(QUICK_TERMS[next]);
  };
  const responder=useRef(PanResponder.create({
    onStartShouldSetPanResponder:()=>true,onMoveShouldSetPanResponder:()=>true,
    onPanResponderGrant:event=>{
      const relative=event.nativeEvent.locationX/Math.max(1,trackWidth.current);
      const next=Math.round(relative*(QUICK_TERMS.length-1));gestureStart.current=next;chooseIndex(next);
    },
    onPanResponderMove:(_,gesture)=>chooseIndex(gestureStart.current+Math.round(gesture.dx/Math.max(1,trackWidth.current)*(QUICK_TERMS.length-1))),
  })).current;
  const selectedPosition=index/(QUICK_TERMS.length-1)*100;
  const value=monthlySavings(vehicle.price,0,months);
  return <View style={s.card}>
    <View style={s.heading}><View style={s.headingIcon}><Icon name="calculator-outline" size={19} color={colors.green}/></View>
      <View style={s.headingCopy}><Text style={s.title}>Planeador de orçamento</Text><Text style={s.subtitle}>Objetivo de poupança para compra a pronto</Text></View>
    </View>
    <View style={s.amountRow}><Text style={s.amountLabel}>Objetivo de poupança mensal</Text>
      <View style={s.amountValue}><Text accessibilityLiveRegion="polite" style={s.payment}>{value===null?'—':euro.format(value)+' €'}</Text>{value!==null&&<Text style={s.perMonth}>/mês</Text>}</View>
    </View>
    <Text style={s.quoteDetail}>Preço da viatura: {euro.format(vehicle.price)} € · {months} meses</Text>
    {hasPriceNote&&<Text style={s.disclaimer}>As despesas indicadas junto ao preço não estão incluídas neste cálculo.</Text>}
    <Text style={s.termLabel}>Período de poupança: <Text style={s.termSelected}>{months} meses</Text></Text>
    <View style={s.slider} onLayout={event=>{trackWidth.current=event.nativeEvent.layout.width;}}
      accessibilityRole="adjustable" accessibilityLabel="Período de poupança"
      accessibilityValue={{min:60,max:120,now:months,text:months+' meses'}}
      accessibilityActions={[{name:'increment',label:'Período seguinte'},{name:'decrement',label:'Período anterior'}]}
      onAccessibilityAction={event=>{if(event.nativeEvent.actionName==='increment')chooseIndex(indexRef.current+1);if(event.nativeEvent.actionName==='decrement')chooseIndex(indexRef.current-1);}} {...responder.panHandlers}>
      <View pointerEvents="none" style={s.sliderBackground}/><View pointerEvents="none" style={[s.sliderFilled,{width:`${selectedPosition}%`}]}/><View pointerEvents="none" style={[s.sliderThumb,{left:`${selectedPosition}%`}]}/>
    </View>
    <View style={s.terms}>{QUICK_TERMS.map((term,position)=><Pressable key={term} onPress={()=>chooseIndex(position)} accessibilityRole="button" accessibilityState={{selected:index===position}} accessibilityLabel={'Poupar durante '+term+' meses'} style={s.termTouch}><Text style={[s.termValue,index===position&&s.termActive]}>{term}</Text></Pressable>)}</View>
    <Text style={s.disclaimer}>Divisão do preço a pronto pelo período escolhido, arredondada ao cêntimo superior. Não é uma prestação de crédito nem uma oferta de financiamento. Não inclui despesas adicionais ou custos de crédito.</Text>
    <View style={s.simulatorAction}><Button title="Abrir planeador de orçamento" icon="calculator-outline" variant="secondary" onPress={()=>onOpenFull(financeListingUrl(vehicle.id,months))}/><Text style={s.simulatorHint}>Consulta a ficha oficial do EletriGO.</Text></View>
  </View>;
}

const s = StyleSheet.create({
  card: { padding: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white,
    borderRadius: 18, gap: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headingIcon: { width: 32, height: 32, borderRadius: 11, justifyContent: 'center', alignItems: 'center',
    backgroundColor: colors.greenLight },
  headingCopy: { flex: 1 },
  title: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  subtitle: { color: colors.muted, fontSize: 11, marginTop: 3 },
  amountRow: { gap: 3, paddingVertical: 2 },
  amountLabel: { color: colors.muted, fontSize: 12 },
  amountValue: { flexDirection: 'row', alignItems: 'baseline', gap: 6, minHeight: 34 },
  payment: { color: colors.accentInk, fontSize: 28, fontWeight: '900', letterSpacing: -0.5 },
  perMonth: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  termLabel: { fontSize: 12, color: colors.muted, marginTop: 2 },
  termSelected: { fontSize: 13, fontWeight: '800', color: colors.navy },
  slider: { height: 44, justifyContent: 'center', marginHorizontal: 10 },
  sliderBackground: { height: 6, backgroundColor: colors.line, borderRadius: 6 },
  sliderFilled: { position: 'absolute', height: 6, backgroundColor: colors.tealInk, borderRadius: 6 },
  sliderThumb: { position: 'absolute', width: 25, height: 25, borderRadius: 13,
    backgroundColor: colors.white, borderWidth: 3, borderColor: colors.tealInk,
    transform: [{ translateX: -12.5 }], shadowColor: colors.navy, shadowOpacity: 0.15,
    shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  terms: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -7 },
  termTouch: { minWidth: 48, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  termValue: { fontSize: 12, color: colors.muted, fontWeight: '600' },
  termActive: { color: colors.tealInk, fontWeight: '800' },
  disclaimer: { fontSize: 12, lineHeight: 17, color: colors.muted },
  simulatorAction: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10, gap: 6 },
  simulatorHint: { color: colors.muted, fontSize: 12, lineHeight: 17, textAlign: 'center' },
  quoteDetails: { gap: 4 },
  quoteDetail: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  retry: { minHeight: 44, justifyContent: 'center' },
  openText: { color: colors.green, fontSize: 13, fontWeight: '700', flexShrink: 1 },
});
