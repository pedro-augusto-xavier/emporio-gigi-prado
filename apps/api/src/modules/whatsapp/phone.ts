/**
 * O WhatsApp identifica muitos celulares brasileiros sem o nono dígito (55 22 8877-6655), e no site
 * a pessoa digita com ele. Aqui todo número vira o mesmo formato do site: DDD + número, com o 9.
 * Devolve null para números que não são do Brasil.
 */
export function nationalPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (!/^55\d{10,11}$/.test(digits)) return null;
  const phone = digits.slice(2);
  // Com 8 dígitos, celular começa com 6 a 9; fixo começa com 2 a 5 e não leva o 9.
  return /^\d{2}[6-9]\d{7}$/.test(phone) ? `${phone.slice(0, 2)}9${phone.slice(2)}` : phone;
}

/** O número com e sem o nono dígito, para achar reservas digitadas dos dois jeitos. */
export function phoneVariants(phone: string): string[] {
  return /^\d{2}9[6-9]\d{7}$/.test(phone) ? [phone, phone.slice(0, 2) + phone.slice(3)] : [phone];
}

/** Lista do WHATSAPP_OWNER_PHONES, ex: "+5522999999999, 22 98888-7777". O 55 é opcional. */
export function parseOwnerPhones(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.replace(/\D/g, ''))
    .map((digits) => nationalPhone(digits.length <= 11 ? `55${digits}` : digits))
    .filter((phone) => phone !== null);
}
