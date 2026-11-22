import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

// The link preview for the website: on Product Hunt, X, Slack, and anywhere
// else a link unfurls. Flat, in the brand's light colours: the page
// background, graphite text, and an orange rule along the top. The wordmark is drawn here rather than through
// getLogo, which renders with Tailwind classes ImageResponse can't read.

export const alt = "Varis. AI agents should pay for the skills they use.";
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
          background: "#f2f2f0",
          color: "#15140f",
          borderTop: "12px solid #ff5b14",
          fontFamily: "Ubuntu",
          position: "relative",
        }}
      >
        <div style={{ display: "flex", fontSize: 52, letterSpacing: "-0.06em" }}>
          varis
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div
            style={{
              display: "flex",
              fontSize: 80,
              lineHeight: 1.05,
              letterSpacing: "-0.04em",
              maxWidth: 1000,
            }}
          >
            AI agents should pay for the skills they use.
          </div>
          <div
            style={{
              display: "flex",
              marginTop: 32,
              fontSize: 32,
              color: "#6a6862",
              letterSpacing: "-0.01em",
            }}
          >
            Publish your skills, set a price, and get paid on every install.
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
