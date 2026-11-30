import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  Rect,
  Stop,
} from 'react-native-svg';

/** The four main products of the app. */
export type ServiceKind = 'food' | 'mart' | 'grocery' | 'health';

/** Drawn icons for the four main products, at 64 × 64. */
export function ServiceIcon({ kind, size = 56 }: { kind: ServiceKind; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      {kind === 'food' ? <FoodArt /> : null}
      {kind === 'mart' ? <MartArt /> : null}
      {kind === 'grocery' ? <GroceryArt /> : null}
      {kind === 'health' ? <HealthArt /> : null}
    </Svg>
  );
}

/** A burger with fries and a drink. */
function FoodArt() {
  return (
    <G>
      <Defs>
        <LinearGradient id="fBun" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFB547" />
          <Stop offset="1" stopColor="#E8871E" />
        </LinearGradient>
        <LinearGradient id="fCup" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#FF5A36" />
          <Stop offset="1" stopColor="#E63B1C" />
        </LinearGradient>
      </Defs>
      {/* Drink behind */}
      <Path d="M42 10 L46 4" stroke="#3B3B3B" strokeWidth={2} strokeLinecap="round" />
      <Path d="M36 12 H56 L53 40 H39 Z" fill="url(#fCup)" />
      <Rect x="35" y="10" width="22" height="4" rx="2" fill="#FFFFFF" />
      <Path d="M39 22 H53" stroke="#FFFFFF" strokeWidth={2.5} strokeLinecap="round" opacity={0.8} />
      {/* Fries */}
      <Rect x="6" y="20" width="3.5" height="16" rx="1.5" fill="#FFD233" transform="rotate(-10 8 28)" />
      <Rect x="10.5" y="17" width="3.5" height="18" rx="1.5" fill="#FFC21A" />
      <Rect x="15" y="19" width="3.5" height="17" rx="1.5" fill="#FFD233" transform="rotate(8 17 27)" />
      <Path d="M4 30 H21 L19 42 H6 Z" fill="#E4002B" />
      <Circle cx="12.5" cy="36" r="2.6" fill="#FFFFFF" />
      {/* Burger */}
      <Path d="M12 41 C12 30, 52 30, 52 41 Z" fill="url(#fBun)" />
      <Ellipse cx="22" cy="36" rx="1.3" ry="0.8" fill="#FFF3D6" />
      <Ellipse cx="30" cy="34" rx="1.3" ry="0.8" fill="#FFF3D6" />
      <Ellipse cx="38" cy="35" rx="1.3" ry="0.8" fill="#FFF3D6" />
      <Ellipse cx="44" cy="37.5" rx="1.3" ry="0.8" fill="#FFF3D6" />
      <Path
        d="M10 43 Q14 40 18 43 T26 43 T34 43 T42 43 T50 43 Q53 41 54 43 L54 45 H10 Z"
        fill="#4CB944"
      />
      <Path d="M12 45 H52 L46 50 L40 46 H12 Z" fill="#FFCC33" />
      <Rect x="11" y="46" width="42" height="6" rx="3" fill="#7A3B12" />
      <Path d="M12 53 H52 Q52 59 46 59 H18 Q12 59 12 53 Z" fill="#E8871E" />
    </G>
  );
}

/** An orange Oyoo shopping bag with goods peeking out. */
function MartArt() {
  return (
    <G>
      <Defs>
        <LinearGradient id="mBag" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FF8A3D" />
          <Stop offset="1" stopColor="#F05A0E" />
        </LinearGradient>
      </Defs>
      {/* Goods */}
      <Rect x="18" y="8" width="10" height="16" rx="3" fill="#2F80ED" />
      <Rect x="20" y="5" width="6" height="4" rx="1.5" fill="#1B5FC2" />
      <Rect x="19.5" y="13" width="7" height="5" rx="1" fill="#FFFFFF" opacity={0.85} />
      <Rect x="30" y="11" width="14" height="13" rx="2" fill="#FFD233" />
      <Path d="M30 15 H44" stroke="#E8A400" strokeWidth={2} />
      <Circle cx="44" cy="15" r="6" fill="#4CB944" />
      <Path d="M44 9 Q46 6 48 7" stroke="#2E7D32" strokeWidth={1.8} fill="none" strokeLinecap="round" />
      {/* Bag */}
      <Path d="M10 22 H54 L50 58 Q50 60 48 60 H16 Q14 60 14 58 Z" fill="url(#mBag)" />
      <Path d="M10 22 H54 L53.5 26 H10.5 Z" fill="#D94A08" opacity={0.5} />
      <Path
        d="M22 28 V24 Q22 16 32 16 Q42 16 42 24 V28"
        stroke="#B83D05"
        strokeWidth={3}
        fill="none"
        strokeLinecap="round"
      />
      <Circle cx="22" cy="28" r="2" fill="#B83D05" />
      <Circle cx="42" cy="28" r="2" fill="#B83D05" />
      {/* Smile mark */}
      <Circle cx="32" cy="43" r="9" fill="#FFFFFF" />
      <Path d="M27.5 42 Q32 49 36.5 42" stroke="#F05A0E" strokeWidth={3} fill="none" strokeLinecap="round" />
    </G>
  );
}

