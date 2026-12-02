'use server';

import { guardAction, isDenied } from '@/server/admin/guard';
import * as colors from '@/server/catalog/colors';

const str = (v: unknown) => (typeof v === 'string' ? v : '');

export async function createColorAction(name: string, hex: string) {
  const user = await guardAction('categories.manage');
  if (isDenied(user)) return user;
  return colors.createColor({ name: str(name), hex: str(hex) }, user);
}

export async function updateColorAction(id: string, name: string, hex: string) {
  const user = await guardAction('categories.manage');
  if (isDenied(user)) return user;
  return colors.updateColor(str(id), { name: str(name), hex: str(hex) }, user);
}

export async function deleteColorAction(id: string) {
  const user = await guardAction('categories.manage');
  if (isDenied(user)) return user;
  return colors.deleteColor(str(id), user);
}
