import argon2 from "argon2";
import { SqliteError } from "better-sqlite3";
import type { Database } from "better-sqlite3";

// "display" is the wall screen: it reads the queue and nothing else. See ADR 0033.
export const ROLES = ["front_desk", "distribution", "admin", "display"] as const;
export type Role = (typeof ROLES)[number];
// The roles that work a shift at a station. The display only reads.
export type WorkingRole = Exclude<Role, "display">;
export const WORKING_ROLES: readonly WorkingRole[] = ROLES.filter(
  (role): role is WorkingRole => role !== "display",
);

export interface Account {
  id: number;
  username: string;
  role: Role;
}

export class AccountExistsError extends Error {
  constructor(username: string) {
    super(`Account already exists: ${username}`);
  }
}

const MIN_PASSWORD_LENGTH = 10;

// Verified against when the username is unknown, so that a login attempt takes
// about the same time whether or not the account exists.
const decoyHash = argon2.hash("decoy-password-never-matches");

export async function createAccount(
  db: Database,
  input: { username: string; password: string; role: Role },
): Promise<void> {
  if (!ROLES.includes(input.role)) {
    throw new Error(`Unknown role: ${input.role}`);
  }
  if (input.password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }

  const passwordHash = await argon2.hash(input.password);
  try {
    db.prepare("INSERT INTO account (username, password_hash, role) VALUES (?, ?, ?)").run(
      input.username,
      passwordHash,
      input.role,
    );
  } catch (error) {
    if (error instanceof SqliteError && error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      throw new AccountExistsError(input.username);
    }
    throw error;
  }
}

export function findAccountByUsername(db: Database, username: string): Account | null {
  const row = db.prepare("SELECT id, username, role FROM account WHERE username = ?").get(username);
  return (row as Account | undefined) ?? null;
}

export async function changePassword(db: Database, id: number, password: string): Promise<void> {
  const passwordHash = await argon2.hash(password);
  db.prepare("UPDATE account SET password_hash = ? WHERE id = ?").run(passwordHash, id);
}

export function deleteAccount(db: Database, id: number): void {
  db.prepare("DELETE FROM account WHERE id = ?").run(id);
}

export function setAccountDisabled(db: Database, id: number, disabled: boolean): void {
  db.prepare("UPDATE account SET disabled = ? WHERE id = ?").run(disabled ? 1 : 0, id);
}

// The password was right. `disabled` says an admin has turned the account off.
export type VerifiedAccount = Account & { disabled: boolean };

export async function verifyPassword(
  db: Database,
  username: string,
  password: string,
): Promise<VerifiedAccount | null> {
  const row = db
    .prepare("SELECT id, username, role, password_hash FROM account WHERE username = ?")
    .get(username) as (Account & { password_hash: string }) | undefined;

  if (!row) {
    await argon2.verify(await decoyHash, password);
    return null;
  }
  if (!(await argon2.verify(row.password_hash, password))) {
    return null;
  }

  // The check ran in the background, so the password may have been changed, or the account
  // deleted, since the row was read. A change ends every session (ADR 0007), so one that
  // finished during the change must not start a new session. Nothing awaits between this
  // check and the caller creating its session.
  const current = db
    .prepare("SELECT password_hash, disabled FROM account WHERE id = ?")
    .get(row.id) as { password_hash: string; disabled: number } | undefined;
  if (current?.password_hash !== row.password_hash) {
    return null;
  }
  return { id: row.id, username: row.username, role: row.role, disabled: current.disabled === 1 };
}

export interface AccountListing {
  username: string;
  role: Role;
  disabled: boolean;
  // Whether the activity log names it. An account that never acted can be removed outright.
  used: boolean;
}

// Accounts that are turned off come last.
export function listAccounts(db: Database): AccountListing[] {
  const rows = db
    .prepare(
      `SELECT username, role, disabled,
         EXISTS (SELECT 1 FROM audit_log WHERE audit_log.actor = account.username COLLATE NOCASE) AS used
       FROM account ORDER BY disabled, username`,
    )
    .all() as (Pick<Account, "username" | "role"> & { disabled: number; used: number })[];
  return rows.map((row) => ({ ...row, disabled: row.disabled === 1, used: row.used === 1 }));
}

// One open live connection: whose it is, and the sign-in it uses.
export interface Connection {
  username: string;
  token: string;
}

// An account with how many devices are connected to it now.
export type AdminAccountListing = AccountListing & { connected: number };

// Tabs in one browser share a sign-in, so they count as one device.
export function withDevices(
  accounts: AccountListing[],
  connections: Connection[],
): AdminAccountListing[] {
  return accounts.map((account) => {
    const own = connections.filter(({ username }) => username === account.username);
    return { ...account, connected: new Set(own.map(({ token }) => token)).size };
  });
}
