# Verify that a request came from Varis

Varis signs every invocation it sends to your endpoint. You verify the
signature with a public key. You store no secret.

## Headers on every request

| Header | Contents |
| --- | --- |
| `X-Varis-Timestamp` | Unix seconds when Varis signed the request. |
| `X-Varis-Signature` | Base64 Ed25519 signature over `timestamp.rawBody`. |
| `X-Varis-Key-Id` | Which key signed it. Use this to pick from the key list. |

## Get the public key

Fetch `https://api.varis.mx/.well-known/varis-signing-keys` and cache the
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

## Two rules

Verify against the **raw request body**, byte for byte. If your framework parses
JSON before you see it, re-serializing produces different key ordering and
verification fails. Capture the raw bytes first.

Reject requests older than **five minutes**. The timestamp is inside the signed
data, so an attacker cannot change it, but a valid old request can still be
replayed without this check.

## Node.js

```js
import { verify } from "node:crypto";

export function verifyVaris(rawBody, headers, publicKeyPem) {
  const timestamp = headers["x-varis-timestamp"];
  const signature = headers["x-varis-signature"];
  if (!timestamp || !signature) return false;

  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (age > 300) return false;

  return verify(
    null,
    Buffer.from(`${timestamp}.${rawBody}`),
    publicKeyPem,
    Buffer.from(signature, "base64"),
  );
}
```

If you use the Varis SDK, import `verifyVarisSignature` instead. It fetches and
caches the key list for you.

## Python

```python
import base64
import time

from cryptography.hazmat.primitives.serialization import load_pem_public_key
from cryptography.exceptions import InvalidSignature


def verify_varis(raw_body: bytes, headers: dict, public_key_pem: bytes) -> bool:
    timestamp = headers.get("x-varis-timestamp")
    signature = headers.get("x-varis-signature")
    if not timestamp or not signature:
        return False

    if abs(time.time() - int(timestamp)) > 300:
        return False

    public_key = load_pem_public_key(public_key_pem)
    signed = f"{timestamp}.".encode() + raw_body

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

func VerifyVaris(rawBody []byte, timestamp, signature string, publicKey ed25519.PublicKey) bool {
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

	signed := append([]byte(timestamp+"."), rawBody...)
	return ed25519.Verify(publicKey, signed, sig)
}
```

Parse the PEM with `x509.ParsePKIXPublicKey` and assert to
`ed25519.PublicKey`.

## What to do when verification fails

Return `401`. Do not process the request and do not return detail about why it
failed. Varis records the response and surfaces it to the agent owner as a
provider error.