import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Wallet } from 'ethers';

export type LedgerEventType =
  | 'GENESIS'
  | 'BORROWER_REGISTERED'
  | 'LENDER_REGISTERED'
  | 'LOAN_APPLIED'
  | 'AI_RISK_ASSESSED'
  | 'LOAN_APPROVED'
  | 'LOAN_REJECTED'
  | 'LOAN_DISBURSED'
  | 'REPAYMENT_COMPLETED'
  | 'IPFS_AGREEMENT_ANCHORED';

export interface LedgerBlock {
  blockIndex: number;
  txId: string;
  loanId: string;
  eventType: LedgerEventType;
  actorDid: string;
  timestamp: string;
  payloadJson: string;
  previousHash: string;
  currentHash: string;
  signature: string;
}

export interface TamperMismatch {
  blockIndex: number;
  txId: string;
  loanId: string;
  eventType: string;
  issue: 'HASH_MISMATCH' | 'PREVIOUS_HASH_BROKEN';
  storedHash: string;
  recalculatedHash: string;
  expectedPreviousHash?: string;
  actualPreviousHash?: string;
}

export interface ChainVerificationResult {
  valid: boolean;
  checkedBlocks: number;
  verifiedAt: string;
  headHash: string;
  mismatches: TamperMismatch[];
}

const VALIDATOR_KEY = crypto
  .createHash('sha256')
  .update(process.env.JWT_SECRET || 'fintrust-ledger-validator-node-key')
  .digest('hex');
const validatorWallet = new Wallet(`0x${VALIDATOR_KEY}`);

export const VALIDATOR_ADDRESS = validatorWallet.address;

export function computeBlockHash(params: {
  blockIndex: number;
  txId: string;
  loanId: string;
  eventType: string;
  actorDid: string;
  timestamp: string;
  payloadJson: string;
  previousHash: string;
}): string {
  const preimage = [
    String(params.blockIndex),
    params.txId,
    params.loanId,
    params.eventType,
    params.actorDid,
    params.timestamp,
    params.payloadJson,
    params.previousHash,
  ].join('|');
  return '0x' + crypto.createHash('sha256').update(preimage).digest('hex');
}

export async function signBlockHash(blockHash: string): Promise<string> {
  return validatorWallet.signMessage(blockHash);
}

export function verifyLedgerChain(blocks: LedgerBlock[]): ChainVerificationResult {
  const sorted = [...blocks].sort((a, b) => a.blockIndex - b.blockIndex);
  const mismatches: TamperMismatch[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const block = sorted[i];
    const recalculated = computeBlockHash({
      blockIndex: block.blockIndex,
      txId: block.txId,
      loanId: block.loanId,
      eventType: block.eventType,
      actorDid: block.actorDid,
      timestamp: block.timestamp,
      payloadJson: block.payloadJson,
      previousHash: block.previousHash,
    });

    if (recalculated !== block.currentHash) {
      mismatches.push({
        blockIndex: block.blockIndex,
        txId: block.txId,
        loanId: block.loanId,
        eventType: block.eventType,
        issue: 'HASH_MISMATCH',
        storedHash: block.currentHash,
        recalculatedHash: recalculated,
      });
    }

    if (i > 0) {
      const prev = sorted[i - 1];
      if (block.previousHash !== prev.currentHash) {
        mismatches.push({
          blockIndex: block.blockIndex,
          txId: block.txId,
          loanId: block.loanId,
          eventType: block.eventType,
          issue: 'PREVIOUS_HASH_BROKEN',
          storedHash: block.currentHash,
          recalculatedHash: recalculated,
          expectedPreviousHash: prev.currentHash,
          actualPreviousHash: block.previousHash,
        });
      }
    }
  }

  const headHash = sorted.length > 0 ? sorted[sorted.length - 1].currentHash : '0x0';

  return {
    valid: mismatches.length === 0,
    checkedBlocks: sorted.length,
    verifiedAt: new Date().toISOString(),
    headHash,
    mismatches,
  };
}
