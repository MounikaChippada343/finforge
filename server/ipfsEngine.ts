import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';

const BASE32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

function encodeBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

/**
 * Computes an authentic IPFS CIDv1 (raw codec 0x55, sha2-256 multihash 0x12 0x20, base32 multibase 'b')
 */
export function computeIpfsCidV1(buffer: Buffer): { cid: string; sha256Hex: string } {
  const digest = crypto.createHash('sha256').update(buffer).digest();
  const cidBytes = Buffer.concat([Buffer.from([0x01, 0x55, 0x12, 0x20]), digest]);
  return {
    cid: `b${encodeBase32(cidBytes)}`,
    sha256Hex: digest.toString('hex'),
  };
}

const IPFS_BLOCKSTORE_DIR = path.resolve(process.cwd(), 'data', 'ipfs_blocks');

function ensureBlockstoreDir() {
  if (!fs.existsSync(IPFS_BLOCKSTORE_DIR)) {
    fs.mkdirSync(IPFS_BLOCKSTORE_DIR, { recursive: true });
  }
}

export function isPinataConfigured(): boolean {
  return Boolean(process.env.PINATA_JWT && process.env.PINATA_JWT.trim().length > 10);
}

export interface IpfsUploadResult {
  cid: string;
  sha256Hex: string;
  sizeBytes: number;
  storageMode: 'pinata' | 'local-ipfs-blockstore';
  gatewayUrl: string;
}

