//   GET    read one service, either credential type
//   PATCH  partial update, developer key with services:write
//
// Handlers live in the shared ../_lib so all four service operations sit
// together. The underscore keeps Next from treating that folder as a route.

export { GET } from ".././_lib/retrieve";
export { PATCH } from ".././_lib/update";
