export default function Swallow() {
  return (
    <svg viewBox="0 0 640 510" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <pattern id="post-dots" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
          <circle cx="2" cy="2" r="0.95" fill="#16203a"/>
        </pattern>
        <pattern id="post-lines" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(36)">
          <path d="M1 0V3" stroke="#16203a"/>
        </pattern>
        <filter id="post-grain" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency=".65" numOctaves="3" seed="4"/>
          <feColorMatrix values="0 0 0 0 1  0 0 0 0 .95  0 0 0 0 .82  4 0 0 0 -2.5"/>
          <feComposite in2="SourceGraphic" operator="in"/>
          <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode/></feMerge>
        </filter>
        <path id="post-star" d="M0 -16 Q2 -2 12 0 Q2 2 0 16 Q-2 2 -12 0 Q-2 -2 0 -16"/>
        <path id="post-cloud" d="M0 0h155m-132 -5h103M10 -10h130M26 -15h92M40 -20h69M54 -25h50M55 -30h42M61 -35h27M68 -40h13"/>
      </defs>
      <g fill="#192640">
        <use href="#post-star" transform="translate(61 172) scale(.8)"/>
        <use href="#post-star" transform="translate(527 99) scale(1.3)"/>
        <use href="#post-star" transform="translate(558 75) scale(.6)"/>
        <use href="#post-star" transform="translate(450 435) scale(.7)"/>
        <use href="#post-star" transform="translate(305 402) scale(1.2)"/>
      </g>
      <g stroke="#233b76" strokeWidth="1.5">
        <use href="#post-cloud" transform="translate(9 121) scale(.8)"/>
        <use href="#post-cloud" transform="translate(435 179)"/>
        <use href="#post-cloud" transform="translate(284 469) scale(.7)"/>
      </g>
      <g filter="url(#post-grain)">
        <circle cx="309" cy="236" r="182" fill="#ee5930"/>
        <path d="M127 236a182 182 0 0 0 364 0Z" fill="url(#post-dots)" opacity=".45"/>
        <g stroke="#fff6df" strokeWidth="2">
          <path d="M142 306h334m-330 9h326m-322 9h318m-313 9h308m-302 9h296m-289 9h282m-274 9h266m-257 9h248m-238 9h228m-215 9h202m-187 9h172m-154 9h136m-106 9h76"/>
        </g>
        <path fill="#182546" d="M301 251Q261 105 117 37q16 26 59 65l-51 -34q11 25 56 57l-39 -19q9 21 49 43l-31 -10q9 18 46 33l-19 -2q5 12 34 22q-9 5 25 22Z"/>
        <path fill="#3154d6" d="M285 239Q250 125 146 62L243 175l-65 -61 49 59 -37 -23 35 32 -18 -4 50 39Z"/>
        <path fill="#fff5da" d="M161 73q67 49 92 108q-44 -77 -92 -108M159 106l63 56 -20 -13Z"/>
        <path fill="#152344" d="M163 257l30 -27q24 -45 75 -25q58 24 132 55Q490 276 620 213q-70 56 -176 78q76 21 154 115q-106 -76 -203 -91q-94 33 -162 -33q-18 -17 -39 -30Z"/>
        <path fill="#2549c1" d="M389 283q92 -16 148 -32l-105 35Z M420 304q64 8 130 65l-93 -51Z"/>
        <path fill="#fff4d8" d="M219 267q28 -26 52 -13q52 41 121 51q-94 46 -173 -38"/>
        <path fill="url(#post-lines)" d="M224 264q29 -24 56 -6q39 28 108 45q-85 32 -164 -39"/>
        <path fill="#ed5426" d="M195 248q30 -2 58 -8q-27 14 -27 33Z M199 227q8 -15 22 -15l-8 10Z"/>
        <path fill="#2549c1" d="M214 212q25 -24 73 8l-27 34 -25 -15 18 -3 -24 -6 17 -5Z"/>
        <circle cx="224" cy="231" r="7" fill="#fff4d8"/>
        <circle cx="223" cy="231" r="5" fill="#152344"/>
        <circle cx="221" cy="229" r="1.6" fill="#fff4d8"/>
        <path fill="#142349" d="M256 245Q329 65 499 10q-22 28 -102 91q64 -40 101 -61q-18 32 -91 79l85 -42q-16 32 -89 66l77 -25q-17 27 -81 48l62 -11q-14 25 -74 34l54 1q-8 17 -65 23l46 5q-14 14 -53 16l36 8q-12 12 -44 10l29 10q-11 10 -37 6l20 13q-66 9 -117 -36Z"/>
        <path fill="#234bd0" d="M258 242Q342 87 466 31L370 130l86 -59 -73 70 69 -38 -67 57 57 -20 -69 41 55 -12 -66 33 47 -3 -55 21 39 4 -46 10 32 10 -38 1 24 13 -33 -3 15 14q-57 0 -89 -27"/>
        <path fill="#142349" d="M263 240q59 -90 105 -110l-40 46 33 -20 -35 40 30 -14 -37 34 32 -11 -39 23 30 -3 -36 13 25 5 -27 1 16 10 -24 -3 10 11Z"/>
        <path fill="#fff4d8" d="M284 210Q341 101 454 40Q359 100 284 210M360 143l91 -65 -78 51Zm10 21 74 -49 -62 33Zm-9 23 68 -33 -51 18Zm-10 19 60 -23 -44 10Zm-11 13 51 -11 -33 4ZM265 239l34 -39 -24 36 20 -19 -16 23 13 -9 -9 14Z"/>
        <path fill="url(#post-dots)" d="M274 233L473 42 363 259Z" opacity=".55"/>
        <g transform="rotate(12 165 257) translate(33 51.4) scale(.8)">
          <rect x="49" y="257" width="232" height="151" fill="#fff6df" stroke="#142349" strokeWidth="3"/>
          <path d="M50 406l110 -92 119 92 M51 259l109 93q5 4 11 0l109 -93" fill="none" stroke="#142349" strokeWidth="2.6"/> <path d="M51 259l109 93q5 4 11 0l109 -93" fill="#fff6df" stroke="#142349" strokeWidth="2.6"/>
          <path d="M52 265l112 98 115 -98v-6L165 354 52 259Z" fill="url(#post-lines)"/>
          <circle cx="165" cy="348" r="22" fill="#e54e27"/>
          <circle cx="165" cy="348" r="18" fill="none" stroke="#fff6df"/>
          <use href="#post-star" transform="translate(165 348) scale(.8)" fill="#fff6df"/>
        </g>
      </g>
      <path d="M163 258l30 -28 2 15Z" fill="#142349"/>
      <path d="M52 314l-30 -6m30 -6 -20 -4m19 27 -18 -4M535 268l55 -22m-36 24 36 -15" stroke="#152344" strokeWidth="2"/>
    </svg>
  )
}
