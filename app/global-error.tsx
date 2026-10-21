"use client";

// The last-resort error boundary: it replaces the root layout when a render
// fails anywhere in the app. It renders its own document, without
// globals.css, so it styles itself inline, in the brand's light colours:
// graphite on off-white, and an orange button with graphite text.

import { useEffect } from "react";
import { reportError } from "@/lib/error-reporting";

export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    // An error with a digest was thrown on the server, and onRequestError in
    // instrumentation.ts has reported it already.
    if (error.digest) return;
    reportError(error, { where: "dashboard.global_error" });
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          fontFamily: "Geologica, system-ui, sans-serif",
          background: "#F2F2F0",
          color: "#15140F",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: "16px",
          minHeight: "100vh",
          margin: 0,
          padding: "16px",
        }}
      >
        <h1 style={{ fontSize: "20px", fontWeight: 500, margin: 0 }}>
          Something went wrong.
        </h1>
        <button
          type="button"
          onClick={() => retry()}
          style={{
            padding: "10px 20px",
            cursor: "pointer",
            border: 0,
            borderRadius: 0,
            background: "#FF5B14",
            color: "#15140F",
            font: "inherit",
            fontSize: "14px",
            fontWeight: 500,
          }}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
