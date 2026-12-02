import type { Metadata } from 'next';
import { db } from '@/lib/db';
import { INDIAN_STATES } from '@/lib/india';
import { requirePermission } from '@/server/auth/session';
import { getSettings } from '@/server/settings';
import { settingsToForm } from '@/server/settings-form';
import { PageHeader } from '../PageHeader';
import { SettingsForm } from './SettingsForm';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage() {
  await requirePermission('settings.manage', { redirect: true });
  const [settings, last] = await Promise.all([
    getSettings(),
    db.auditLog.findFirst({ where: { entity: 'Setting' }, orderBy: { createdAt: 'desc' }, select: { updatedAt: true } }),
  ]);
  const values = settingsToForm(settings);

  return (
    <>
      <PageHeader title="Settings" description="How the store charges tax and shipping, and what appears on invoices. Every change is recorded in the audit log." />
      <SettingsForm key={last?.updatedAt.toISOString() ?? 'initial'} initial={values} states={INDIAN_STATES.map((s) => s.name)} />
    </>
  );
}
