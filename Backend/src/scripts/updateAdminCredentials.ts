import 'dotenv/config';
import path from 'node:path';
import readline from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { User, IUser } from '../models/User.js';
import { AdminAuditLog } from '../models/AdminAuditLog.js';

export const ADMIN_STAFF_ROLES = [
  'superadmin',
  'admin',
  'moderator',
  'support',
  'content_manager',
] as const;

export type AdminStaffRole = (typeof ADMIN_STAFF_ROLES)[number];

export interface UpdateAdminCredentialsInput {
  currentEmail?: string;
  email?: string;
  password?: string;
  name?: string;
  role?: AdminStaffRole;
  mongoUri?: string;
}

export interface UpdateAdminCredentialsResult {
  created: boolean;
  id: string;
  previousEmail: string;
  email: string;
  name: string;
  role: string;
  passwordUpdated: boolean;
  tokenVersion: number;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseAdminCredentialArgs(
  argv: string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env
): UpdateAdminCredentialsInput & { help: boolean } {
  const flags: Record<string, string> = {};
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      help = true;
      continue;
    }
    if (!token.startsWith('--')) continue;

    const eqIdx = token.indexOf('=');
    if (eqIdx !== -1) {
      const key = token.slice(2, eqIdx).trim().toLowerCase();
      const value = token.slice(eqIdx + 1);
      flags[key] = value;
    } else {
      const key = token.slice(2).trim().toLowerCase();
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i += 1;
      }
    }
  }

  const rawRole = (flags['role'] || env.ADMIN_ROLE || '').trim().toLowerCase();
  const role = (ADMIN_STAFF_ROLES as readonly string[]).includes(rawRole)
    ? (rawRole as AdminStaffRole)
    : undefined;

  return {
    help,
    currentEmail: flags['current-email'] || flags['old-email'] || env.ADMIN_CURRENT_EMAIL,
    email: flags['new-email'] || flags['email'] || env.ADMIN_NEW_EMAIL || env.ADMIN_EMAIL,
    password:
      flags['new-password'] || flags['password'] || env.ADMIN_NEW_PASSWORD || env.ADMIN_PASSWORD,
    name: flags['name'] || env.ADMIN_NAME,
    role,
    mongoUri: flags['mongo-uri'] || flags['mongodb-uri'] || env.MONGODB_URI,
  };
}

function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

function printUsage(): void {
  console.log(`
TripzoBox Admin Credential Manager
==================================
Updates an existing Admin Portal login email and/or password cleanly and revokes prior admin sessions.

CLI Usage (from repo root):
  npm run admin:credentials -- --email="newadmin@tripzobox.com" --password="YourNewStrongPassword!"
  npm run admin:credentials -- --current-email="old@tripzobox.com" --email="new@tripzobox.com" --password="YourNewStrongPassword!"
  npm run admin:credentials -- --password="YourNewStrongPassword!"

Direct Backend / Production (Render Shell):
  npm --prefix Backend run admin:credentials -- --email="newadmin@tripzobox.com" --password="YourNewStrongPassword!"
  node dist/scripts/updateAdminCredentials.js --email="newadmin@tripzobox.com" --password="YourNewStrongPassword!"

Target MongoDB Atlas from Local Machine:
  npm run admin:credentials -- --mongo-uri="mongodb+srv://<user>:<password>@<cluster>/tripzobox" --email="admin@tripzobox.com" --password="YourNewStrongPassword!"

Flags:
  --current-email <email>   Target a specific admin email (optional when one superadmin exists)
  --email <email>           New admin login email (or target admin email when keeping email)
  --password <password>     New admin login password (minimum 8 characters)
  --name <name>             Optional admin display name
  --role <role>             Optional role (${ADMIN_STAFF_ROLES.join(' | ')})
  --mongo-uri <uri>         Override MONGODB_URI (useful for MongoDB Atlas from local shell)
  --help, -h                Show this help text
`);
}

