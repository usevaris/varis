// Sentry in the browser. Errors only: no tracing integration, no Replay, and
// no onRouterTransitionStart export, which exists only for tracing. The
// options live in lib/error-reporting.ts.

import * as Sentry from "@sentry/nextjs";
import { errorReportingOptions } from "./lib/error-reporting";

Sentry.init(errorReportingOptions());
