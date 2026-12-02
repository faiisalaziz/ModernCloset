import type { Metadata } from 'next';
import styles from '@/components/account/account.module.css';
import { DeleteAccount, PasswordForm, ProfileForm } from '@/components/account/ProfileForms';
import { requireUser } from '@/server/auth/session';
import { hasPassword } from '@/server/account/profile';

export const metadata: Metadata = { title: 'Your profile', robots: { index: false, follow: false } };

export default async function ProfilePage() {
  const user = await requireUser({ redirect: true });
  const withPassword = await hasPassword(user.id);
  return (
    <>
      <h1 className={styles.title}>
        Your <em>profile</em>
      </h1>
      <p className={styles.lede}>Your details, password and account.</p>
      <ProfileForm name={user.name ?? ''} phone={user.phone ?? ''} email={user.email} />
      <PasswordForm hasPassword={withPassword} />
      <DeleteAccount hasPassword={withPassword} />
    </>
  );
}