/** A woven basket of fresh vegetables, fruit and bread. */
function GroceryArt() {
  return (
    <G>
      {/* Bread */}
      <Path d="M36 12 Q46 6 52 14 L44 30 L34 24 Z" fill="#E3A35A" />
      <Path d="M40 13 L38 17 M45 12 L43 17 M49 14 L47 19" stroke="#B87430" strokeWidth={1.6} strokeLinecap="round" />
      {/* Greens */}
      <Path d="M14 30 Q10 14 20 10 Q22 20 24 30 Z" fill="#3FA34D" />
      <Path d="M20 30 Q20 12 30 8 Q30 20 28 30 Z" fill="#57C35C" />
      <Path d="M19 12 L22 30 M29 10 L25 30" stroke="#2E7D32" strokeWidth={1.2} />
      {/* Carrot */}
      <Path d="M30 30 L40 14 Q43 13 43 16 L36 30 Z" fill="#FF7A1A" />
      <Path d="M41 14 Q42 9 46 8 M42 15 Q46 12 49 13" stroke="#3FA34D" strokeWidth={2} fill="none" strokeLinecap="round" />
      {/* Tomato / apple */}
      <Circle cx="47" cy="28" r="7" fill="#E5252A" />
      <Path d="M45 21.5 Q47 23 49 21.5" stroke="#2E7D32" strokeWidth={2} fill="none" strokeLinecap="round" />
      <Ellipse cx="44.5" cy="26" rx="1.8" ry="1.2" fill="#FFFFFF" opacity={0.6} />
      {/* Basket */}
      <Path d="M6 30 H58 L52 58 Q51.5 60 49.5 60 H14.5 Q12.5 60 12 58 Z" fill="#C8873A" />
      <Rect x="4" y="28" width="56" height="7" rx="3.5" fill="#A9692A" />
      <Path
        d="M14 38 H50 M15 45 H49 M16.5 52 H47.5"
        stroke="#A9692A"
        strokeWidth={2}
        strokeLinecap="round"
      />
      <Path
        d="M20 36 L21.5 58 M28 36 L28.5 58 M36 36 L35.5 58 M44 36 L42.5 58"
        stroke="#E2A55A"
        strokeWidth={1.6}
      />
    </G>
  );
}

/** A pump bottle, a cream jar, a lipstick and a pill capsule. */
function HealthArt() {
  return (
    <G>
      <Defs>
        <LinearGradient id="hBottle" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#FF9EB5" />
          <Stop offset="1" stopColor="#F0567A" />
        </LinearGradient>
        <LinearGradient id="hJar" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#B69CFF" />
          <Stop offset="1" stopColor="#7C5CFA" />
        </LinearGradient>
      </Defs>
      {/* Pump bottle */}
      <Rect x="13" y="6" width="12" height="4" rx="2" fill="#5A2A3A" />
      <Rect x="7" y="6" width="9" height="3" rx="1.5" fill="#5A2A3A" />
      <Rect x="16" y="9" width="6" height="7" fill="#7D3B52" />
      <Rect x="8" y="16" width="22" height="42" rx="7" fill="url(#hBottle)" />
      <Rect x="12" y="28" width="14" height="14" rx="3" fill="#FFFFFF" opacity={0.9} />
      <Path d="M19 31 V39 M15 35 H23" stroke="#F0567A" strokeWidth={2.4} strokeLinecap="round" />
      {/* Lipstick */}
      <Path d="M48 8 L54 12 V22 H48 Z" fill="#D7193F" />
      <Rect x="46.5" y="21" width="9" height="8" rx="1" fill="#FFC94A" />
      <Rect x="46" y="29" width="10" height="29" rx="2.5" fill="#2B2B3A" />
      <Rect x="46" y="34" width="10" height="2" fill="#FFC94A" />
      {/* Cream jar */}
      <Rect x="27" y="40" width="22" height="6" rx="2.5" fill="#E6DEFF" />
      <Rect x="28" y="45" width="20" height="14" rx="4" fill="url(#hJar)" />
      <Path d="M32 52 Q38 48 44 52" stroke="#FFFFFF" strokeWidth={2} fill="none" strokeLinecap="round" />
      {/* Capsule */}
      <G transform="rotate(-35 37 22)">
        <Rect x="29" y="18" width="16" height="8" rx="4" fill="#FFFFFF" />
        <Path d="M37 18 H41 A4 4 0 0 1 41 26 H37 Z" fill="#20B486" />
        <Rect x="29" y="18" width="16" height="8" rx="4" stroke="#C9CED6" strokeWidth={0.8} fill="none" />
      </G>
    </G>
  );
}
