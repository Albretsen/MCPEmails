import { copy } from "./copy"

const range = (n: number) => Array.from({ length: n }, (_, i) => i)
const plane = "matrix(1 .52 -1 .52 342 314)"
const turns = [0, 90, 180, 270]
const [protocol, revision, mail, rx, tx] = copy.board

function Board() {
  return <g transform={plane}>
    <rect x="-600" y="-600" width="1200" height="1200" fill="url(#sigGrid)" />
    {turns.map((turn, k) => <g key={turn} transform={`rotate(${turn})`}>
      {range(17).map(i => {
        const y = (i-8)*12
        const offset = (i < 8 ? -1 : 1)*(i%5===1 ? 0 : i%3===1 ? 88 : 43)
        const x = 140 + (i < 8 ? i : 16-i)*12 + k%2*12
        const end = i%5===0 ? x+Math.abs(offset)+34 : 525
        const path = `M110 ${y} H${x} l${Math.abs(offset)} ${offset} H${end}`
        const on = i===3 || i===10 || i===14
        return <g key={i}>
          <path d={path} stroke="#030608" strokeWidth="5" fill="none" />
          {on && <path d={path} stroke="#15f5b6" opacity=".7" strokeWidth="6" fill="none" filter="url(#sigGlow)" />}
          <path d={path} stroke={on ? "#40edb7" : "#394448"} strokeWidth={on ? 1.7 : 1.2} fill="none" />
          {end!==525 && <circle cx={end} cy={y+offset} r="4" fill="#06090b" stroke="#657071" strokeWidth="2"/>}
          {on && <path d={path} fill="none" stroke="#eafffa" strokeWidth="2.2" strokeDasharray={`28 500`} strokeDashoffset={-34-i*6} />}
          <rect x="111" y={y-2.5} width="16" height="5" rx="2" fill={on ? "#b5ffef" : "#6a7c7c"}/>
        </g>
      })}
      {[143,155,167].map(x => <g key={x} transform={`translate(${x} 116)`}>
        <rect x="-4" y="-9" width="8" height="20" rx="1" fill="#010405"/>
        <rect x="-4" y="-11" width="8" height="18" rx="1" fill="#849394"/>
        <rect x="-4" y="-7" width="8" height="10" fill="#242b2e"/>
      </g>)}
      <path d="M161 183h22v-22 M173 183h20 M183 173v20" fill="none" stroke="#536461"/>
      {range(5).map(i => <circle key={i} cx={128+i*10} cy="-123" r="2.5" fill="#080b0d" stroke="#566566" />)}
    </g>)}
  </g>
}

function Slab({ y, size, height, lit=false }: { y:number; size:number; height:number; lit?:boolean }) {
  const edge = <rect transform={plane} x={-size} y={-size} width={size*2} height={size*2} rx="16"/>
  return <g transform={`translate(0 ${y})`}>
    {range(height).map(i => <g key={i} transform={`translate(0 ${height-i})`} fill={lit ? "#22dea2" : "url(#sigSide)"}>{edge}</g>)}
    {lit && <g fill="#00ffaf" filter="url(#sigGlow)">{edge}</g>}
    <g fill={lit ? "#b9fff1" : "url(#sigTop)"} stroke={lit ? "#8affdc" : "url(#sigBevel)"} strokeWidth="2">{edge}</g>
  </g>
}