export async function updateAdminCredentials(
  input: UpdateAdminCredentialsInput
): Promise<UpdateAdminCredentialsResult> {
  const cleanCurrent = input.currentEmail ? normalizeEmail(input.currentEmail) : undefined;
  const cleanEmail = input.email ? normalizeEmail(input.email) : undefined;
  const cleanPassword = input.password !== undefined ? String(input.password) : undefined;
  const cleanName = input.name !== undefined ? input.name.trim() : undefined;

  if (cleanCurrent && !EMAIL_RE.test(cleanCurrent)) {
    throw new Error(`Invalid --current-email address: "${input.currentEmail}"`);
  }
  if (cleanEmail && !EMAIL_RE.test(cleanEmail)) {
    throw new Error(`Invalid --email address: "${input.email}"`);
  }
  if (cleanPassword !== undefined && cleanPassword.length < 8) {
    throw new Error('New admin password must be at least 8 characters long.');
  }
  if (!cleanEmail && cleanPassword === undefined && !cleanName && !input.role) {
    throw new Error('Provide at least --email and/or --password to update admin credentials.');
  }

  let openedConnection = false;
  if (mongoose.connection.readyState !== 1) {
    const targetUri =
      (input.mongoUri || process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/tripzobox').trim();
    try {
      const conn = await mongoose.connect(targetUri, {
        autoIndex: true,
        serverSelectionTimeoutMS: 10000,
        connectTimeoutMS: 10000,
      });
      openedConnection = true;
      console.log(`[MongoDB] Connected to database: ${conn.connection.name} at ${conn.connection.host}`);
    } catch (connErr: any) {
      const msg = connErr?.message || String(connErr);
      if (msg.includes('ECONNREFUSED') && targetUri.includes('127.0.0.1:27017')) {
        throw new Error(
          `Could not connect to local MongoDB at 127.0.0.1:27017 (Backend/.env uses local URI and no local mongod is running).\n` +
            `  • To update Production (MongoDB Atlas), pass --mongo-uri="mongodb+srv://..." or run inside Render Shell where MONGODB_URI is already set.\n` +
            `  • To update Local DB, start mongod on port 27017 first.`
        );
      }
      throw new Error(`Unable to connect to MongoDB: ${msg}`);
    }
  }

  try {
    let targetAdmin: IUser | null = null;

    if (cleanCurrent) {
      targetAdmin = await User.findOne({
        email: cleanCurrent,
        isDeleted: { $ne: true },
      }).select('+password');
      if (!targetAdmin) {
        throw new Error(`No administrator account found with email "${cleanCurrent}".`);
      }
      if (!(ADMIN_STAFF_ROLES as readonly string[]).includes(targetAdmin.role)) {
        throw new Error(
          `Account "${cleanCurrent}" has role "${targetAdmin.role}", not an administrator role.`
        );
      }
    } else if (cleanEmail) {
      const exactMatch = await User.findOne({
        email: cleanEmail,
        role: { $in: ADMIN_STAFF_ROLES },
        isDeleted: { $ne: true },
      }).select('+password');
      if (exactMatch) {
        targetAdmin = exactMatch;
      }
    }

    if (!targetAdmin && !cleanCurrent) {
      const superadmins = await User.find({
        role: 'superadmin',
        isDeleted: { $ne: true },
      })
        .select('+password')
        .sort({ createdAt: 1 });

      if (superadmins.length === 1) {
        targetAdmin = superadmins[0];
      } else if (superadmins.length > 1) {
        const emailList = superadmins.map((u) => u.email).filter(Boolean).join(', ');
        throw new Error(
          `Multiple superadmin accounts exist (${emailList}). Pass --current-email="<email>" to specify which account to update.`
        );
      } else {
        const staffAdmins = await User.find({
          role: { $in: ADMIN_STAFF_ROLES },
          isDeleted: { $ne: true },
        })
          .select('+password')
          .sort({ createdAt: 1 });

        if (staffAdmins.length === 1) {
          targetAdmin = staffAdmins[0];
        } else if (staffAdmins.length > 1) {
          const emailList = staffAdmins.map((u) => u.email).filter(Boolean).join(', ');
          throw new Error(
            `Multiple administrator accounts exist (${emailList}). Pass --current-email="<email>" to specify which account to update.`
          );
        }
      }
    }

    if (!targetAdmin) {
      if (!cleanEmail || cleanPassword === undefined) {
        throw new Error(
          'No existing administrator account found in the database. Provide both --email and --password to create the initial superadmin.'
        );
      }

      const duplicate = await User.findOne({ email: cleanEmail });
      if (duplicate) {
        throw new Error(`An account with email "${cleanEmail}" already exists.`);
      }

      const usernameBase = cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '_') || 'admin';
      const createdAdmin = new User({
        id: `admin_${Date.now()}`,
        name: cleanName || 'TripzoBox Super Administrator',
        username: `${usernameBase}_${Math.random().toString(36).slice(2, 6)}`,
        email: cleanEmail,
        password: cleanPassword,
        role: input.role || 'superadmin',
        emailVerified: true,
        phoneVerified: false,
        stats: { trips: 0, stories: 0, followers: 0, following: 0 },
        isSuspended: false,
        mustResetPassword: false,
        tokenVersion: 0,
      });
      await createdAdmin.save();

      await AdminAuditLog.create({
        adminId: createdAdmin.id,
        adminEmail: createdAdmin.email || cleanEmail,
        adminName: createdAdmin.name,
        action: 'ADMIN_CREDENTIALS_CREATED',
        targetType: 'auth',
        targetId: createdAdmin.id,
        targetName: createdAdmin.name,
        details: 'Initial superadmin credentials provisioned via CLI command',
      }).catch(() => {});

      return {
        created: true,
        id: createdAdmin.id,
        previousEmail: '',
        email: createdAdmin.email || cleanEmail,
        name: createdAdmin.name,
        role: createdAdmin.role,
        passwordUpdated: true,
        tokenVersion: createdAdmin.tokenVersion ?? 0,
      };
    }

    const previousEmail = targetAdmin.email || '';

    if (cleanEmail && cleanEmail !== previousEmail) {
      const collision = await User.findOne({
        email: cleanEmail,
        _id: { $ne: targetAdmin._id },
      });
      if (collision) {
        throw new Error(
          `Cannot change admin email to "${cleanEmail}": another account (${collision.id}) already uses it.`
        );
      }
      targetAdmin.email = cleanEmail;
    }

    if (cleanPassword !== undefined) {
      targetAdmin.password = cleanPassword;
      targetAdmin.hasPassword = true;
    }

    if (cleanName) {
      targetAdmin.name = cleanName;
    }

    if (input.role) {
      targetAdmin.role = input.role;
    }

    targetAdmin.emailVerified = true;
    targetAdmin.isSuspended = false;
    targetAdmin.mustResetPassword = false;
    targetAdmin.tokenVersion = (targetAdmin.tokenVersion ?? 0) + 1;

    await targetAdmin.save();

    await AdminAuditLog.create({
      adminId: targetAdmin.id,
      adminEmail: targetAdmin.email || previousEmail,
      adminName: targetAdmin.name,
      action: 'ADMIN_CREDENTIALS_UPDATED',
      targetType: 'auth',
      targetId: targetAdmin.id,
      targetName: targetAdmin.name,
      details: `Admin credentials updated via CLI (${previousEmail} -> ${targetAdmin.email}; password=${cleanPassword !== undefined ? 'changed' : 'unchanged'})`,
    }).catch(() => {});

    return {
      created: false,
      id: targetAdmin.id,
      previousEmail,
      email: targetAdmin.email || cleanEmail || previousEmail,
      name: targetAdmin.name,
      role: targetAdmin.role,
      passwordUpdated: cleanPassword !== undefined,
      tokenVersion: targetAdmin.tokenVersion ?? 0,
    };
  } finally {
    if (openedConnection) {
      await mongoose.disconnect().catch(() => {});
    }
  }
}

