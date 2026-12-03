import {
  createHash,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
  sign,
} from "node:crypto";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server";

/**
 * Ein Passkey in Software, für Tests: legt wie ein echter Authenticator ein
 * ES256-Schlüsselpaar an und beantwortet Registrierung und Anmeldung, mit
 * Attestation „none“. Die Antworten prüft die echte WebAuthn-Bibliothek.
 */
export class SoftAuthenticator {
  readonly credentialId = randomBytes(16).toString("base64url");
  private readonly keys = generateKeyPairSync("ec", { namedCurve: "P-256" });
  private counter = 0;
  /** Die Nutzerkennung, die die Registrierung mitgab. */
  userHandle: string | null = null;

  constructor(
    private readonly origin = "http://localhost:3000",
    private readonly flags = { userVerified: true },
  ) {}

  register(
    options: PublicKeyCredentialCreationOptionsJSON,
    overrides: { origin?: string; rpId?: string } = {},
  ): RegistrationResponseJSON {
    this.userHandle = options.user.id;
    const clientDataJSON = this.clientData(
      "webauthn.create",
      options.challenge,
      overrides.origin,
    );
    const authData = Buffer.concat([
      this.authDataHead(overrides.rpId ?? options.rp.id ?? "", 0x40),
      Buffer.alloc(16), // AAGUID
      u16(Buffer.from(this.credentialId, "base64url").length),
      Buffer.from(this.credentialId, "base64url"),
      coseKey(this.keys.publicKey),
    ]);
    const attestationObject = cbor(
      new Map<string, unknown>([
        ["fmt", "none"],
        ["attStmt", new Map()],
        ["authData", authData],
      ]),
    );
    return {
      id: this.credentialId,
      rawId: this.credentialId,
      type: "public-key",
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64url(clientDataJSON),
        attestationObject: b64url(attestationObject),
        transports: ["internal"],
      },
    };
  }

  authenticate(
    options: PublicKeyCredentialRequestOptionsJSON,
    overrides: { origin?: string; rpId?: string; counter?: number } = {},
  ): AuthenticationResponseJSON {
    this.counter = overrides.counter ?? this.counter + 1;
    const clientDataJSON = this.clientData(
      "webauthn.get",
      options.challenge,
      overrides.origin,
    );
    const authData = this.authDataHead(overrides.rpId ?? options.rpId ?? "", 0);
    const signature = sign(
      "sha256",
      Buffer.concat([authData, sha256(clientDataJSON)]),
      this.keys.privateKey,
    );
    return {
      id: this.credentialId,
      rawId: this.credentialId,
      type: "public-key",
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64url(clientDataJSON),
        authenticatorData: b64url(authData),
        signature: b64url(signature),
        userHandle: this.userHandle ?? undefined,
      },
    };
  }

  private clientData(type: string, challenge: string, origin?: string) {
    return Buffer.from(
      JSON.stringify({
        type,
        challenge,
        origin: origin ?? this.origin,
        crossOrigin: false,
      }),
    );
  }

  /** rpIdHash, Flags (UP, UV je nach Einstellung, dazu `extra`), Zähler. */
  private authDataHead(rpId: string, extra: number): Buffer {
    const flags = 0x01 | (this.flags.userVerified ? 0x04 : 0) | extra;
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.counter);
    return Buffer.concat([
      sha256(Buffer.from(rpId)),
      Buffer.of(flags),
      counter,
    ]);
  }
}

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest();
const b64url = (data: Buffer) => data.toString("base64url");
const u16 = (n: number) => Buffer.of(n >> 8, n & 0xff);

/** Der öffentliche Schlüssel als COSE-Key (EC2, P-256, ES256). */
function coseKey(publicKey: KeyObject): Buffer {
  const jwk = publicKey.export({ format: "jwk" });
  return cbor(
    new Map<number, unknown>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x ?? "", "base64url")],
      [-3, Buffer.from(jwk.y ?? "", "base64url")],
    ]),
  );
}

/** Ein CBOR-Kodierer für das Wenige, das Attestation und COSE-Key brauchen. */
function cbor(value: unknown): Buffer {
  if (typeof value === "number") {
    return value >= 0 ? head(0, value) : head(1, -1 - value);
  }
  if (typeof value === "string") {
    const bytes = Buffer.from(value);
    return Buffer.concat([head(3, bytes.length), bytes]);
  }
  if (Buffer.isBuffer(value))
    return Buffer.concat([head(2, value.length), value]);
  if (value instanceof Map) {
    const parts = [head(5, value.size)];
    for (const [k, v] of value) parts.push(cbor(k), cbor(v));
    return Buffer.concat(parts);
  }
  throw new Error(`CBOR: nicht unterstützt: ${String(value)}`);
}

function head(major: number, n: number): Buffer {
  if (n < 24) return Buffer.of((major << 5) | n);
  if (n < 0x100) return Buffer.of((major << 5) | 24, n);
  return Buffer.of((major << 5) | 25, n >> 8, n & 0xff);
}