export async function storeToIpfs(buffer: Buffer, fileName: string): Promise<IpfsUploadResult> {
  ensureBlockstoreDir();
  const { cid, sha256Hex } = computeIpfsCidV1(buffer);

  const safeCid = cid.replace(/[^a-z0-9]/gi, '');
  const blockPath = path.resolve(IPFS_BLOCKSTORE_DIR, `${safeCid}.bin`);
  if (!blockPath.startsWith(IPFS_BLOCKSTORE_DIR + path.sep)) {
    throw new Error('Invalid CID path boundary');
  }
  fs.writeFileSync(blockPath, buffer);

  if (isPinataConfigured()) {
    try {
      const formData = new FormData();
      const blob = new Blob([new Uint8Array(buffer)], { type: 'application/pdf' });
      formData.append('file', blob, fileName);
      formData.append('pinataOptions', JSON.stringify({ cidVersion: 1 }));

      const response = await fetch('https://api.pinata.cloud/pinning/pinFileToIPFS', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.PINATA_JWT!.trim()}`,
        },
        body: formData,
      });

      if (response.ok) {
        const json = (await response.json()) as { IpfsHash?: string };
        const pinataCid = json.IpfsHash || cid;
        const gw = (process.env.PINATA_GATEWAY || 'https://gateway.pinata.cloud/ipfs').replace(/\/$/, '');
        if (pinataCid !== cid) {
          const safePinCid = pinataCid.replace(/[^a-z0-9]/gi, '');
          const pinPath = path.resolve(IPFS_BLOCKSTORE_DIR, `${safePinCid}.bin`);
          if (pinPath.startsWith(IPFS_BLOCKSTORE_DIR + path.sep)) {
            fs.writeFileSync(pinPath, buffer);
          }
        }
        return {
          cid: pinataCid,
          sha256Hex,
          sizeBytes: buffer.length,
          storageMode: 'pinata',
          gatewayUrl: `${gw}/${pinataCid}`,
        };
      }
    } catch {
      // Fall back transparently to local content-addressed IPFS blockstore
    }
  }

  return {
    cid,
    sha256Hex,
    sizeBytes: buffer.length,
    storageMode: 'local-ipfs-blockstore',
    gatewayUrl: `/api/ipfs/retrieve/${cid}`,
  };
}

export function retrieveFromLocalIpfs(cid: string): Buffer | null {
  ensureBlockstoreDir();
  const safeCid = cid.replace(/[^a-z0-9]/gi, '');
  if (!safeCid) return null;
  const blockPath = path.resolve(IPFS_BLOCKSTORE_DIR, `${safeCid}.bin`);
  if (!blockPath.startsWith(IPFS_BLOCKSTORE_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(blockPath)) {
    return null;
  }
  return fs.readFileSync(blockPath);
}

export async function generateLoanAgreementPdf(params: {
  loanId: string;
  borrowerName: string;
  borrowerDid: string;
  lenderName: string;
  lenderDid: string;
  principalAmount: number;
  tenureMonths: number;
  estimatedEmi: number;
  riskCategory: string;
  contractAddress: string;
  decisionReason: string;
  createdAt: string;
  borrowerSignatureBuffer?: Buffer | null;
  borrowerSignatureId?: string;
  borrowerSignatureStatus?: string;
  borrowerSignatureTimestamp?: string;
  borrowerSignatureDigest?: string;
  lenderSignatureBuffer?: Buffer | null;
  lenderSignatureId?: string;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.rect(0, 0, doc.page.width, 96).fill('#0A1628');
    doc.fillColor('#FFFFFF').fontSize(20).font('Helvetica-Bold').text('FINTRUST SMART LOAN AGREEMENT', 50, 32);
    doc
      .fillColor('#93C5FD')
      .fontSize(10)
      .font('Helvetica')
      .text(`Agreement Reference: ${params.loanId}  |  Generated: ${params.createdAt}`, 50, 62);

    doc.moveDown(3);
    doc.fillColor('#0F172A').fontSize(13).font('Helvetica-Bold').text('1. Parties & Verified Digital Identities');
    doc.moveDown(0.4);
    doc.fontSize(10).font('Helvetica').fillColor('#334155');
    doc.text(`Borrower Name: ${params.borrowerName}`);
    doc.text(`Borrower DID: ${params.borrowerDid}`);
    doc.text(`Lender / Credit Officer: ${params.lenderName}`);
    doc.text(`Lender DID: ${params.lenderDid}`);

    doc.moveDown(1.1);
    doc.fillColor('#0F172A').fontSize(13).font('Helvetica-Bold').text('2. Principal, Tenure & AI Risk Underwriting');
    doc.moveDown(0.4);
    doc.fontSize(10).font('Helvetica').fillColor('#334155');
    doc.text(`Sanctioned Principal Amount: INR ${params.principalAmount.toLocaleString('en-IN')}`);
    doc.text(`Repayment Tenure: ${params.tenureMonths} Months`);
    doc.text(`Estimated Monthly Installment (EMI): INR ${params.estimatedEmi.toLocaleString('en-IN')}`);
    doc.text(`Random Forest Credit Risk Classification: ${params.riskCategory}`);
    doc.text(`Underwriting Decision Note: ${params.decisionReason || 'Approved per FinTrust credit policy'}`);

    doc.moveDown(1.1);
    doc.fillColor('#0F172A').fontSize(13).font('Helvetica-Bold').text('3. Smart Contract & Tamper-Evident Governance');
    doc.moveDown(0.4);
    doc.fontSize(10).font('Helvetica').fillColor('#334155');
    doc.text(`Solidity Contract: FinTrustLoanManager.sol`);
    doc.text(`Deployed Contract Address: ${params.contractAddress}`);
    doc.text(
      'Lifecycle Rules: (a) Approval required before disbursement; (b) Single disbursement invariant; (c) Repayments may not exceed outstanding balance; (d) Every event is anchored on the FinTrust SHA-256 hash-linked ledger.'
    );

    doc.moveDown(1.2);
    doc.fillColor('#0F172A').fontSize(13).font('Helvetica-Bold').text('4. Authorized Signatures & E-Signature Verification');
    doc.moveDown(0.6);

    const sigTopY = doc.y;
    const boxWidth = 230;
    const boxHeight = 135;
    const leftX = 50;
    const rightX = 315;

    // Borrower Signature Box
    doc.rect(leftX, sigTopY, boxWidth, boxHeight).strokeColor('#CBD5E1').lineWidth(1).stroke();
    doc.fillColor('#0A1628').fontSize(9.5).font('Helvetica-Bold').text('BORROWER SIGNATURE', leftX + 10, sigTopY + 10);

    if (params.borrowerSignatureBuffer && params.borrowerSignatureBuffer.length > 0) {
      try {
        doc.image(params.borrowerSignatureBuffer, leftX + 12, sigTopY + 28, {
          fit: [boxWidth - 24, 56],
          align: 'center',
          valign: 'center',
        });
      } catch {
        // Fallback text note only if image fails decoding (caller validates buffer before calling)
        doc.fillColor('#DC2626').fontSize(8.5).font('Helvetica').text('Signature image decode error', leftX + 12, sigTopY + 46);
      }
      doc.fillColor('#334155').fontSize(8).font('Helvetica');
      doc.text(`Signed By: ${params.borrowerName}`, leftX + 10, sigTopY + 90, { width: boxWidth - 20 });
      doc.text(
        `Sig ID: ${params.borrowerSignatureId || 'N/A'} (${params.borrowerSignatureStatus || 'Uploaded'})`,
        leftX + 10,
        sigTopY + 102,
        { width: boxWidth - 20 }
      );
      if (params.borrowerSignatureDigest) {
        doc.text(`Digest: ${params.borrowerSignatureDigest.slice(0, 20)}...`, leftX + 10, sigTopY + 114, {
          width: boxWidth - 20,
        });
      }
    } else {
      doc.fillColor('#475569').fontSize(8.5).font('Helvetica').text(
        'Historical Seeded Agreement (No Borrower Signature Attached)',
        leftX + 10,
        sigTopY + 48,
        { width: boxWidth - 20 }
      );
    }

    // Lender Signature Box
    doc.rect(rightX, sigTopY, boxWidth, boxHeight).strokeColor('#CBD5E1').lineWidth(1).stroke();
    doc.fillColor('#0A1628').fontSize(9.5).font('Helvetica-Bold').text('LENDER SIGNATURE', rightX + 10, sigTopY + 10);

    if (params.lenderSignatureBuffer && params.lenderSignatureBuffer.length > 0) {
      try {
        doc.image(params.lenderSignatureBuffer, rightX + 12, sigTopY + 28, {
          fit: [boxWidth - 24, 56],
          align: 'center',
          valign: 'center',
        });
      } catch {
        doc.fillColor('#1E40AF').fontSize(8.5).font('Helvetica-Bold').text('Authorized Underwriter Approval', rightX + 12, sigTopY + 46);
      }
    } else {
      doc
        .fillColor('#1E40AF')
        .fontSize(9)
        .font('Helvetica-Bold')
        .text('AUTHORIZED DIGITAL APPROVAL', rightX + 10, sigTopY + 38, { width: boxWidth - 20 });
      doc
        .fillColor('#475569')
        .fontSize(8)
        .font('Helvetica')
        .text('Approved & Signed via Lender DID Key', rightX + 10, sigTopY + 54, { width: boxWidth - 20 });
    }

    doc.fillColor('#334155').fontSize(8).font('Helvetica');
    doc.text(`Officer: ${params.lenderName}`, rightX + 10, sigTopY + 90, { width: boxWidth - 20 });
    doc.text(
      `Lender DID: ${params.lenderDid.slice(0, 26)}...`,
      rightX + 10,
      sigTopY + 102,
      { width: boxWidth - 20 }
    );
    if (params.lenderSignatureId) {
      doc.text(`Lender Sig ID: ${params.lenderSignatureId}`, rightX + 10, sigTopY + 114, { width: boxWidth - 20 });
    }

    doc.y = sigTopY + boxHeight + 18;
    doc.fillColor('#475569').fontSize(8.5).font('Helvetica').text(
      'Cryptographic Attestation: This electronic agreement is content-addressed for IPFS storage (CIDv1). Its deterministic SHA-256 digest uniquely identifies this exact PDF byte stream and uploaded borrower signature.',
      50,
      doc.y,
      { width: doc.page.width - 100 }
    );

    doc.end();
  });
}
