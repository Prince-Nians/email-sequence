import { Prisma, type PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { DEMO_EMAIL_SUFFIX, DEMO_SOURCE, type DemoDataset } from './demo-fixture';

type Db = PrismaClient;

export interface SeedCounts { leads: number; skippedLeads: number; customFields: number; tags: number; lists: number; segments: number; templates: number; notes: number }
export interface RemoveCounts { leads: number; lists: number; tags: number; segments: number; customFields: number; templates: number }

const lower = (s: string) => s.toLowerCase();
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as object).sort(([a], [b]) => a.localeCompare(b))) : x));

// ---- choosing where to write ----

export interface Target { userId: string; userEmail: string; workspaceId: string; workspaceName: string; workspaceSlug: string; role: string }

/**
 * The account and workspace to seed. It never creates anything: the account must already exist (sign up in the app
 * first) and be an owner or admin of the workspace, which is who may add data there anyway.
 */
export async function resolveTarget(db: Db, o: { email: string; workspace?: string }): Promise<Target> {
  const user = await db.user.findUnique({ where: { email: lower(o.email.trim()) } });
  if (!user) throw new Error(`No account with the email ${o.email}. Sign up in the app first, then run this again.`);
  const memberships = await db.workspaceMember.findMany({ where: { userId: user.id, role: { in: ['owner', 'admin'] } }, include: { workspace: true } });
  const pick = o.workspace ? memberships.filter((m) => m.workspaceId === o.workspace || m.workspace.slug === o.workspace) : memberships;
  if (pick.length === 0) {
    throw new Error(o.workspace
      ? `That account is not an owner or admin of a workspace matching "${o.workspace}".`
      : 'That account does not own or administer any workspace yet. Finish onboarding in the app first.');
  }
  if (pick.length > 1) {
    throw new Error(`That account is in several workspaces. Pick one with --workspace: ${pick.map((m) => `${m.workspace.slug} ("${m.workspace.name}")`).join(', ')}`);
  }
  const m = pick[0]!;
  return { userId: user.id, userEmail: user.email, workspaceId: m.workspaceId, workspaceName: m.workspace.name, workspaceSlug: m.workspace.slug, role: m.role };
}

// ---- seeding ----

async function existingEmails(db: Db, workspaceId: string, ds: DemoDataset): Promise<Set<string>> {
  // Includes soft-deleted leads: the (workspace, email) unique key still covers them.
  const rows = await db.lead.findMany({ where: { workspaceId, email: { in: ds.leads.map((l) => l.email) } }, select: { email: true } });
  return new Set(rows.map((r) => r.email));
}

/** What a seed would do, without writing anything. */
export async function planDemoSeed(db: Db, workspaceId: string, ds: DemoDataset): Promise<SeedCounts> {
  const [have, fields, tags, lists, segments, templates] = await Promise.all([
    existingEmails(db, workspaceId, ds),
    db.customFieldDef.findMany({ where: { workspaceId } }),
    db.tag.findMany({ where: { workspaceId } }),
    db.list.findMany({ where: { workspaceId } }),
    db.segment.findMany({ where: { workspaceId } }),
    db.emailTemplate.findMany({ where: { workspaceId, deletedAt: null }, select: { name: true } }),
  ]);
  for (const f of ds.customFields) {
    const clash = fields.find((x) => x.key === f.key && x.type !== f.type);
    if (clash) throw new Error(`The custom field "${f.key}" already exists as ${clash.type}, but the demo data needs it to be ${f.type}. Rename or delete that field first.`);
  }
  const fresh = ds.leads.filter((l) => !have.has(l.email));
  return {
    leads: fresh.length, skippedLeads: ds.leads.length - fresh.length,
    customFields: ds.customFields.filter((f) => !fields.some((x) => x.key === f.key)).length,
    tags: ds.tags.filter((n) => !tags.some((x) => lower(x.name) === lower(n))).length,
    lists: ds.lists.filter((n) => !lists.some((x) => lower(x.name) === lower(n))).length,
    segments: ds.segments.filter((s) => !segments.some((x) => lower(x.name) === lower(s.name))).length,
    templates: ds.templates.filter((s) => !templates.some((x) => lower(x.name) === lower(s.name))).length,
    notes: fresh.filter((l) => l.note).length,
  };
}

