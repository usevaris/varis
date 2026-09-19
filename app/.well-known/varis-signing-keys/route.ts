import { NextResponse } from "next/server";
import { publicKeyPem, VARIS_SIGNING_KEY_ID } from "@/lib/crypto/signing";

/**
 * Publishes the Varis request-signing public key.
 *
 * The response is a list from day one. When a second key is added, providers
 * that already cache the list handle it without a code change.
 */
export const dynamic = "force-static";

export function GET() {
  return NextResponse.json(
    {
      keys: [
        {
          kid: VARIS_SIGNING_KEY_ID,
          alg: "Ed25519",
          use: "sig",
          public_key_pem: publicKeyPem(),
        },
      ],
    },
    { headers: { "Cache-Control": "public, max-age=3600" } },
  );
}
