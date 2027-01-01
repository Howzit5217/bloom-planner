import { Fragment, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { create } from 'zustand';

/**
 * Where the bottom sheets are drawn on Android: over the whole app, in its own window. As windows of
 * their own (React Native's Modal) they missed the keyboard going away and stayed up in mid-air, since
 * the phone tells only the app's window about it.
 */
const useLayer = create<{ sheets: { id: string; node: ReactNode }[] }>(() => ({ sheets: [] }));

/** Shows a sheet, or its latest contents. */
export const putSheet = (id: string, node: ReactNode) =>
  useLayer.setState(({ sheets }) => ({ sheets: sheets.some((s) => s.id === id) ? sheets.map((s) => (s.id === id ? { id, node } : s)) : [...sheets, { id, node }] }));

export const dropSheet = (id: string) => {
  if (useLayer.getState().sheets.some((s) => s.id === id)) useLayer.setState(({ sheets }) => ({ sheets: sheets.filter((s) => s.id !== id) }));
};

/** Whether a sheet is up now: the page behind it then leaves the keyboard to the sheet. */
export const sheetUp = () => useLayer.getState().sheets.length > 0;
export const useSheetUp = () => useLayer((s) => s.sheets.length > 0);

/**
 * The sheet on show, last in the app so it covers everything else. One at a time: another that opens
 * meanwhile (an update found while yesterday is being logged) waits until this one has gone.
 */
export function SheetLayer() {
  const sheet = useLayer((s) => s.sheets[0]);
  if (!sheet) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Fragment key={sheet.id}>{sheet.node}</Fragment>
    </View>
  );
}
