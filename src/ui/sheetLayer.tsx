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

/** The sheets themselves, last in the app so they cover everything else. */
export function SheetLayer() {
  const sheets = useLayer((s) => s.sheets);
  if (!sheets.length) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {sheets.map((s) => (
        <Fragment key={s.id}>{s.node}</Fragment>
      ))}
    </View>
  );
}
