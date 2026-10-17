import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

// The link preview for the website: on Product Hunt, X, Slack, and anywhere
// else a link unfurls. The wordmark is drawn here rather than through
// getLogo, which renders with Tailwind classes ImageResponse can't read.

export const alt = "Varis. Your next customer isn't a person.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const ubuntuMedium = readFile(join(process.cwd(), "assets/fonts/Ubuntu-Medium.ttf"));

export default async function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: "#ffffff",
          color: "#171717",
          fontFamily: "Ubuntu",
          position: "relative",
        }}
      >
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: 1200,
            height: 630,
            display: "flex",
            background:
              "radial-gradient(circle at 88% 18%, rgba(147, 97, 245, 0.22), rgba(147, 97, 245, 0) 42%), radial-gradient(circle at 70% 95%, rgba(27, 186, 165, 0.18), rgba(27, 186, 165, 0) 40%), radial-gradient(circle at 100% 70%, rgba(59, 130, 246, 0.2), rgba(59, 130, 246, 0) 40%)",
          }}
        />
        <div style={{ display: "flex", fontSize: 52, letterSpacing: "-0.06em" }}>
          varis
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div
            style={{
              display: "flex",
              fontSize: 92,
              lineHeight: 1.02,
              letterSpacing: "-0.045em",
              maxWidth: 900,
            }}
          >
            Your next customer isn&rsquo;t a person.
          </div>
          <div
            style={{
              display: "flex",
              marginTop: 32,
              fontSize: 32,
              color: "rgba(23, 23, 23, 0.6)",
              letterSpacing: "-0.01em",
            }}
          >
            Sell to AI agents and get paid for every request.
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [{ name: "Ubuntu", data: await ubuntuMedium, style: "normal", weight: 500 }],
    },
  );
}
