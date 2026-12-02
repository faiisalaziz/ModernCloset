import { describe, expect, it } from 'vitest';
import { isCommonPassword } from '../../src/server/auth/passwords';

describe('isCommonPassword', () => {
  it.each(['password', 'password123', 'PassWord123', 'Qwerty@2024', '!!iloveyou', 'dragon2020', 'aaaaaaaa', 'ModernCloset1', 'my-modern-closet'])(
    'rejects %j',
    (pw) => expect(isCommonPassword(pw)).toBe(true),
  );

  it.each(['Indigo-Quilted-Parka-42', 'rust bomber on a rainy tuesday', 'Tz8#qLm2!vRw'])('accepts %j', (pw) => expect(isCommonPassword(pw)).toBe(false));
});
