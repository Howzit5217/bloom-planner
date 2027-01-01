import { createContext, useContext, type ComponentRef, type Ref } from 'react';
import { TextInput, type TextInputProps } from 'react-native';
import { TextInput as GestureTextInput } from 'react-native-gesture-handler';

/** Whether the page is pulled down by a gesture of its own (Home on Android): set by Screen. */
const PulledPage = createContext(false);
export const PulledPageProvider = PulledPage.Provider;

/**
 * The box you type in. On a page with its own pull-down gesture it's the gesture handler's, as a touch
 * starting on Android's own box stopped the pull. Anywhere else that one kept the touch to itself, and
 * a swipe starting on it never scrolled the page or the sheet; Android's own lets it go.
 */
export function TextBox(props: TextInputProps & { ref?: Ref<ComponentRef<typeof TextInput>> }) {
  return useContext(PulledPage) ? <GestureTextInput {...props} /> : <TextInput {...props} />;
}
