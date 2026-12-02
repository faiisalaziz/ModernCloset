// Indian states / union territories with their GST state codes, plus GSTIN and pincode checks.

export const INDIAN_STATES = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
] as const;

type State = (typeof INDIAN_STATES)[number];
const norm = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '');
const byName = new Map<string, State>(INDIAN_STATES.map((s) => [norm(s.name), s]));
const byCode = new Map<string, State>(INDIAN_STATES.map((s) => [s.code, s]));
const ALIASES: Record<string, string> = { orissa: 'Odisha', pondicherry: 'Puducherry', newdelhi: 'Delhi', nctofdelhi: 'Delhi', jandk: 'Jammu and Kashmir', jk: 'Jammu and Kashmir' };

/** "tamil nadu", "33" or an old name like "Orissa" → the official state, or null. */
export function findState(input: string): (typeof INDIAN_STATES)[number] | null {
  const s = input.trim();
  if (/^\d{1,2}$/.test(s)) return byCode.get(s.padStart(2, '0')) ?? null;
  const key = norm(s);
  return byName.get(key) ?? (ALIASES[key] ? (byName.get(norm(ALIASES[key]!)) ?? null) : null);
}

// ───────── GSTIN ─────────
// 15 characters: 2-digit state code, 10-character PAN, entity number, "Z", check character.

const GSTIN_SHAPE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** The check character GST uses for the first 14 characters (mod-36 Luhn variant). */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = CHARS.indexOf(first14[i]!) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36]!;
}

/** Why a GSTIN is invalid, or null when it's fine. Optionally checks it belongs to `stateName`. */
export function gstinProblem(raw: string, stateName?: string): string | null {
  const gstin = raw.trim().toUpperCase();
  if (!GSTIN_SHAPE.test(gstin)) return 'A GSTIN has 15 characters, like 27ABCDE1234F1Z5.';
  if (!byCode.has(gstin.slice(0, 2))) return 'The first two digits aren’t a valid state code.';
  if (gstinCheckChar(gstin.slice(0, 14)) !== gstin[14]) return 'This GSTIN’s last character doesn’t match. Check for a typo.';
  if (stateName) {
    const state = findState(stateName);
    if (state && state.code !== gstin.slice(0, 2)) {
      return `This GSTIN is registered in ${byCode.get(gstin.slice(0, 2))!.name}, but the business state is ${state.name}.`;
    }
  }
  return null;
}

export const PINCODE_PATTERN = /^[1-9]\d{5}$/;
