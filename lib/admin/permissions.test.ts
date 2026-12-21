// Run with: npm test   (Node's built-in runner, no extra dependency)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  FLAGS,
  SECTIONS,
  SECTION_HREFS,
  can,
  emptyPermissions,
  firstAllowedHref,
  hasFlag,
  normalizePermissions,
  permissionsForStorage,
  presetFor,
  readableSections,
  type StaffAccess,
} from './permissions.ts'

const staff = (role: StaffAccess['role'], raw: unknown): StaffAccess => ({
  role,
  permissions: normalizePermissions(raw),
})

test('normalize: garbage gives no access at all', () => {
  for (const raw of [null, undefined, 42, 'write', [], [{}], { sections: 'write' }, { flags: [true] }]) {
    assert.deepEqual(normalizePermissions(raw), emptyPermissions())
  }
})

test('normalize: drops unknown sections, flags and invalid values', () => {
  const p = normalizePermissions({
    sections: { commandes: 'write', produits: 'admin', inconnu: 'write', devis: 'READ', clients: 'read' },
    flags: { exports: true, hard_delete: 'true', access_links: 1, inconnu: true },
    extra: 'ignored',
  })
  assert.equal(p.sections.commandes, 'write')
  assert.equal(p.sections.clients, 'read')
  assert.equal(p.sections.produits, 'none')
  assert.equal(p.sections.devis, 'none')
  assert.equal(p.flags.exports, true)
  assert.equal(p.flags.hard_delete, false)
  assert.equal(p.flags.access_links, false)
  assert.deepEqual(Object.keys(p.sections).sort(), [...SECTIONS].sort())
  assert.deepEqual(Object.keys(p.flags).sort(), [...FLAGS].sort())
})

test('normalize: inherited / prototype keys never grant anything', () => {
  const sections = Object.create({ commandes: 'write' })
  assert.equal(normalizePermissions({ sections }).sections.commandes, 'none')
  const polluted = JSON.parse('{"__proto__": {"sections": {"commandes": "write"}}}')
  assert.equal(normalizePermissions(polluted).sections.commandes, 'none')
})

test('can: write includes read, read does not include write', () => {
  const s = staff('operator', { sections: { commandes: 'write', produits: 'read' } })
  assert.ok(can(s, 'commandes', 'read'))
  assert.ok(can(s, 'commandes', 'write'))
  assert.ok(can(s, 'produits', 'read'))
  assert.ok(!can(s, 'produits', 'write'))
  assert.ok(!can(s, 'devis', 'read'))
  assert.ok(can(s, 'devis', 'none'))
})

test('can: super admin ignores stored permissions', () => {
  const s = staff('super_admin', {})
  for (const section of SECTIONS) assert.ok(can(s, section, 'write'))
})

test('hasFlag: switch alone grants nothing', () => {
  const onlyFlag = staff('admin', { flags: { hard_delete: true } })
  assert.ok(!hasFlag(onlyFlag, 'hard_delete', 'produits', 'write'))

  const readOnly = staff('admin', { sections: { produits: 'read' }, flags: { hard_delete: true } })
  assert.ok(!hasFlag(readOnly, 'hard_delete', 'produits', 'write'))

  const ok = staff('admin', { sections: { produits: 'write' }, flags: { hard_delete: true } })
  assert.ok(hasFlag(ok, 'hard_delete', 'produits', 'write'))

  const noFlag = staff('admin', { sections: { produits: 'write' } })
  assert.ok(!hasFlag(noFlag, 'hard_delete', 'produits', 'write'))

  assert.ok(hasFlag(staff('super_admin', {}), 'hard_delete', 'produits', 'write'))
})

test('presets: admin writes everywhere without hard delete', () => {
  const p = presetFor('admin')
  for (const section of SECTIONS) assert.equal(p.sections[section], 'write')
  assert.deepEqual(p.flags, { access_links: true, exports: true, hard_delete: false })
})

test('presets: operator writes orders only and has no switches', () => {
  const p = presetFor('operator')
  const writable = SECTIONS.filter((s) => p.sections[s] === 'write')
  assert.deepEqual(writable, ['commandes'])
  assert.ok(FLAGS.every((f) => p.flags[f] === false))
  assert.equal(p.sections.remuneration, 'none')
})

test('presets: each call returns a fresh copy', () => {
  const a = presetFor('operator')
  a.sections.remuneration = 'write'
  assert.equal(presetFor('operator').sections.remuneration, 'none')
})

test('presets survive a storage round trip', () => {
  for (const role of ['admin', 'operator'] as const) {
    const stored = JSON.parse(JSON.stringify(permissionsForStorage(role, presetFor(role))))
    assert.deepEqual(normalizePermissions(stored), presetFor(role))
  }
  assert.deepEqual(permissionsForStorage('super_admin', presetFor('admin')), {})
})

test('firstAllowedHref follows sidebar order, null when nothing', () => {
  assert.equal(firstAllowedHref(staff('operator', {})), null)
  assert.equal(firstAllowedHref(staff('operator', { sections: { remuneration: 'read', devis: 'write' } })), '/admin-r/devis')
  assert.equal(firstAllowedHref(staff('super_admin', {})), SECTION_HREFS[SECTIONS[0]])
  assert.deepEqual(readableSections(staff('operator', { sections: { plan: 'read' } })), ['plan'])
})
