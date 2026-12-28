/**
 * End-to-end test for MCPB signing and verification
 *
 * This test:
 * 1. Creates a test MCPB file
 * 2. Generates a self-signed certificate for testing
 * 3. Signs the MCPB file
 * 4. Verifies the signature
 * 5. Tests various failure scenarios
 */

import childProcess from "child_process";
import * as fs from "fs";
import forge from "node-forge";
import * as path from "path";

import {
  signMcpbFile,
  unsignMcpbFile,
  verifyCertificateChain,
  verifyMcpbFile,
} from "../src/node/sign.js";

// Test directory
const TEST_DIR = path.join(__dirname, "test-output");

// Ensure test directory exists
if (!fs.existsSync(TEST_DIR)) {
  fs.mkdirSync(TEST_DIR, { recursive: true });
}

// Test file paths
const TEST_MCPB = path.join(TEST_DIR, "test.mcpb");
const SELF_SIGNED_CERT = path.join(TEST_DIR, "self-signed.crt");
const SELF_SIGNED_KEY = path.join(TEST_DIR, "self-signed.key");
const CA_CERT = path.join(TEST_DIR, "ca.crt");
const CA_KEY = path.join(TEST_DIR, "ca.key");
const SIGNED_CERT = path.join(TEST_DIR, "signed.crt");
const SIGNED_KEY = path.join(TEST_DIR, "signed.key");

/**
 * Generate a self-signed certificate for testing
 */
function generateSelfSignedCert() {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();

  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date();
  cert.validity.notAfter = new Date();
  cert.validity.notAfter.setFullYear(cert.validity.notBefore.getFullYear() + 1);

  const attrs = [
    { name: "commonName", value: "Test MCPB Publisher" },
    { name: "countryName", value: "US" },
    { name: "organizationName", value: "Test Org" },
  ];

  cert.setSubject(attrs);
  cert.setIssuer(attrs);

  // Add extensions
  cert.setExtensions([
    {
      name: "basicConstraints",
      cA: false,
    },
    {
      name: "keyUsage",
      keyCertSign: false,
      digitalSignature: true,
      nonRepudiation: true,
      keyEncipherment: false,
      dataEncipherment: false,
    },
    {
      name: "extKeyUsage",
      codeSigning: true,
    },
  ]);

  // Self-sign
  cert.sign(keys.privateKey, forge.md.sha256.create());

  // Write files
  fs.writeFileSync(SELF_SIGNED_CERT, forge.pki.certificateToPem(cert));
  fs.writeFileSync(SELF_SIGNED_KEY, forge.pki.privateKeyToPem(keys.privateKey));
}

/**
 * Generate a CA and signed certificate for testing
 */
function generateCASignedCert() {
  // Generate CA
  const caKeys = forge.pki.rsa.generateKeyPair(2048);
  const caCert = forge.pki.createCertificate();

  caCert.publicKey = caKeys.publicKey;
  caCert.serialNumber = "01";
  caCert.validity.notBefore = new Date();
  caCert.validity.notAfter = new Date();
  caCert.validity.notAfter.setFullYear(
    caCert.validity.notBefore.getFullYear() + 10,
  );

  const caAttrs = [
    { name: "commonName", value: "Test CA" },
    { name: "countryName", value: "US" },
    { name: "organizationName", value: "Test CA Org" },
  ];

  caCert.setSubject(caAttrs);
  caCert.setIssuer(caAttrs);

  caCert.setExtensions([
    {
      name: "basicConstraints",
      cA: true,
    },
    {
      name: "keyUsage",
      keyCertSign: true,
      digitalSignature: true,
      cRLSign: true,
    },
  ]);

  caCert.sign(caKeys.privateKey, forge.md.sha256.create());

  // Generate signed certificate
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();

  cert.publicKey = keys.publicKey;
  cert.serialNumber = "02";
  cert.validity.notBefore = new Date();
  cert.validity.notAfter = new Date();
  cert.validity.notAfter.setFullYear(cert.validity.notBefore.getFullYear() + 1);

  const attrs = [
    { name: "commonName", value: "Test Publisher (CA Signed)" },
    { name: "countryName", value: "US" },
    { name: "organizationName", value: "Test Publisher Org" },
  ];

  cert.setSubject(attrs);
  cert.setIssuer(caCert.subject.attributes);

  cert.setExtensions([
    {
      name: "basicConstraints",
      cA: false,
    },
    {
      name: "keyUsage",
      digitalSignature: true,
      nonRepudiation: true,
    },
    {
      name: "extKeyUsage",
      codeSigning: true,
    },
  ]);

  // Sign with CA
  cert.sign(caKeys.privateKey, forge.md.sha256.create());

  // Write files
  fs.writeFileSync(CA_CERT, forge.pki.certificateToPem(caCert));
  fs.writeFileSync(CA_KEY, forge.pki.privateKeyToPem(caKeys.privateKey));
  fs.writeFileSync(SIGNED_CERT, forge.pki.certificateToPem(cert));
  fs.writeFileSync(SIGNED_KEY, forge.pki.privateKeyToPem(keys.privateKey));
}

