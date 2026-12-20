/**
 * Blind duplicate screening (Milestone 6c): which OTHER account already uses this ID number, bank
 * account, TRC-20 wallet or file. It compares keyed hashes, so no older row is decrypted, and it
 * answers with a record's id and status only, never with anything about its owner.
 *
 * @module lib/reseller/application-duplicates
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import {
  DUPLICATE_FLAG_CODE,
  type DocIntegrityFlag,
  type DuplicateKind,
} from './application-scoring';

export interface DuplicateSubject {
  userId: string;
  idNumberHmac: string | null;
  bankAccountHmac: string | null;
  registeredTronWallet: string;
  fileHashes: string[];
}

export interface DuplicateMatch {
  kind: DuplicateKind;
  source: 'APPLICATION' | 'RESELLER_PROFILE';
  id: string;
  status: string;
}

export async function findDuplicates(
  subject: DuplicateSubject
): Promise<DuplicateMatch[]> {
  const { idNumberHmac, bankAccountHmac, registeredTronWallet, fileHashes } =
    subject;
  const applications = await prisma.resellerApplication.findMany({
    where: {
      userId: { not: subject.userId },
      OR: [
        ...(idNumberHmac ? [{ idNumberHmac }] : []),
        ...(bankAccountHmac ? [{ bankAccountHmac }] : []),
        { registeredTronWallet },
        ...(fileHashes.length > 0
          ? [
              { idDocSha256: { in: fileHashes } },
              { bankBookSha256: { in: fileHashes } },
              { proofOfAddressSha256: { in: fileHashes } },
            ]
          : []),
      ],
    },
    select: {
      id: true,
      status: true,
      idNumberHmac: true,
      bankAccountHmac: true,
      registeredTronWallet: true,
      idDocSha256: true,
      bankBookSha256: true,
      proofOfAddressSha256: true,
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  const matches: DuplicateMatch[] = [];
  for (const row of applications) {
    const add = (kind: DuplicateKind, hit: boolean): void => {
      if (hit) {
        matches.push({
          kind,
          source: 'APPLICATION',
          id: row.id,
          status: row.status,
        });
      }
    };
    add('ID_HMAC', Boolean(idNumberHmac) && row.idNumberHmac === idNumberHmac);
    add(
      'BANK_HMAC',
      Boolean(bankAccountHmac) && row.bankAccountHmac === bankAccountHmac
    );
    add('WALLET', row.registeredTronWallet === registeredTronWallet);
    add(
      'FILE_HASH',
      [row.idDocSha256, row.bankBookSha256, row.proofOfAddressSha256].some(
        (hash) => hash !== null && fileHashes.includes(hash)
      )
    );
  }

  const profiles = await prisma.resellerProfile.findMany({
    where: {
      userId: { not: subject.userId },
      OR: [
        { registeredTronWallet },
        { payoutWalletTrc20: registeredTronWallet },
      ],
    },
    select: { id: true, status: true },
    take: 10,
  });
  for (const profile of profiles) {
    matches.push({
      kind: 'WALLET',
      source: 'RESELLER_PROFILE',
      id: profile.id,
      status: profile.status,
    });
  }
  return matches;
}

/** One soft flag per kind of match. */
export function duplicateFlags(matches: DuplicateMatch[]): DocIntegrityFlag[] {
  return [...new Set(matches.map((m) => DUPLICATE_FLAG_CODE[m.kind]))].map(
    (code) => ({ code })
  );
}