/** Writes the demo data into one workspace, in one transaction. Safe to run twice: existing leads are never touched. */
export async function applyDemoSeed(db: Db, t: Pick<Target, 'workspaceId' | 'userId'>, ds: DemoDataset): Promise<SeedCounts> {
  const counts = await planDemoSeed(db, t.workspaceId, ds); // also rejects a custom-field type clash before anything is written
  const { workspaceId, userId } = t;

  await db.$transaction(async (tx) => {
    // Few, large statements: the database may be far away, and each round trip costs tens of milliseconds.
    const haveFields = new Set((await tx.customFieldDef.findMany({ where: { workspaceId }, select: { key: true } })).map((f) => f.key));
    await tx.customFieldDef.createMany({ data: ds.customFields.filter((f) => !haveFields.has(f.key)).map((f) => ({ workspaceId, ...f })) });

    const tagRows = await tx.tag.findMany({ where: { workspaceId } });
    await tx.tag.createMany({ data: ds.tags.filter((n) => !tagRows.some((x) => lower(x.name) === lower(n))).map((name) => ({ workspaceId, name })) });
    const tagId = new Map((await tx.tag.findMany({ where: { workspaceId } })).map((x) => [lower(x.name), x.id]));

    const listRows = await tx.list.findMany({ where: { workspaceId } });
    await tx.list.createMany({ data: ds.lists.filter((n) => !listRows.some((x) => lower(x.name) === lower(n))).map((name) => ({ workspaceId, name, createdBy: userId })) });
    const listId = new Map((await tx.list.findMany({ where: { workspaceId } })).map((x) => [lower(x.name), x.id]));

    const segRows = await tx.segment.findMany({ where: { workspaceId } });
    await tx.segment.createMany({ data: ds.segments.filter((s) => !segRows.some((x) => lower(x.name) === lower(s.name))).map((s) => ({ workspaceId, name: s.name, filter: s.filter as Prisma.InputJsonValue, createdBy: userId })) });

    const tplRows = await tx.emailTemplate.findMany({ where: { workspaceId, deletedAt: null }, select: { name: true } });
    await tx.emailTemplate.createMany({
      data: ds.templates.filter((t) => !tplRows.some((x) => lower(x.name) === lower(t.name))).map((t) => ({ workspaceId, createdBy: userId, name: t.name, category: t.category, subject: t.subject, body: t.body })),
    });

    const have = new Set((await tx.lead.findMany({ where: { workspaceId, email: { in: ds.leads.map((l) => l.email) } }, select: { email: true } })).map((r) => r.email));
    const fresh = ds.leads.filter((l) => !have.has(l.email)).map((l) => ({ ...l, id: randomUUID() }));
    if (fresh.length === 0) return;

    await tx.lead.createMany({
      data: fresh.map((l) => ({
        id: l.id, workspaceId, email: l.email, firstName: l.firstName, lastName: l.lastName, company: l.company, jobTitle: l.jobTitle, phone: l.phone,
        website: l.website, country: l.country, location: l.location, industry: l.industry, companySize: l.companySize, status: l.status, source: DEMO_SOURCE,
        ownerId: l.ownedByUser ? userId : null, customFields: l.custom as Prisma.InputJsonValue, createdAt: l.createdAt, lastActivityAt: l.lastActivityAt,
      })),
    });
    await tx.leadTag.createMany({ data: fresh.flatMap((l) => l.tags.map((n) => ({ leadId: l.id, tagId: tagId.get(lower(n))! }))) });
    await tx.listLead.createMany({ data: fresh.flatMap((l) => l.lists.map((n) => ({ leadId: l.id, listId: listId.get(lower(n))!, addedAt: new Date(l.createdAt.getTime() + 3_600_000) }))) });
    await tx.leadNote.createMany({ data: fresh.filter((l) => l.note).map((l) => ({ workspaceId, leadId: l.id, authorId: userId, body: l.note!, createdAt: l.lastActivityAt ?? l.createdAt })) });
    await tx.leadActivity.createMany({
      data: fresh.flatMap((l) => [
        { workspaceId, leadId: l.id, type: 'created', data: Prisma.JsonNull, actorId: userId, createdAt: l.createdAt },
        ...(l.status === 'new' ? [] : [{ workspaceId, leadId: l.id, type: 'status_changed', data: { from: 'new', to: l.status } as Prisma.InputJsonValue, actorId: userId, createdAt: l.lastActivityAt ?? l.createdAt }]),
        ...(l.note ? [{ workspaceId, leadId: l.id, type: 'note_added', data: Prisma.JsonNull, actorId: userId, createdAt: l.lastActivityAt ?? l.createdAt }] : []),
      ]),
    });
  }, { timeout: 120_000, maxWait: 30_000 });

  return counts;
}