/**
 * Create a test MCPB file (just a simple ZIP)
 */
function createTestDxt() {
  // Create a simple ZIP file content
  // This is a minimal valid ZIP with one file
  const zipContent = Buffer.from([
    0x50,
    0x4b,
    0x03,
    0x04, // Local file header signature
    0x14,
    0x00, // Version needed
    0x00,
    0x00, // Flags
    0x00,
    0x00, // Compression method (stored)
    0x00,
    0x00, // Last mod time
    0x00,
    0x00, // Last mod date
    0x00,
    0x00,
    0x00,
    0x00, // CRC-32
    0x0d,
    0x00,
    0x00,
    0x00, // Compressed size
    0x0d,
    0x00,
    0x00,
    0x00, // Uncompressed size
    0x0c,
    0x00, // Filename length
    0x00,
    0x00, // Extra field length
    // Filename: "manifest.json"
    0x6d,
    0x61,
    0x6e,
    0x69,
    0x66,
    0x65,
    0x73,
    0x74,
    0x2e,
    0x6a,
    0x73,
    0x6f,
    0x6e,
    // File content: '{"test":true}'
    0x7b,
    0x22,
    0x74,
    0x65,
    0x73,
    0x74,
    0x22,
    0x3a,
    0x74,
    0x72,
    0x75,
    0x65,
    0x7d,
    // Central directory
    0x50,
    0x4b,
    0x01,
    0x02, // Central directory signature
    0x14,
    0x00, // Version made by
    0x14,
    0x00, // Version needed
    0x00,
    0x00, // Flags
    0x00,
    0x00, // Compression method
    0x00,
    0x00, // Last mod time
    0x00,
    0x00, // Last mod date
    0x00,
    0x00,
    0x00,
    0x00, // CRC-32
    0x0d,
    0x00,
    0x00,
    0x00, // Compressed size
    0x0d,
    0x00,
    0x00,
    0x00, // Uncompressed size
    0x0c,
    0x00, // Filename length
    0x00,
    0x00, // Extra field length
    0x00,
    0x00, // File comment length
    0x00,
    0x00, // Disk number
    0x00,
    0x00, // Internal attributes
    0x00,
    0x00,
    0x00,
    0x00, // External attributes
    0x00,
    0x00,
    0x00,
    0x00, // Offset of local header
    // Filename: "manifest.json"
    0x6d,
    0x61,
    0x6e,
    0x69,
    0x66,
    0x65,
    0x73,
    0x74,
    0x2e,
    0x6a,
    0x73,
    0x6f,
    0x6e,
    // End of central directory
    0x50,
    0x4b,
    0x05,
    0x06, // End of central directory signature
    0x00,
    0x00, // Disk number
    0x00,
    0x00, // Start disk
    0x01,
    0x00, // Number of central directory records on this disk
    0x01,
    0x00, // Total number of central directory records
    0x3a,
    0x00,
    0x00,
    0x00, // Size of central directory
    0x34,
    0x00,
    0x00,
    0x00, // Offset of central directory
    0x00,
    0x00, // Comment length
  ]);

  fs.writeFileSync(TEST_MCPB, zipContent);
}

/**
 * Test signing with self-signed certificate
 */
async function testSelfSignedSigning() {
  // Create a copy for this test
  const testFile = path.join(TEST_DIR, "test-self-signed.dxt");
  fs.copyFileSync(TEST_MCPB, testFile);

  // Sign the file
  expect(() =>
    signMcpbFile(testFile, SELF_SIGNED_CERT, SELF_SIGNED_KEY),
  ).not.toThrow();

  // Verify the signature
  const result = await verifyMcpbFile(testFile);

  // Self-signed certs may not be trusted by OS, so we accept either status
  expect(["self-signed", "unsigned"]).toContain(result.status);

  // Clean up
  fs.unlinkSync(testFile);
}

/**
 * Test signing with CA-signed certificate
 */
async function testCASignedSigning() {
  // Create a copy for this test
  const testFile = path.join(TEST_DIR, "test-ca-signed.dxt");
  fs.copyFileSync(TEST_MCPB, testFile);

  // Sign the file with intermediate
  expect(() =>
    signMcpbFile(testFile, SIGNED_CERT, SIGNED_KEY, [CA_CERT]),
  ).not.toThrow();

  // Verify the signature
  const result = await verifyMcpbFile(testFile);

  // CA-signed status depends on whether test CA is trusted by OS
  expect(["signed", "unsigned"]).toContain(result.status);

  // Clean up
  fs.unlinkSync(testFile);
}

