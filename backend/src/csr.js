import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const execFileAsync = promisify(execFile);

export async function createCsrDer(domains, privateKeyPem) {
  const dir = await mkdtemp(join(tmpdir(), "sslgenro-csr-"));
  const keyPath = join(dir, "key.pem");
  const csrPath = join(dir, "csr.der");
  const confPath = join(dir, "openssl.cnf");
  const cn = domains[0].replace(/^\*\./, "");
  if (/[\r\n=]/.test(cn) || domains.some((d) => /[\r\n,]/.test(d))) {
    throw new Error("Invalid domain in CSR.");
  }
  const san = domains.map((d) => `DNS:${d}`).join(",");
  const conf = `[req]
distinguished_name = dn
prompt = no
[dn]
CN = ${cn}
[SAN]
subjectAltName = ${san}
`;
  await writeFile(keyPath, privateKeyPem);
  await writeFile(confPath, conf);
  await execFileAsync("openssl", [
    "req",
    "-new",
    "-sha256",
    "-key",
    keyPath,
    "-outform",
    "DER",
    "-out",
    csrPath,
    "-config",
    confPath,
    "-reqexts",
    "SAN",
  ]);
  return readFile(csrPath);
}
