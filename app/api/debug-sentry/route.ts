// TEMPORARY. Throws so onRequestError sends one error to Sentry. Delete this
// file once the error shows up with a readable stack trace. Never commit it.

export const dynamic = "force-dynamic";

export function GET() {
  throw new Error("Sentry check: this route throws on purpose");
}
