import { memo } from 'react';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import type { Step } from './model';

// A short story in the same paper and ink as the first-run examples.
export const SetupArt = memo(function SetupArt({ step, size }: { step: Step; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessible={false}>
      <Defs>
        <LinearGradient id="ink" x1=".3" y1="0" x2=".7" y2="1">
          <Stop stopColor="#68baff" /><Stop offset="1" stopColor="#2753dd" />
        </LinearGradient>
        <LinearGradient id="paper" x1=".5" y1="0" x2=".3" y2="1">
          <Stop stopColor="#fff" /><Stop offset="1" stopColor="#bfdfff" />
        </LinearGradient>
      </Defs>
      {step === 'mailbox' && <G transform="rotate(-7 32 33)">
        <Path d="M6 25 28 8q4-3 8 0l22 17v24q0 5-5 5H11q-5 0-5-5Z" fill="#2553bd" />
        <Rect x="13" y="12" width="38" height="34" rx="4" fill="url(#paper)" />
        <Path d="M21 20h11m-11 7h22" stroke="#78aff9" strokeLinecap="round" strokeWidth="3" />
        <Path d="m6 25 26 16 26-16v24q0 5-5 5H11q-5 0-5-5Z" fill="url(#ink)" />
        <Path d="m8 52 19-14q5-4 10 0l19 14q-1 2-5 2H13q-4 0-5-2" fill="#366fe7" />
        <Path d="m9 51 19-14q4-3 8 0l19 14" stroke="#83c2ff" strokeWidth="1.5" fill="none" />
      </G>}
      {step === 'assistant' && <>
        <Path d="M13 9h25q8 0 8 8v13q0 8-8 8H22L11 47v-9q-6-2-6-8V17q0-8 8-8" fill="url(#ink)" />
        <Path d="M14 18h22m-22 7h10" stroke="white" strokeLinecap="round" strokeWidth="3" />
        <Path d="M33 26h19q8 0 8 8v9q0 6-6 7v7l-9-7H33q-8 0-8-8v-8q0-8 8-8" fill="url(#paper)" stroke="#7daef3" />
        {[35,42,49].map(x => <Circle key={x} cx={x} cy="38" r="2.1" fill="#356bdb" />)}
      </>}
      {step === 'approvals' && <>
        <Rect x="14" y="4" width="33" height="56" rx="8" fill="url(#ink)" />
        <Rect x="17" y="7" width="27" height="50" rx="6" fill="url(#paper)" />
        <Path d="M27 11h7m-8 41h9" stroke="#3363cb" strokeLinecap="round" strokeWidth="2.5" />
        <Circle cx="44" cy="35" r="15" fill="#00a687" />
        <Path d="m36 35 5 5 10-11" stroke="white" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3.5" fill="none" />
      </>}
    </Svg>
  );
});