/**
 * Test tampering detection
 */
async function testTamperingDetection() {
  // Create a copy and sign it
  const testFile = path.join(TEST_DIR, "test-tampered.dxt");
  fs.copyFileSync(TEST_MCPB, testFile);
  signMcpbFile(testFile, SELF_SIGNED_CERT, SELF_SIGNED_KEY);

  // Read the signed file
  const signedContent = fs.readFileSync(testFile);

  // Tamper with the content (change a byte in the ZIP portion)
  const tamperedContent = Buffer.from(signedContent);
  tamperedContent[10] = (tamperedContent[10] + 1) % 256;
  fs.writeFileSync(testFile, tamperedContent);

  // Try to verify - should fail
  const result = await verifyMcpbFile(testFile);
  expect(result.status).toBe("unsigned");

  // Clean up
  fs.unlinkSync(testFile);
}

/**
 * Test unsigned file verification
 */
async function testUnsignedFile() {
  const result = await verifyMcpbFile(TEST_MCPB);
  expect(result.status).toBe("unsigned");
}

/**
 * Test signature removal
 */
async function testSignatureRemoval() {
  // Create a copy and sign it
  const testFile = path.join(TEST_DIR, "test-remove-sig.dxt");
  fs.copyFileSync(TEST_MCPB, testFile);
  signMcpbFile(testFile, SELF_SIGNED_CERT, SELF_SIGNED_KEY);

  // Verify it's signed (or at least has signature data)
  await verifyMcpbFile(testFile);

  // Remove signature
  expect(() => unsignMcpbFile(testFile)).not.toThrow();

  // Verify it's unsigned
  const afterResult = await verifyMcpbFile(testFile);
  expect(afterResult.status).toBe("unsigned");

  // Clean up
  fs.unlinkSync(testFile);
}

