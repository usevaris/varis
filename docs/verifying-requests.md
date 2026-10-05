# Verify that a request came from Varis

Varis signs every invocation it sends to your endpoint. You verify the
signature with a public key. You store no secret.

## Headers on every request

| Header | Contents |
| --- | --- |
| `X-Varis-Timestamp` | Unix seconds when Varis signed the request. |
| `X-Varis-Signature` | Base64 Ed25519 signature over the signed string below. |
| `X-Varis-Key-Id` | Which key signed it. Use this to pick from the key list. |

## How Varis calls your endpoint

Varis calls your `endpoint_url` with the method you published, `GET` or
`POST`.

- **`GET`:** the input arrives as query parameters, form-encoded the way
  `URLSearchParams` writes them, so a space is `+`. Keys are in sorted order,
  with a repeated key for each array item. There is no body. Numbers and
  booleans arrive as strings, so parse them.
- **`POST`:** the input arrives as a JSON body.

A request from Varis has no end user. An agent is calling on behalf of the
owner who funded it, so decide what a Varis caller may see.

## The signed string

Varis signs this string:

```
{timestamp}.{method}.{path and query}.{raw body}
```

For example:

```
1767225600.GET./v1/weather?city=Port+Harcourt&units=metric.
1767225600.POST./v1/weather.{"city":"Lagos"}
```

- `timestamp` is the `X-Varis-Timestamp` header.
- `method` is `GET` or `POST`.
- `path and query` is the request path plus the query string, exactly as
  received, still percent-encoded. It starts with `/` and has no host, so a
  proxy that rewrites the host doesn't break verification.
- `raw body` is the body bytes as received. It is empty for `GET`, so a `GET`
  string ends with a dot.

Because the path and query are signed, a captured request can't be replayed
to another endpoint or with a changed query.

## Get the public key

Fetch `https://api.usevaris.com/.well-known/varis-signing-keys` and cache the
result. The response holds a list of keys, each with a `kid` that matches
`X-Varis-Key-Id`:

```json
{
  "keys": [
    {
      "kid": "k1",
      "alg": "Ed25519",
      "use": "sig",
      "public_key_pem": "-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----\n"
    }
  ]
}
```

Match on `kid` rather than taking the first entry. When Varis adds a key, both
appear in the list and requests carry whichever signed them.

## Three rules

Verify against the **raw request body**, byte for byte. If your framework parses
JSON before you see it, re-serializing produces different key ordering and
verification fails. Capture the raw bytes first.

Verify against the **path and query as received**, not a decoded or rebuilt
version. If a rewrite or proxy changes the path before your handler sees it,
use the original path, or verification fails.

Reject requests older than **five minutes**. The timestamp is inside the signed
data, so an attacker cannot change it, but a valid old request can still be
replayed without this check.

## Node.js

```js
import { verify } from "node:crypto";

// request is a Fetch API Request. Read the body with request.text() before
// anything parses it.
export function verifyVaris(request, rawBody, publicKeyPem) {
  const timestamp = request.headers.get("x-varis-timestamp");
  const signature = request.headers.get("x-varis-signature");
  if (!timestamp || !signature) return false;

  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (age > 300) return false;

  const url = new URL(request.url);
  const signed = `${timestamp}.${request.method}.${url.pathname}${url.search}.${rawBody}`;

  return verify(
    null,
    Buffer.from(signed),
    publicKeyPem,
    Buffer.from(signature, "base64"),
  );
}
```

If you use the Varis SDK, call `varis.verifyRequest(request)` instead. It
builds the signed string and fetches and caches the key list for you.

## Python

```python
import base64
import time

from cryptography.hazmat.primitives.serialization import load_pem_public_key
from cryptography.exceptions import InvalidSignature


# method is "GET" or "POST". path_and_query is the request target exactly as
# sent: the encoded path, plus "?" and the raw query only when there is one.
# In Starlette or FastAPI:
#
#   raw_path = request.scope["raw_path"].decode()
#   query = request.scope["query_string"].decode()
#   path_and_query = f"{raw_path}?{query}" if query else raw_path
#
# Avoid helpers that decode the path, or that add "?" to an empty query, such
# as Flask's request.full_path.
def verify_varis(
    method: str,
    path_and_query: str,
    raw_body: bytes,
    headers: dict,
    public_key_pem: bytes,
) -> bool:
    timestamp = headers.get("x-varis-timestamp")
    signature = headers.get("x-varis-signature")
    if not timestamp or not signature:
        return False

    if abs(time.time() - int(timestamp)) > 300:
        return False

    public_key = load_pem_public_key(public_key_pem)
    signed = f"{timestamp}.{method}.{path_and_query}.".encode() + raw_body

    try:
        public_key.verify(base64.b64decode(signature), signed)
        return True
    except InvalidSignature:
        return False
```

## Go

```go
import (
	"crypto/ed25519"
	"encoding/base64"
	"math"
	"strconv"
	"time"
)

// pathAndQuery is r.URL.RequestURI(), which keeps the query encoded as sent.
func VerifyVaris(method, pathAndQuery string, rawBody []byte, timestamp, signature string, publicKey ed25519.PublicKey) bool {
	ts, err := strconv.ParseInt(timestamp, 10, 64)
	if err != nil {
		return false
	}

	if math.Abs(float64(time.Now().Unix()-ts)) > 300 {
		return false
	}

	sig, err := base64.StdEncoding.DecodeString(signature)
	if err != nil {
		return false
	}

	signed := append([]byte(timestamp+"."+method+"."+pathAndQuery+"."), rawBody...)
	return ed25519.Verify(publicKey, signed, sig)
}
```

Parse the PEM with `x509.ParsePKIXPublicKey` and assert to
`ed25519.PublicKey`.

## What to do when verification fails

Return `401`. Do not process the request and do not return detail about why it
failed. Varis records the response and surfaces it to the agent owner as a
provider error.