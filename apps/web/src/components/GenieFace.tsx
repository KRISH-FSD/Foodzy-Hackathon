import './genie-face.css';

export function GenieFace({
  state,
  hero = false,
}: {
  state: 'listening' | 'thinking' | 'speaking' | 'ready';
  hero?: boolean;
}) {
  return (
    <svg
      className={'genie-face ' + state + (hero ? ' hero' : '')}
      role="img"
      aria-label={'Genie ' + state}
      viewBox="0 0 140 124"
    >
      <ellipse cx="70" cy="113" rx="38" ry="5" fill="#f7deca" />
      <g className="floating">
        <path
          fill="#ffae37"
          d="M15 20l3 9 9 3-9 3-3 9-3-9-9-3 9-3zm105 48 3 7 8 3-8 3-3 7-3-7-8-3 8-3z"
        />
        <path
          fill="#f55f12"
          d="M26 52Q24 31 53 28Q86 26 93 6Q120 25 113 61Q126 97 70 100Q13 99 26 52Z"
        />
        <path fill="#ff943e" d="M31 51Q29 34 56 32Q87 30 94 14Q81 46 31 51Z" />
        <rect x="29" y="43" width="82" height="50" rx="25" fill="#fff5de" />
        <g fill="#302432" className="eyes">
          <ellipse cx="53" cy="65" rx="5" ry="7" />
          <ellipse cx="87" cy="65" rx="5" ry="7" />
        </g>
        <path
          className="smile"
          d="M62 75Q70 86 78 75"
          stroke="#392833"
          strokeLinecap="round"
          strokeWidth="3.5"
          fill="none"
        />
        <g fill="#ff926b">
          <ellipse cx="42" cy="74" rx="6" ry="3" />
          <ellipse cx="98" cy="74" rx="6" ry="3" />
        </g>
        <g className="waves" stroke="#ed6319" fill="none" strokeWidth="4" strokeLinecap="round">
          <path d="M17 55q-5 9 0 18m-8-24q-9 15 0 30M123 55q5 9 0 18m8-24q9 15 0 30" />
        </g>
      </g>
    </svg>
  );
}
