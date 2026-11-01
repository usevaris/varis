//   POST  run a service: the execution gateway over HTTP
//
// GET /v1/invocations/{invocation_id} sits beside it, so starting a call and
// checking on it share one path. POST /v1/invoke is the deprecated alias.

export { POST } from "./_lib/create";
