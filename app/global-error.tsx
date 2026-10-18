"use client";

// The last-resort error boundary: it replaces the root layout when a render
// fails anywhere in the app. It renders its own document, without
// globals.css, so it styles itself inline.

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
          fontFamily: "system-ui, sans-serif",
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
          style={{ padding: "8px 16px", cursor: "pointer" }}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
