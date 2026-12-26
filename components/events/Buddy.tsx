import type { Activity } from "@/lib/public-events/community";

// The same ink-and-paper character appears on the homepage and series pages.
export function Buddy({ pose }: { pose: Activity }) {
  const run = pose === "running",
    read = pose === "books";
  const ink = "#191e29",
    cream = "#fffaf0",
    gold = "#ffcf23",
    orange = "#ff6744",
    blue = "#799af7";
  return (
    <svg
      className="buddy"
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 300 300"
      fill={cream}
      stroke={ink}
      strokeWidth="6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <ellipse
        cx="147"
        cy="277"
        rx="94"
        ry="6"
        fill={ink}
        stroke="none"
        opacity=".17"
      />
      <g transform={run ? "rotate(9 150 150)" : "translate(0 4)"}>
        {run ? (
          <g>
            <path
              d="M127 188L94 223 53 201M159 189l51 9 22 39"
              strokeWidth="26"
              fill="none"
            />
            <path
              d="M127 188L94 223 53 201M159 189l51 9 22 39"
              strokeWidth="13"
              stroke={cream}
              fill="none"
            />
            <g transform="translate(48 196) rotate(108)">
              <Shoe />
            </g>
            <g transform="translate(228 231) rotate(-30)">
              <Shoe />
            </g>
            <path d="M26 162h48M40 142h52M8 181h34" strokeWidth="5" />
          </g>
        ) : (
          <g>
            <path
              strokeWidth="21"
              fill="none"
              d="M122 198l-13 52m65-52 14 52"
            />
            <g transform="translate(189 245)">
              <Shoe />
            </g>
            <g transform="translate(108 245) scale(-1 1)">
              <Shoe />
            </g>
          </g>
        )}
        <rect x="102" y="117" width="95" height="89" rx="31" />
        <path fill={gold} d="M122 137h53v35h-53z" />
        <path fill="none" strokeWidth="5" d="M134 149l7 12 7-7 7 7 7-12" />
        {run ? (
          <>
            <path
              d="M115 149Q85 145 93 177T135 201M187 149q24 27 50-19"
              fill="none"
              strokeWidth="23"
            />
            <path
              d="M115 149Q85 145 93 177T135 201M187 149q24 27 50-19"
              fill="none"
              stroke={cream}
              strokeWidth="10"
            />
            <circle cx="241" cy="126" r="16" fill={gold} />
            <circle cx="139" cy="198" r="15" fill={gold} />
          </>
        ) : (
          <path
            d="M110 145Q64 149 79 210M188 145q40 1 36 60"
            strokeWidth="23"
            fill="none"
          />
        )}
        <g
          transform={
            run
              ? "translate(8 -3) rotate(-11 152 97)"
              : read
                ? "rotate(-6 150 110)"
                : "rotate(6 146 98)"
          }
        >
          <path d="M149 52V28" />
          <circle cx="149" cy="21" r="11" fill={orange} />
          <rect x="58" y="77" width="186" height="40" rx="15" fill={gold} />
          <rect x="72" y="43" width="157" height="99" rx="37" />
          <rect x="87" y="61" width="127" height="65" rx="27" fill={ink} />
          <g stroke={gold} strokeWidth="10" className="bot-eyes">
            {read ? (
              <path d="M116 92q9 13 18 0m32 0q9 13 18 0" fill="none" />
            ) : (
              <path d="M126 80v17m51-17v17" />
            )}
          </g>
          <path
            fill="none"
            stroke={cream}
            strokeWidth="4"
            d="M142 103q8 10 17 0"
          />
          <path stroke={orange} strokeWidth="5" d="M104 101h6m82 0h6" />
          {run && (
            <path
              fill={orange}
              d="M79 55Q117 17 199 47l49-2q13 14-41 17L79 67Z"
            />
          )}
        </g>
        {read ? (
          <>
            <path d="M57 156l92 20 92-20v70l-92 19-92-19Z" fill={orange} />
            <path d="M67 146q50-2 82 20 25-24 82-20v69q-53 1-82 21-35-20-82-21Z" />
            <path
              d="M149 166v70M85 166l44 10m-44 6 39 9m49-15 40-10m-40 25 35-10"
              strokeWidth="4"
            />
            <path
              fill={gold}
              d="M181 152l21-6v50l-10-7-11 13Z"
              strokeWidth="4"
            />
            <circle cx="66" cy="204" r="15" fill={gold} />
            <circle cx="232" cy="204" r="15" fill={gold} />
          </>
        ) : (
          !run && (
            <>
              <path d="M63 151H235l-17 80H80Z" fill={blue} />
              <path d="M48 231h202l-11 12H62Z" fill={cream} />
              <path
                d="M133 181l9 19 8-11 8 11 9-19"
                fill="none"
                strokeWidth="8"
                stroke={cream}
              />
            </>
          )
        )}
      </g>
      <path
        d="M251 30q0 21-17 21 17 0 17 20 0-20 16-20-16 0-16-21ZM47 84q0 14-13 14 13 0 13 15 0-15 12-15-12 0-12-14Z"
        fill={gold}
        strokeWidth="4"
      />
    </svg>
  );
}
function Shoe() {
  const orange = "#ff6744";
  return (
    <g strokeWidth="5">
      <path fill={orange} d="M-14-6q12 9 25 0l8-4 16 13q17 0 17 14H-17Z" />
      <path d="M-17 15h69v8h-69Z" />
      <path d="M21-4l-5 6m14-2-4 6" />
    </g>
  );
}
