/**
 * Monta o site público na pasta de publicação (dist), ao lado do painel que o Vite gera.
 *
 * Horário, feriados, endereço do site, WhatsApp e cardápio saem dos mesmos arquivos que a API usa:
 *   apps/api/src/config/restaurant.ts   e   apps/api/src/menu/cardapio.ts
 * Mudou lá, o site e as reservas mudam juntos.
 *
 * Uso: node --experimental-strip-types site/gerar.mjs [pasta de saída]
 */
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contact, defaultRestaurantConfig as casa, vacation } from '../../api/src/config/restaurant.ts';
import { cardapio } from '../../api/src/menu/cardapio.ts';

const aqui = dirname(fileURLToPath(import.meta.url));
const saida = resolve(process.argv[2] ?? join(aqui, '../dist'));

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const DIAS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const maiuscula = (t) => t[0].toUpperCase() + t.slice(1);
const junta = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} e ${l.at(-1)}` : l[0]);

/** "11:30" -> 11.5 */
const decimal = (t) => Number(t.slice(0, 2)) + Number(t.slice(3)) / 60;
/** O desenho do relógio mostra uma faixa por dia. */
function faixa(janelas, onde) {
  if (janelas.length > 1) throw new Error(`${onde}: o site mostra uma faixa de horário por dia, e há ${janelas.length}`);
  return janelas.length ? janelas[0].map(decimal) : null;
}

const dias = casa.openingHours.map((j, d) => faixa(j, DIAS[d]));
const feriados = Object.fromEntries(
  Object.entries(casa.holidays).map(([data, f]) => [data, { nome: f.name, h: faixa(f.hours, f.name) }]),
);

/** "quarta a domingo" quando os dias são seguidos; senão, "quinta, sábado e domingo". */
function textoDosDias(aberto) {
  const lista = [1, 2, 3, 4, 5, 6, 0].filter((d) => Boolean(dias[d]) === aberto);
  if (lista.length === 7) return 'todos os dias';
  const inicio = lista.find((d) => !lista.includes((d + 6) % 7));
  const seguidos = lista.every((_, n) => lista.includes((inicio + n) % 7));
  const ordem = seguidos ? lista.map((_, n) => (inicio + n) % 7) : lista;
  return seguidos && ordem.length > 2 ? `${DIAS[ordem[0]]} a ${DIAS[ordem.at(-1)]}` : junta(ordem.map((d) => DIAS[d]));
}
const abertos = textoDosDias(true);
const fechados = dias.every(Boolean) ? '' : textoDosDias(false);

const horarioLd = JSON.stringify(
  casa.openingHours.flatMap((janelas, d) =>
    janelas.map(([opens, closes]) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: DIAS_EN[d], opens, closes })),
  ),
);

// Feriados dos próximos dois anos pra ficha do Google (00:00 a 00:00 = fechado o dia todo). Cada publicação renova a lista.
const hoje = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
const ano = Number(hoje.slice(0, 4));
const datas = new Map();
for (const [chave, f] of Object.entries(casa.holidays)) {
  for (const data of chave.length === 5 ? [0, 1, 2].map((n) => `${ano + n}-${chave}`) : [chave]) {
    if (data >= hoje && data < `${ano + 2}${hoje.slice(4)}` && (chave.length > 5 || !casa.holidays[data])) datas.set(data, f.hours);
  }
}
const feriadosLd = JSON.stringify(
  [...datas].sort(([a], [b]) => a.localeCompare(b)).flatMap(([data, janelas]) =>
    (janelas.length ? janelas : [['00:00', '00:00']]).map(([opens, closes]) => ({
      '@type': 'OpeningHoursSpecification', validFrom: data, validThrough: data, opens, closes,
    })),
  ),
);

const site = contact.siteUrl.replace(/\/$/, '');
const trocas = {
  '%SITE%': site,
  '%WHATSAPP%': contact.whatsapp,
  // 5522992339210 -> (22) 99233-9210
  '%WHATSAPP_TXT%': contact.whatsapp.replace(/^55(\d\d)(\d+)(\d{4})$/, '($1) $2-$3'),
  '%MAX%': String(casa.maxPartySize),
  '%DIAS%': abertos,
  '%DIAS_M%': maiuscula(abertos),
  '%FECHADO%': fechados ? ` ${maiuscula(fechados)}, fechado.` : '',
  '%ANO%': String(ano),
  '"%HORARIO_LD%"': horarioLd,
  '"%FERIADOS_LD%"': feriadosLd,
};

mkdirSync(saida, { recursive: true });
for (const nome of ['index.html', 'privacidade.html', '404.html', 'robots.txt', 'sitemap.xml']) {
  let texto = readFileSync(join(aqui, nome), 'utf8');
  for (const [de, para] of Object.entries(trocas)) texto = texto.replaceAll(de, para);
  if (nome.endsWith('.html')) texto = texto.replace(/<!--[\s\S]*?-->\n?/g, ''); // recado interno não vai pro ar
  const sobra = texto.match(/%(?![0-9A-F]{2})[A-Z_]+%/);
  if (sobra) throw new Error(`${nome}: ficou sem troca ${sobra[0]}`);
  writeFileSync(join(saida, nome), texto);
}
for (const nome of ['estilo.css', 'fontes.css', 'fontes-giz.css', 'antes.js', 'motor.js', 'site.js', 'og-image.jpg', 'apple-touch-icon.png', 'img']) {
  cpSync(join(aqui, nome), join(saida, nome), { recursive: true });
}

// A foto do quadro de giz tem preço: o nome muda junto com ela, pra ninguém ver a antiga guardada no navegador.
const quadro = `v-quadro-${createHash('sha256').update(readFileSync(join(aqui, 'img/v-quadro.webp'))).digest('hex').slice(0, 8)}`;
renameSync(join(saida, 'img/v-quadro.webp'), join(saida, `img/${quadro}.webp`));
const js = readFileSync(join(saida, 'site.js'), 'utf8');
if (!js.includes("'v-quadro'")) throw new Error('site.js não usa mais a foto v-quadro: arrume aqui também');
writeFileSync(join(saida, 'site.js'), js.replace("'v-quadro'", `'${quadro}'`));

const gerado = '/* Gerado por apps/web/site/gerar.mjs. Não edite aqui. */\n';
const horario = {
  dias,
  feriados,
  ferias: { de: vacation.from, ate: vacation.until },
  texto: abertos,
  passo: casa.slotMinutes / 60,
  duracao: casa.reservationDurationMinutes / 60,
  antecedencia: casa.minAdvanceMinutes / 60,
  maxDias: casa.maxAdvanceDays,
  maxPessoas: casa.maxPartySize,
  whatsapp: contact.whatsapp,
};
writeFileSync(join(saida, 'horario.js'), `${gerado}const HORARIO = ${JSON.stringify(horario)};\n`);
const partes = cardapio.map((c) => ({
  nome: c.name,
  parte: c.section,
  itens: c.items.map((i) => [i.name, i.description ?? '', i.price]),
}));
writeFileSync(join(saida, 'cardapio.js'), `${gerado}const CARDAPIO = ${JSON.stringify(partes)};\n`);
console.log(`Site montado em ${saida} para ${site}, aberto ${abertos}`);
