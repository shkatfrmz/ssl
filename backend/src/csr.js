import { createPrivateKey, createPublicKey, sign } from "node:crypto";

function der(tag, ...parts) {
  const body = Buffer.concat(parts);
  if (body.length < 128) return Buffer.concat([Buffer.from([tag, body.length]), body]);
  const len = [];
  for (let n = body.length; n > 0; n >>= 8) len.unshift(n & 0xff);
  return Buffer.concat([Buffer.from([tag, 0x80 | len.length, ...len]), body]);
}

const seq = (...parts) => der(0x30, ...parts);
const set = (...parts) => der(0x31, ...parts);
const oid = (hex) => der(0x06, Buffer.from(hex, "hex"));

const OID_COMMON_NAME = oid("550403");
const OID_SUBJECT_ALT_NAME = oid("551d11");
const OID_EXTENSION_REQUEST = oid("2a864886f70d01090e");
const SIGNED_ECDSA_SHA256 = seq(oid("2a8648ce3d040302"));
const SIGNED_RSA_SHA256 = seq(oid("2a864886f70d01010b"), der(0x05));

// PKCS#10 request for a P-256 or RSA key, built without the openssl binary because
// serverless runtimes do not ship one.
export function createCsrDer(domains, privateKeyPem) {
  if (!domains.length || domains.some((d) => !/^[a-z0-9.*-]+$/i.test(d))) {
    throw new Error("Invalid domain in CSR.");
  }
  const key = createPrivateKey(privateKeyPem);
  const spki = createPublicKey(key).export({ type: "spki", format: "der" });
  // A common name is limited to 64 characters; the SAN list is what counts.
  const cn = domains.map((d) => d.replace(/^\*\./, "")).find((d) => d.length <= 64);
  const subject = cn ? seq(set(seq(OID_COMMON_NAME, der(0x0c, Buffer.from(cn))))) : seq();
  const names = seq(...domains.map((d) => der(0x82, Buffer.from(d, "ascii"))));
  const extensions = seq(seq(OID_SUBJECT_ALT_NAME, der(0x04, names)));
  const attributes = der(0xa0, seq(OID_EXTENSION_REQUEST, set(extensions)));
  const info = seq(der(0x02, Buffer.from([0])), subject, spki, attributes);
  const signature = sign("sha256", info, { key, dsaEncoding: "der" });
  const algorithm = key.asymmetricKeyType === "rsa" ? SIGNED_RSA_SHA256 : SIGNED_ECDSA_SHA256;
  return seq(info, algorithm, der(0x03, Buffer.from([0]), signature));
}
