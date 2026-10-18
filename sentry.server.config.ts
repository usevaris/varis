// Sentry on the Node.js server, loaded by register() in instrumentation.ts.
// There is no edge config: proxy.ts runs on Node.js in Next.js 16, and no
// route opts into the edge runtime. The options live in
// lib/error-reporting.ts.

import * as Sentry from "@sentry/nextjs";
import { errorReportingOptions } from "./lib/error-reporting";

Sentry.init(errorReportingOptions());
