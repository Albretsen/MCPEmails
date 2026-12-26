import { SymbolView as NativeSymbol, type SymbolViewProps } from 'expo-symbols';
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { Platform, type TextProps, useWindowDimensions } from 'react-native';
import { iconScale } from './scale.ts';

export type { SymbolViewProps };

// iOS draws a picture. Android draws a letter from an icon font inside a box of
// fixed size, so the phone's text size made the letter outgrow its box and get
// cut off. The package has no setting for it. Its component is called as a
// hook here to reach that one letter and keep it at the size asked for.
function useAndroidSymbol(props: SymbolViewProps) {
  const box = NativeSymbol(props) as ReactElement<{ children?: ReactNode }>;
  const letter = box.props.children;
  return isValidElement<TextProps>(letter) ? cloneElement(box, undefined, cloneElement(letter, { allowFontScaling: false })) : box;
}

function AndroidSymbol(props: SymbolViewProps) {
  return useAndroidSymbol(props);
}

const Drawn = Platform.OS === 'android' ? AndroidSymbol : NativeSymbol;

/** An icon grows with the text beside it, box and all, up to a limit. `fixed`: it is in a bar, which doesn't grow either. */
export function SymbolView({ fixed, size = 24, ...props }: SymbolViewProps & { fixed?: boolean }) {
  const { fontScale } = useWindowDimensions();
  // Icons repeat what their label already says. `accessible={false}` alone does
  // not silence them: a row reads the system name of every image inside it
  // ("bin, Delete account") unless the image is hidden from accessibility.
  return <Drawn {...props} size={fixed ? size : size * iconScale(fontScale)}
    accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;
}
