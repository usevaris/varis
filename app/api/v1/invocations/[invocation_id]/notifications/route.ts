//   POST  a provider's report on one invocation: started, running,
//         completed, or failed. Notification token only.
//
// The handler lives in ./_lib. The underscore keeps Next from treating that
// folder as a route.

export { POST } from "./_lib/receive";
