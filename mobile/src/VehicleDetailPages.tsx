import React from 'react';
import { StyleSheet, View } from 'react-native';

/** Keep the vehicle's gallery and scroll view alive while a secondary page is open.
 * Opacity preserves layout; display:none would collapse the scroll/pager viewport.
 * The native Modal remains owned by App, so no additional Modal is presented.
 */
export function VehicleDetailPages({ showVehicle, children, overlay }: {
  showVehicle: boolean; children: React.ReactNode; overlay: React.ReactNode;
}) {
  return <View style={s.root}>
    <View collapsable={false} style={[s.page, !showVehicle && s.hidden]}
      pointerEvents={showVehicle ? 'auto' : 'none'}
      accessibilityElementsHidden={!showVehicle}
      importantForAccessibility={showVehicle ? 'auto' : 'no-hide-descendants'}>
      {children}
    </View>
    {!showVehicle && <View style={s.page}>{overlay}</View>}
  </View>;
}

const s = StyleSheet.create({
  root: { flex: 1 },
  page: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  hidden: { opacity: 0 },
});
