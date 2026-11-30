/**
 * Adds (or removes) demo leads, lists, segments, tags and custom fields in ONE existing workspace.
 *
 *   DATABASE_URL=... pnpm --filter @niansmail/api seed:demo -- --email you@example.com            (preview, writes nothing)
 *   DATABASE_URL=... pnpm --filter @niansmail/api seed:demo -- --email you@example.com --apply    (write it)
 *   DATABASE_URL=... pnpm --filter @niansmail/api seed:demo -- --email you@example.com --remove --apply
 *
 * It does not read the repo's .env on purpose: the target database must be named explicitly each time.
 * It never creates accounts, never touches other workspaces, and every lead it adds ends in ".example".
 */
import { PrismaClient } from '@prisma/client';
import { buildDemoDataset } from './demo-fixture';
import { applyDemoSeed, planDemoSeed, removeDemoData, resolveTarget } from './demo-seed';

interface Args { email?: string; workspace?: string; apply: boolean; remove: boolean; help: boolean }

export function parseArgs(argv: string[]): Args {
  const a: Args = { apply: false, remove: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]!;
    if (k === '--apply') a.apply = true;
    else if (k === '--remove') a.remove = true;
    else if (k === '--help' || k === '-h') a.help = true;
    else if (k === '--email' || k === '--workspace') {
      const v = argv[++i];
      if (!v || v.startsWith('--')) throw new Error(`${k} needs a value.`);
      if (k === '--email') a.email = v; else a.workspace = v;
    } else if (k !== '--') throw new Error(`Unknown option ${k}. Use --help.`);
  }
  return a;
}

const HELP = `Usage: seed:demo -- --email <account email> [--workspace <slug or id>] [--apply] [--remove]

  --email      The account that owns or administers the workspace (it must already exist: sign up in the app first).
  --workspace  Only needed when that account has several workspaces.
  --apply      Actually write. Without it you only get a preview.
  --remove     Remove the demo leads (source "demo", address ending .example) and the unused lists, tags, segments and fields the demo created.

DATABASE_URL must be set in the environment. Nothing is read from a .env file.`;

/** Host and database name only: never the user name or password. */
export function describeDatabase(url: string): string {
  try { const u = new URL(url); return `${u.hostname}${u.port ? `:${u.port}` : ''} / ${u.pathname.replace(/^\//, '') || '(default)'}`; } catch { return '(could not read DATABASE_URL)'; }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { console.log(HELP); return; }
  if (!args.email) throw new Error('--email is required. Use --help.');
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set. This tool never guesses the database; set it for this one command.');

  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const target = await resolveTarget(db, { email: args.email, workspace: args.workspace });
    console.log(`Database:  ${describeDatabase(url)}`);
    console.log(`Account:   ${target.userEmail} (${target.role})`);
    console.log(`Workspace: "${target.workspaceName}" (${target.workspaceSlug})`);
    console.log(args.apply ? '' : '\nPREVIEW ONLY. Nothing is written. Add --apply to do it.\n');
    const ds = buildDemoDataset();

    if (args.remove) {
      const c = await removeDemoData(db, target.workspaceId, ds, { apply: args.apply });
      console.log(`${args.apply ? 'Removed' : 'Would remove'}: ${c.leads} demo leads, ${c.lists} unused lists, ${c.tags} unused tags, ${c.segments} unchanged segments, ${c.customFields} unused custom fields, ${c.templates} unchanged starter templates.`);
      return;
    }
    const c = args.apply ? await applyDemoSeed(db, target, ds) : await planDemoSeed(db, target.workspaceId, ds);
    console.log(`${args.apply ? 'Created' : 'Would create'}: ${c.leads} leads, ${c.customFields} custom fields, ${c.tags} tags, ${c.lists} lists, ${c.segments} segments, ${c.templates} email templates, ${c.notes} notes.`);
    if (c.skippedLeads) console.log(`Skipped ${c.skippedLeads} leads that already exist in this workspace (they are left exactly as they are).`);
    if (args.apply) console.log('Done. Reload the Leads page in the app.');
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  main().catch((e: unknown) => { console.error(`\nNothing was changed. ${e instanceof Error ? e.message : String(e)}`); process.exit(1); });
}
