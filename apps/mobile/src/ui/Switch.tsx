import { Platform, Switch as NativeSwitch, type SwitchProps } from 'react-native';
import { useAir } from './Air';

/** The system's own switch. Android paints it teal unless told otherwise, so there it gets the brand blue. */
export function Switch(props: SwitchProps) {
  const { blue } = useAir();
  const [thumb, track] = props.disabled ? ['80', '33'] : ['', '66'];
  return <NativeSwitch {...props} {...Platform.OS === 'android' && props.value &&
    { thumbColor: blue + thumb, trackColor: { true: blue + track } }} />;
}
