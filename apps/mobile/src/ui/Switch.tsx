import { Platform, Switch as NativeSwitch, type SwitchProps } from 'react-native';
import { useAir } from './Air';

/** The system's own switch. Android paints it teal, and nearly invisible when off in the dark, unless told otherwise. */
export function Switch(props: SwitchProps) {
  const { blue, dark } = useAir();
  if (Platform.OS !== 'android') return <NativeSwitch {...props} />;
  const [thumb, track] = props.disabled ? ['80', '33'] : ['', '66'];
  return <NativeSwitch {...props} trackColor={{ true: blue + track, false: dark ? '#536782' : undefined }}
    thumbColor={props.value ? blue + thumb : undefined} />;
}