async function runCli(): Promise<void> {
  const parsed = parseAdminCredentialArgs();

  if (parsed.help) {
    printUsage();
    process.exit(0);
  }

  let { currentEmail, email, password, name, role, mongoUri } = parsed;

  if (!email && password === undefined && !name && !role) {
    if (!process.stdin.isTTY) {
      printUsage();
      process.exit(1);
    }

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      const curAnswer = (
        await rl.question('Current admin email (leave blank to auto-select superadmin): ')
      ).trim();
      const emailAnswer = (
        await rl.question('New admin login email (leave blank to keep current): ')
      ).trim();
      const passAnswer = await rl.question('New admin password (min 8 chars, leave blank to keep current): ');
      if (curAnswer) currentEmail = curAnswer;
      if (emailAnswer) email = emailAnswer;
      if (passAnswer) password = passAnswer;
    } finally {
      rl.close();
    }
  }

  const result = await updateAdminCredentials({
    currentEmail,
    email,
    password,
    name,
    role,
    mongoUri,
  });

  if (result.created) {
    console.log(`Admin account created cleanly:`);
  } else {
    console.log(`Admin login credentials updated cleanly:`);
    if (result.previousEmail && result.previousEmail !== result.email) {
      console.log(`  Previous Email : ${result.previousEmail}`);
    }
  }
  console.log(`  Login Email    : ${result.email}`);
  console.log(`  Role           : ${result.role}`);
  console.log(`  Password       : ${result.passwordUpdated ? 'Updated (all prior admin sessions invalidated)' : 'Unchanged'}`);
  process.exit(0);
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  runCli().catch((err: any) => {
    console.error(`Error updating admin credentials: ${err?.message || err}`);
    process.exit(1);
  });
}