describe("MCPB Signing E2E Tests", () => {
  beforeAll(() => {
    // Ensure test directory exists
    if (!fs.existsSync(TEST_DIR)) {
      fs.mkdirSync(TEST_DIR, { recursive: true });
    }

    // Setup
    generateSelfSignedCert();
    generateCASignedCert();
    createTestDxt();
  });

  afterAll(() => {
    // Cleanup
    try {
      fs.rmSync(TEST_DIR, { recursive: true, force: true });
    } catch (e) {
      // Ignore cleanup errors
    }
  });

  it("should sign and verify with self-signed certificate", async () => {
    await testSelfSignedSigning();
  });

  it("should sign and verify with CA-signed certificate", async () => {
    await testCASignedSigning();
  });

  it("should detect tampering", async () => {
    await testTamperingDetection();
  });

  it("should identify unsigned files", async () => {
    await testUnsignedFile();
  });

  it("should remove signatures", async () => {
    await testSignatureRemoval();
  });

  it("should update EOCD comment_length after signing", async () => {
    const testFile = path.join(TEST_DIR, "test-eocd.mcpb");
    fs.copyFileSync(TEST_MCPB, testFile);

    // Read original EOCD comment_length
    const originalContent = fs.readFileSync(testFile);
    let eocdOffset = -1;
    for (let i = originalContent.length - 22; i >= 0; i--) {
      if (originalContent.readUInt32LE(i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    expect(eocdOffset).toBeGreaterThanOrEqual(0);
    const originalCommentLength = originalContent.readUInt16LE(eocdOffset + 20);
    expect(originalCommentLength).toBe(0); // Fresh ZIP has no comment

    // Sign the file
    signMcpbFile(testFile, SELF_SIGNED_CERT, SELF_SIGNED_KEY);

    // Read signed file and verify EOCD comment_length was updated
    const signedContent = fs.readFileSync(testFile);
    let signedEocdOffset = -1;
    for (let i = signedContent.length - 22; i >= 0; i--) {
      if (signedContent.readUInt32LE(i) === 0x06054b50) {
        signedEocdOffset = i;
        break;
      }
    }
    expect(signedEocdOffset).toBeGreaterThanOrEqual(0);
    const signedCommentLength = signedContent.readUInt16LE(
      signedEocdOffset + 20,
    );

    // Comment length should equal everything after the EOCD record's original end
    const eocdMinSize = 22; // minimum EOCD size (no comment)
    const dataAfterEocd =
      signedContent.length -
      (signedEocdOffset + eocdMinSize + originalCommentLength);
    expect(signedCommentLength).toBe(dataAfterEocd);
    expect(signedCommentLength).toBeGreaterThan(0);

    // Clean up
    fs.unlinkSync(testFile);
  });

  it("should verify Linux certificate chains with OpenSSL codesign and OpenSSL 3.0 EKU fallback (#307)", async () => {
    const origPlatform = process.platform;
    Object.defineProperty(process, "platform", {
      value: "linux",
      configurable: true,
    });
    const realExecFile = childProcess.execFile;
    const caCert = forge.pki.certificateFromPem(
      fs.readFileSync(CA_CERT, "utf-8"),
    );
    const caKey = forge.pki.privateKeyFromPem(fs.readFileSync(CA_KEY, "utf-8"));

    const interKeys = forge.pki.rsa.generateKeyPair(2048);
    const interCert = forge.pki.createCertificate();
    interCert.publicKey = interKeys.publicKey;
    interCert.serialNumber = "03";
    interCert.validity = { ...caCert.validity };
    interCert.setSubject([{ name: "commonName", value: "Test Inter CA" }]);
    interCert.setIssuer(caCert.subject.attributes);
    interCert.setExtensions([
      { name: "basicConstraints", critical: true, cA: true },
      { name: "keyUsage", critical: true, keyCertSign: true, cRLSign: true },
    ]);
    interCert.sign(caKey, forge.md.sha256.create());
    const interBuf = Buffer.from(forge.pki.certificateToPem(interCert));

    const leafPubKey = forge.pki.certificateFromPem(
      fs.readFileSync(SIGNED_CERT, "utf-8"),
    ).publicKey;
    const issueLeaf = (
      serial: string,
      cn: string,
      exts: Record<string, unknown>[],
    ): Buffer => {
      const leaf = forge.pki.createCertificate();
      leaf.publicKey = leafPubKey;
      leaf.serialNumber = serial;
      leaf.validity = { ...caCert.validity };
      leaf.setSubject([{ name: "commonName", value: cn }]);
      leaf.setIssuer(interCert.subject.attributes);
      leaf.setExtensions(structuredClone(exts));
      leaf.sign(interKeys.privateKey, forge.md.sha256.create());
      return Buffer.from(forge.pki.certificateToPem(leaf));
    };

    const bc = { name: "basicConstraints", cA: false };
    const ku = { name: "keyUsage", critical: true, digitalSignature: true };
    const kuCa = { ...ku, keyCertSign: true };
    const cs = { name: "extKeyUsage", codeSigning: true };
    const cases: Array<[Buffer, Buffer[] | undefined, boolean]> = [
      [issueLeaf("04", "CS", [bc, ku, cs]), [interBuf], true],
      [
        issueLeaf("05", "TLS", [
          bc,
          ku,
          { name: "extKeyUsage", serverAuth: true },
        ]),
        [interBuf],
        false,
      ],
      [
        issueLeaf("06", "Mixed", [bc, ku, { ...cs, serverAuth: true }]),
        [interBuf],
        false,
      ],
      [issueLeaf("07", "NoEKU", [bc, ku]), [interBuf], false],
      [issueLeaf("08", "NoKU", [bc, cs]), [interBuf], false],
      [issueLeaf("09", "CertSignKU", [bc, kuCa, cs]), [interBuf], false],
      [fs.readFileSync(SELF_SIGNED_CERT), undefined, false],
    ];

    let simulateOpenSsl30 = false;
    const seenPurposes: string[] = [];

    jest.spyOn(childProcess, "execFile").mockImplementation(((
      file: string,
      args: readonly string[],
      cb: (
        err: childProcess.ExecFileException | null,
        stdout: string,
        stderr: string,
      ) => void,
    ) => {
      const argv = [...args];
      expect(file).toBe("openssl");
      expect(argv).not.toContain("codesigning");
      const purposeIdx = argv.indexOf("-purpose");
      if (purposeIdx !== -1) {
        seenPurposes.push(argv[purposeIdx + 1]);
        if (simulateOpenSsl30) {
          const msg = "verify: Invalid purpose codesign\n";
          cb(Object.assign(new Error(msg), { stderr: msg }), "", msg);
          return {} as childProcess.ChildProcess;
        }
      }
      const caPathIdx = argv.indexOf("-CApath");
      if (argv[0] === "verify" && caPathIdx !== -1) {
        argv.splice(caPathIdx, 2, "-CAfile", CA_CERT);
      }
      return realExecFile(file, argv, cb);
    }) as unknown as typeof childProcess.execFile);

    try {
      for (const fallback of [false, true]) {
        simulateOpenSsl30 = fallback;
        for (const [leaf, chain, expected] of cases) {
          expect(await verifyCertificateChain(leaf, chain)).toBe(expected);
        }
      }
      expect(seenPurposes).toContain("codesign");
    } finally {
      jest.restoreAllMocks();
      Object.defineProperty(process, "platform", {
        value: origPlatform,
        configurable: true,
      });
    }
  }, 30000);
});
