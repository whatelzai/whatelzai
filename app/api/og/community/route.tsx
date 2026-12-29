import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { Scene } from "@/components/events/Scenes";
import { cardSize, shareCard, type ShareCard } from "@/lib/public-events/share";
import brand from "@/public/brand/identity.json";

const ink = "#182d32",
  paper = "#fff6d7",
  gold = "#ffcf30";
const fontDir = join(process.cwd(), "app/api/og/community/fonts");

function Invitation({ card }: { card: ShareCard }) {
  const { activity, headline, price } = card;
  return (
    <div
      style={{
        ...cardSize,
        display: "flex",
        background: ink,
        color: paper,
        fontFamily: "Bricolage",
        fontWeight: 600,
      }}
    >
      <div style={{ position: "absolute", right: 0, display: "flex" }}>
        <Scene activity={activity ?? "running"} square />
      </div>
      <svg
        width="700"
        height="630"
        viewBox="0 0 700 630"
        style={{ position: "absolute", left: 0 }}
      >
        <path fill={ink} d="M0 0H632Q560 171 599 309T584 630H0Z" />
      </svg>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          position: "absolute",
          left: 62,
          top: 52,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            fontSize: 37,
            letterSpacing: -1.6,
            fontWeight: 800,
          }}
        >
          <svg
            width="62"
            height="39"
            viewBox="0 0 512 320"
            style={{ marginRight: 14 }}
          >
            <path d={brand.path} fill={gold} />
          </svg>
          whatelz.ai
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            marginTop: 65,
            fontSize:
              headline[0].length > 8 || headline[1].length > 10 ? 96 : 110,
            fontWeight: 800,
            letterSpacing: -5,
            lineHeight: 1,
          }}
        >
          <div>{headline[0]}</div>
          <div style={{ color: gold }}>{headline[1]}</div>
        </div>
        <svg
          width="262"
          height="26"
          viewBox="0 0 262 26"
          style={{ marginTop: 8 }}
        >
          <path
            fill={gold}
            d="M5 18Q96 -6 251 9Q262 12 259 15Q117 10 10 25Q1 25 5 18"
          />
        </svg>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          position: "absolute",
          bottom: 55,
          left: 64,
          fontSize: activity ? 38 : 31,
          letterSpacing: -0.6,
          lineHeight: 1.4,
        }}
      >
        <div style={{ fontWeight: 800 }}>{card.when}</div>
        <div>{card.where}</div>
      </div>
      {price && (
        <div
          style={{
            display: "flex",
            position: "absolute",
            right: 55,
            top: 48,
            background: activity === "training" ? ink : gold,
            color: activity === "training" ? paper : ink,
            padding: "7px 28px 11px",
            fontSize: 38,
            letterSpacing: -1,
            fontWeight: 800,
            borderRadius: 60,
            transform: "rotate(8deg)",
          }}
        >
          {price}
        </div>
      )}
    </div>
  );
}

export async function GET(request: Request) {
  const card = shareCard(
    new URL(request.url).searchParams.get("event") ?? "events",
  );
  if (!card) return new Response(null, { status: 404 });
  const [medium, bold] = await Promise.all([
    readFile(join(fontDir, "bricolage-grotesque-latin-600-normal.woff")),
    readFile(join(fontDir, "bricolage-grotesque-latin-800-normal.woff")),
  ]);
  return new ImageResponse(<Invitation card={card} />, {
    ...cardSize,
    fonts: [
      { name: "Bricolage", data: medium, weight: 600 },
      { name: "Bricolage", data: bold, weight: 800 },
    ],
    headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" },
  });
}
