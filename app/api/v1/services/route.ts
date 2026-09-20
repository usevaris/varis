// Two operations on one collection:
//
//   GET   discovery search, either credential type
//   POST  publish, developer key with services:write
//
// Both handlers live in ./_lib. This file exists to name them, so the routing
// surface stays readable at a glance. The underscore on _lib keeps Next from
// ever treating it as a route segment.

export { GET } from "./_lib/search";
export { POST } from "./_lib/publish";
