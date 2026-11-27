export const ROLES = ['owner', 'admin', 'member', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'workspace:manage',
  'workspace:delete',
  'members:manage',
  'billing:manage',
  'integrations:manage',
  'mailbox:manage',
  'campaign:read',
  'campaign:write',
  'campaign:launch',
  'lead:read',
  'lead:write',
  'lead:export',
  'inbox:reply',
  'analytics:read',
  'audit:read',
  'apikeys:manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const READ: Permission[] = ['campaign:read', 'lead:read', 'analytics:read'];
const MEMBER: Permission[] = [
  ...READ,
  'campaign:write',
  'campaign:launch',
  'lead:write',
  'inbox:reply',
  'mailbox:manage',
];
const ADMIN: Permission[] = [
  ...MEMBER,
  'lead:export',
  'members:manage',
  'integrations:manage',
  'apikeys:manage',
  'audit:read',
  'workspace:manage',
];

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  viewer: new Set(READ),
  member: new Set(MEMBER),
  admin: new Set(ADMIN),
  owner: new Set<Permission>([...ADMIN, 'billing:manage', 'workspace:delete']),
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}
