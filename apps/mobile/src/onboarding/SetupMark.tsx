import { SymbolView } from '../ui/Symbol';
import { Image, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useAttention } from '../attention/theme';
import type { Assistant } from './model';
import { iconScale } from '../ui/scale.ts';
import { CLIENT_LOGOS as logos } from '../../../web/components/dashboard/clientLogos.js';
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
  Claude: logos.claude,
  ChatGPT: logos.chatgpt,
  Cursor: logos.cursor,
  'VS Code': logos.vscode,
  Muse: logos.muse, Windsurf: logos.windsurf, Zed: logos.zed, Raycast: logos.raycast,
  Warp: logos.warp, Cline: logos.cline, JetBrains: logos.jetbrains, 'API / curl': logos.curl,
  Other: paths.mcp,
};

export type MailProvider = 'gmail' | 'outlook' | 'icloud' | 'imap';

function isVector(name: Assistant | MailProvider): name is keyof typeof vectors {
  return Object.hasOwn(vectors, name);
}

export function SetupMark({ name, large }: { name: Assistant | MailProvider; large?: boolean }) {
  const air = useAttention();
  // Beside text it grows like any icon.
  const grown = iconScale(useWindowDimensions().fontScale);
  const size = large ? 42 : grown * (name === 'gmail' || name === 'outlook' ? 32 : name === 'icloud' ? 28 : 24);
  const box = large ? 48 : 32 * grown;
  const colors: Partial<Record<Assistant | MailProvider, string>> = {
    Claude: '#D97757', 'VS Code': '#0078D4', Muse: '#0866FF', Zed: '#2673DF', Raycast: '#FF6363', Warp: '#01A4FF',
  };
  const color = colors[name] ?? (air.dark ? '#fff' : '#000');
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: box, height: box, alignItems: 'center', justifyContent: 'center' }}>
      {name === 'imap' ? <SymbolView name={{ ios: 'at', android: 'alternate_email' }} size={25} tintColor={air.blue} />
        : isVector(name) ? <Svg width={size} height={size} viewBox={vectors[name].viewBox}>
          <Path d={vectors[name].d} fill={color} fillRule={name === 'Other' ? 'evenodd' : 'nonzero'} />
        </Svg> : <Image source={images[name]} resizeMode="contain" style={{ width: size, height: size }} />}
    </View>
  );
}