// ---- removing ----

/**
 * Removes only what the seed made: leads whose source is "demo" AND whose address ends in .example. Then it tidies the
 * lists, tags, segments and custom fields the seed created, but only those that nothing else uses (a list that now has
 * someone else's leads, a segment you edited, a field with real values all stay).
 */
export async function removeDemoData(db: Db, workspaceId: string, ds: DemoDataset, o: { apply: boolean }): Promise<RemoveCounts> {
  const demoLeads = await db.lead.findMany({ where: { workspaceId, source: DEMO_SOURCE, email: { endsWith: DEMO_EMAIL_SUFFIX } }, select: { id: true } });
  const demoIds = demoLeads.map((l) => l.id);
  const notDemo = { notIn: demoIds };

  const lists = (await db.list.findMany({ where: { workspaceId } })).filter((l) => ds.lists.some((n) => lower(n) === lower(l.name)));
  const emptyLists: string[] = [];
  for (const l of lists) if ((await db.listLead.count({ where: { listId: l.id, leadId: notDemo } })) === 0) emptyLists.push(l.id);

  const tags = (await db.tag.findMany({ where: { workspaceId } })).filter((t) => ds.tags.some((n) => lower(n) === lower(t.name)));
  const unusedTags: string[] = [];
  for (const t of tags) if ((await db.leadTag.count({ where: { tagId: t.id, leadId: notDemo } })) === 0) unusedTags.push(t.id);

  const segments = (await db.segment.findMany({ where: { workspaceId } })).filter((s) => ds.segments.some((d) => lower(d.name) === lower(s.name) && stable(d.filter) === stable(s.filter)));

  const fields = (await db.customFieldDef.findMany({ where: { workspaceId } })).filter((f) => ds.customFields.some((d) => d.key === f.key && d.type === f.type));
  const unusedFields: string[] = [];
  for (const f of fields) {
    const used = await db.$queryRaw<{ n: number }[]>(Prisma.sql`SELECT count(*)::int AS n FROM leads WHERE workspace_id = ${workspaceId}::uuid AND jsonb_exists(custom_fields, ${f.key}) AND NOT (id = ANY(${demoIds}::uuid[]))`);
    if ((used[0]?.n ?? 0) === 0) unusedFields.push(f.id);
  }

  // A template is the seed's own only while it still has exactly the words the seed gave it; one a person edited is theirs.
  const templates = (await db.emailTemplate.findMany({ where: { workspaceId, deletedAt: null } }))
    .filter((t) => ds.templates.some((d) => lower(d.name) === lower(t.name) && d.subject === t.subject && d.body === t.body && d.category === t.category));

  const counts: RemoveCounts = { leads: demoIds.length, lists: emptyLists.length, tags: unusedTags.length, segments: segments.length, customFields: unusedFields.length, templates: templates.length };
  if (!o.apply) return counts;

  await db.$transaction(async (tx) => {
    await tx.lead.deleteMany({ where: { workspaceId, id: { in: demoIds } } }); // notes, activities, tags and list rows go with them
    await tx.list.deleteMany({ where: { workspaceId, id: { in: emptyLists } } });
    await tx.tag.deleteMany({ where: { workspaceId, id: { in: unusedTags } } });
    await tx.segment.deleteMany({ where: { workspaceId, id: { in: segments.map((s) => s.id) } } });
    await tx.customFieldDef.deleteMany({ where: { workspaceId, id: { in: unusedFields } } });
    await tx.emailTemplate.deleteMany({ where: { workspaceId, id: { in: templates.map((t) => t.id) } } });
  }, { timeout: 120_000, maxWait: 30_000 });
  return counts;
}
