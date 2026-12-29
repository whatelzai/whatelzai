import type { Activity } from "@/lib/public-events/community";

// Three screen-print illustrations for the community programme.
export function Scene({
  activity,
  square = false,
}: {
  activity: Activity;
  square?: boolean;
}) {
  const night = activity === "running",
    ai = activity === "training";
  const ink = "#182d32",
    paper = "#fff6d7",
    gold = "#ffcf30",
    orange = "#ff7651",
    leaf = "#247965";
  return (
    <svg
      className="g-scene"
      width={square ? 630 : undefined}
      height={square ? 630 : undefined}
      viewBox={
        square ? (ai ? "0 -100 640 640" : "47 -55 546 546") : "0 0 640 440"
      }
      role="img"
      aria-label={
        ai
          ? "A laptop, a pencil and a cup at a workshop"
          : night
            ? "Runners crossing the park beneath a rising moon"
            : "An open book and a picnic on the grass"
      }
    >
      <rect
        y="-100"
        width="640"
        height="640"
        fill={ai ? gold : night ? "#253668" : "#afe0d6"}
      />
      {ai ? (
        <g>
          <path fill="#f5ad36" d="M0 350L640 220V540H0Z" />
          <g transform="rotate(-7 300 200)">
            <rect x="104" y="68" width="366" height="242" rx="15" fill={ink} />
            <rect x="120" y="84" width="334" height="202" rx="5" fill={paper} />
            <path d="M104 305H470L552 368Q555 384 539 384H184Z" fill={ink} />
            <path d="M104 299H470L548 363H182Z" fill="#7abab4" />
            {[0, 1, 2].map((i) => (
              <path
                key={i}
                d={`M${147 + i * 13} ${310 + i * 10}h300`}
                stroke={ink}
                strokeWidth="5"
                strokeDasharray="17 4"
              />
            ))}
            <path d="M151 120h210v76H190l-27 21v-21h-12Z" fill={leaf} />
            <path stroke={paper} strokeWidth="8" d="M176 147h151m-151 23h85" />
            <path fill={orange} d="M252 211h175v44h-13v17l-24-17H252Z" />
            {[290, 312, 334].map((x) => (
              <circle key={x} cx={x} cy="233" r="6" fill={paper} />
            ))}
          </g>
          <path
            d="M570 216q67-15 32 37l-33 10"
            fill="none"
            stroke={paper}
            strokeWidth="13"
          />
          <path fill={paper} d="M486 196h96l-9 79q-39 26-77 0Z" />
          <ellipse
            cx="534"
            cy="196"
            rx="48"
            ry="12"
            fill={ink}
            stroke={paper}
            strokeWidth="6"
          />
          <path
            d="M528 170q-21-26 0-48t-4-45m35 81q-11-17 3-32"
            fill="none"
            stroke={paper}
            strokeWidth="6"
          />
          <path stroke={orange} strokeWidth="18" d="M46 238l45 154" />
          <path d="M37 241l3-33 15 28Z" fill={ink} />
        </g>
      ) : (
        <g>
          <circle
            cx={square ? 368 : 430}
            cy={square ? 61 : 105}
            r="65"
            fill={night ? paper : gold}
          />
          {night &&
            [42, 103, 190, 270, 322, 510, 572, 238, 298, 398].map((x, i) => (
              <circle
                key={x}
                cx={x}
                cy={i < 7 ? 30 + ((i * 47) % 114) : -40 + (i - 7) * 10}
                r={(i % 2) + 2}
                fill={paper}
              />
            ))}
          <path
            fill={night ? "#485487" : "#8dbeb2"}
            d="M0 216V143h84v25h72v-60h38v30h36v55h82v-46h55v54h100v-54h50v-28h71v88h52v57H0Z"
          />
          <path fill={leaf} d="M0 183Q100 149 254 211T640 168V540H0Z" />
          <path
            fill={night ? "#72b7b2" : "#8fc466"}
            d="M0 231Q235 296 640 190V540H0Z"
          />
          <path
            fill={ink}
            d={
              square
                ? "M0 300V0H250L113 114l-18 192Z"
                : "M55 300L80 119 0 58V0H250L113 114l-18 192Z"
            }
          />
          {[
            [0, 90, 105],
            [98, 19, 102],
            [212, 0, 69],
            [620, 84, 85],
            [549, 16, 75],
          ].map(([cx, cy, r]) => (
            <circle key={cx} cx={cx} cy={cy} r={r} fill={ink} />
          ))}
          <path d="M639 53l-45 58-4 154h19l8-147 23-23" fill={ink} />
          {night ? (
            <g>
              <path fill="#ef976b" d="M0 340L640 249V330L0 440Z" />
              <path
                stroke={paper}
                strokeWidth="4"
                strokeDasharray="42 18"
                d="M0 399L640 295"
              />
              {[0, 1, 2].map((i) => (
                <g
                  key={i}
                  transform={`translate(${(square ? 192 : 176) + 140 * i} ${332 - i * 18}) scale(${1 - i * 0.07})`}
                >
                  <ellipse cy="12" rx="72" ry="5" fill={ink} opacity=".32" />
                  <g
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    stroke={ink}
                    fill="none"
                  >
                    <path
                      d={
                        i === 1
                          ? "M0-80l-29 47-47-9M0-80l35 22-8 58"
                          : "M0-80l-22 51-51 16M0-80l44 35 26 41"
                      }
                      strokeWidth="19"
                    />
                    <path
                      d="M8-131l-42 19-13 30M9-129l30 26 31-29"
                      strokeWidth="13"
                    />
                  </g>
                  <path
                    fill={[gold, orange, paper][i]}
                    d="M-10-140q47-11 42 12L15-68l-42-9Z"
                  />
                  <circle cx="17" cy="-160" r="18" fill={ink} />
                  <path d="M6-172h42l-18-7H5" fill={gold} />
                  <path
                    stroke={paper}
                    strokeWidth="9"
                    d={i === 1 ? "M18 4h29M-81-49v23" : "M63 0h28M-79-20v22"}
                  />
                </g>
              ))}
            </g>
          ) : (
            <g transform="rotate(-7 322 304)">
              <path fill={paper} d="M46 238H530L612 420H102Z" />
              {Array.from({ length: 10 }, (_, i) => (
                <path
                  key={i}
                  d={`M${75 + 48 * i} 238l${56 + i * 2} 182`}
                  stroke={orange}
                  strokeWidth="22"
                  opacity=".62"
                />
              ))}
              {[259, 305, 351, 397].map((y) => (
                <path
                  key={y}
                  d={`M${47 + (y - 238) * 0.32} ${y}h${483 + (y - 238) * 0.13}`}
                  stroke={orange}
                  strokeWidth="22"
                  opacity=".62"
                />
              ))}
              <path d="M143 242h295l31 123H164Z" fill={ink} />
              <path
                d="M143 228q75-11 146 24 60-43 148-29l21 123q-83-14-148 13-74-23-148-10Z"
                fill={paper}
              />
              <path
                d="M289 252l21 107"
                stroke={ink}
                opacity=".35"
                strokeWidth="5"
              />
              {[0, 1, 2, 3, 4].map((i) => (
                <path
                  key={i}
                  d={`M${175 + i * 3} ${255 + i * 15}l90 10m60-4 87-12`}
                  stroke={ink}
                  strokeWidth="4"
                  opacity=".6"
                />
              ))}
              <circle cx="502" cy="295" r="35" fill={gold} />
              <path d="M502 264q-5-44 40-32-3 27-40 32" fill={leaf} />
            </g>
          )}
        </g>
      )}
    </svg>
  );
}
