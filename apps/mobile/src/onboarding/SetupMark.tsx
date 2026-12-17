import { SymbolView } from 'expo-symbols';
import { Image, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useAttention } from '../attention/theme';
import type { Assistant } from './model';
import { paths } from './marks/paths';

const images = {
  gmail: require('./marks/gmail.png'),
  outlook: require('./marks/outlook.png'),
  icloud: require('./marks/icloud.png'),
  'Claude Code': require('./marks/claudecode.png'),
  Codex: require('./marks/codex.png'),
  'Gemini CLI': require('./marks/gemini.png'),
};

const vectors = {
  Claude: paths.claude,
  ChatGPT: paths.chatgpt,
  Cursor: paths.cursor,
  'VS Code': paths.vscode,
  Other: paths.mcp,
};

export type MailProvider = 'gmail' | 'outlook' | 'icloud' | 'imap';

function isVector(name: Assistant | MailProvider): name is keyof typeof vectors {
  return Object.hasOwn(vectors, name);
}

export function SetupMark({ name }: { name: Assistant | MailProvider }) {
  const air = useAttention();
  const size = name === 'gmail' || name === 'outlook' ? 32 : name === 'icloud' ? 28 : 24;
  const color = name === 'Claude' ? '#D97757' : name === 'VS Code' ? '#0078D4' : air.dark ? '#fff' : '#000';
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}>
      {name === 'imap' ? <SymbolView name={{ ios: 'at', android: 'alternate_email' }} size={25} tintColor={air.blue} />
        : isVector(name) ? <Svg width={size} height={size} viewBox={vectors[name].viewBox}>
          <Path d={vectors[name].d} fill={color} fillRule={name === 'Other' ? 'evenodd' : 'nonzero'} />
        </Svg> : <Image source={images[name]} resizeMode="contain" style={{ width: size, height: size }} />}
    </View>
  );
}
