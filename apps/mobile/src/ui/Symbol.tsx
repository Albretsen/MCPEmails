import { SymbolView as NativeSymbol, type SymbolViewProps } from 'expo-symbols';

export type { SymbolViewProps };

// Icons repeat what their label already says. `accessible={false}` alone does
// not silence them: a row reads the system name of every image inside it
// ("bin, Delete account") unless the image is hidden from accessibility.
export function SymbolView(props: SymbolViewProps) {
  return <NativeSymbol {...props} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;
}
