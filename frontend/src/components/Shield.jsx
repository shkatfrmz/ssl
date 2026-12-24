const MARKS = {
  check: <path d="M30 50 44 64 71 35" strokeWidth="9" strokeLinejoin="round" />,
  list: <path d="M32 38H68M32 52H68M38 66H62" strokeWidth="8" />,
  star: <path d="M50 28V76M29 40 71 64M71 40 29 64" strokeWidth="9" />,
  lock: (
    <>
      <path d="M38 48V38a12 12 0 0 1 24 0V48" strokeWidth="7" />
      <rect x="31" y="47" width="38" height="29" rx="4" fill="#fff" stroke="none" />
      <circle cx="50" cy="60" r="5" fill="#0B4F42" stroke="none" />
    </>
  ),
};

export default function Shield({ size = 64, mark = "check" }) {
  return (
    <svg className="shield" aria-hidden="true" width={size} height={Math.round(size * 1.16)} viewBox="0 0 100 116">
      <path d="M50 2C62 11 78 15 96 15V56C96 86 76 105 50 114C24 105 4 86 4 56V15C22 15 38 11 50 2Z" fill="#F2B134" />
      <path d="M50 11C62 19 75 22 88 23V56C88 81 72 97 50 105C28 97 12 81 12 56V23C25 22 38 19 50 11Z" fill="#07352C" />
      <path d="M50 15C40 21 27 25 16 26V56C16 79 30 93 50 101Z" fill="#157A66" />
      <path d="M50 15C60 21 73 25 84 26V56C84 79 70 93 50 101Z" fill="#0B4F42" />
      <g fill="none" stroke="#fff" strokeLinecap="round">
        {MARKS[mark]}
      </g>
    </svg>
  );
}