export default function Circuit() {
  return <svg viewBox="0 0 684 540" width="684" height="540" aria-hidden="true">
    <defs>
      <pattern id="sigGrid" width="32" height="32" patternUnits="userSpaceOnUse">
        <path d="M32 0H0V32" fill="none" stroke="#465353" opacity=".36"/>
        <circle r="1.7" fill="#778687" opacity=".6"/>
      </pattern>
      <pattern id="sigDots" width="4" height="4" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r=".7" fill="#a0d7cc" opacity=".24"/>
      </pattern>
      <linearGradient id="sigSide">
        {["#020407","#4b595b","#293234","#14191b","#222a2b","#080c0d","#647476","#232a2b","#101417","#1a2224","#0f1618","#303b3d","#020505"].map((color,i) =>
          <stop key={i} offset={[0,.018,.045,.29,.46,.48,.5,.52,.57,.8,.95,.983,1][i]} stopColor={color}/>)}
      </linearGradient>
      <linearGradient id="sigBevel" x2=".8" y2="1">
        {["#3c4b4d","#c0cfcc","#3a4649","#6d787a","#d0e4e1","#3b4849"].map((c,i)=><stop key={i} offset={i/5} stopColor={c}/>)}
      </linearGradient>
      <linearGradient id="sigTop" x2="1" y2=".75">
        <stop stopColor="#374345"/><stop offset=".46" stopColor="#1c2527"/><stop offset="1" stopColor="#0e1316"/>
      </linearGradient>
      <radialGradient id="sigAura">
        <stop stopColor="#15ffc0" stopOpacity=".38"/><stop offset="1" stopColor="#00efa8" stopOpacity="0"/>
      </radialGradient>
      <filter id="sigGlow" x="-60%" y="-60%" width="220%" height="220%" colorInterpolationFilters="sRGB">
        <feGaussianBlur stdDeviation="5"/>
      </filter>
      <g id="sigMail" strokeWidth="7" strokeLinejoin="round" fill="none">
        <rect x="-50" y="-36" width="100" height="72" rx="10"/>
        <path d="M-48 -30 -5 3 Q0 7 5 3 L48 -30"/>
      </g>
    </defs>
    <Board/>
    <ellipse cx="342" cy="306" rx="302" ry="166" fill="url(#sigAura)"/>
    {turns.map(turn=><g key={turn} transform={`${plane} rotate(${turn})`}>
      {range(17).map(i=><g key={i} transform={`translate(99 ${(i-8)*12})`}>
        <path d="M0 -4h14l6 6v5H0" fill="#090d10"/>
        <rect x="-3" y="-4" width="20" height="7" fill="url(#sigBevel)" rx="1"/>
      </g>)}
    </g>)}
    <Slab y={-13} size={111} height={12}/>
    <Slab y={-21} size={101} height={7} lit/>
    <Slab y={-32} size={108} height={10}/>
    <Slab y={-52} size={96} height={19}/>
    <g transform="translate(0 -53)">
      <g transform={plane}>
        <rect x="-92" y="-92" width="184" height="184" rx="14" fill="url(#sigDots)" stroke="#090e10" strokeWidth="2"/>
        <rect x="-89" y="-89" width="178" height="178" rx="12" fill="none" stroke="#6d8080" opacity=".65"/>
        {turns.map(turn=><g key={turn} transform={`rotate(${turn}) translate(-76 -76)`}>
          <circle r="6" fill="#080c0e" stroke="#637272"/>
          <circle r="4" fill="url(#sigBevel)"/>
          <path d="M-2 2L2 -2" stroke="#13191a" strokeWidth="2"/>
        </g>)}
        <circle r="88" fill="url(#sigAura)" opacity=".85"/>
        <use href="#sigMail" stroke="#031f1a" transform="translate(3 3)" strokeWidth="11"/>
        <use href="#sigMail" stroke="#07ffb2" filter="url(#sigGlow)"/>
        <use href="#sigMail" stroke="#25efaa" transform="translate(1.5 1.5)"/>
        <use href="#sigMail" stroke="#baffdf"/>
        <g fill="#b5c2c3" fontFamily="monospace" fontSize="9" letterSpacing="1">
          <text x="-60" y="79">{protocol} / {revision}</text>
          <text x="-60" y="-73">{mail}</text>
          <text x="22" y="-73">{rx}  {tx}</text>
          {range(16).map(i=><rect key={i} x={19+i*2.5} y="71" width={i%3===0?2:1} height="8"/>)}
        </g>
      </g>
    </g>
    {range(3).map(i=><g key={i} transform={`translate(${412+i*12} ${338-i*6.24}) skewY(-27.5)`}>
      <rect width="8" height="5" rx="2" fill="#31ffc0" filter="url(#sigGlow)"/>
      <rect width="8" height="4" rx="1.5" fill="#9dffdc"/>
    </g>)}
  </svg>
}
