import "server-only";
import { publicKeyPem, VARIS_SIGNING_KEY_ID } from "./signing";

export type SigningKeyView = {
  keyId: string;
  publicKeyPem: string;
  wellKnownUrl: string;
};

/**
 * Reads the Varis public signing key for display on the Developer page.
 *
 * This is the platform key, not the owner's. Every invocation Varis sends is
 * signed with it, and every provider verifies against the same one. Label it
 * "Varis signing key" in the UI, never "your key", or providers will cache it
 * per account and break when it rotates.
 *
 * Derived from the private key rather than stored separately, so there is no
 * second environment variable that can drift out of sync.
 */
export function getSigningKeyView(): SigningKeyView {
  return {
    keyId: VARIS_SIGNING_KEY_ID,
    publicKeyPem: publicKeyPem(),
    wellKnownUrl: `${process.env.VARIS_API_URL}/.well-known/varis-signing-keys`,
  };
}
