import { AlertHost } from '../ui/AlertHost';
import { useIsFocused } from '@react-navigation/native';
import { createContext, useCallback, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { topBannerLayer, type Layer } from './bannerTransition';

type Register = (layer: Layer) => () => void;

export const BannerLayer = createContext<{ register: Register; top?: Layer; banner: ReactNode } | null>(null);

// UIKit sheets and RN Modal windows cover siblings of the navigator. Only
// their foremost host should render or announce a new request.
export function useBannerLayers() {
  const [layers, setLayers] = useState<Layer[]>([]);
  const register = useCallback<Register>(layer => {
    setLayers(old => [...old, layer]);
    return () => setLayers(old => old.filter(item => item.id !== layer.id));
  }, []);
  return { register, top: topBannerLayer(layers) };
}

/** In a form or a question that covers the app. A new request waits until it is closed, so nothing lies over its
 * Cancel and Save. A request that is a sheet (`modal={false}`) shows the card itself. */
export function SheetBanner({ modal = true }: { modal?: boolean }) {
  const context = useContext(BannerLayer);
  const register = context?.register;
  const [id] = useState(() => Symbol());
  useLayoutEffect(() => register?.({ id, modal }), [register, id, modal]);
  return !modal && context?.top?.id === id ? context.banner : null;
}

export function RequestBanner() {
  return useIsFocused() ? <><SheetBanner modal={false} /><AlertHost sheet /></> : null;
}
