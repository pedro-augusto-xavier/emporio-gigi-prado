import { createInterface } from 'node:readline';
import { defaultRestaurantConfig } from '../src/config/restaurant.js';
import type { Option, OutgoingMessage } from '../src/modules/whatsapp/client.js';
import { createFakeWhatsApp, optionsOf, OWNER } from '../test/whatsapp-helpers.js';

// Conversa com o bot pelo terminal: npm run bot:sim -w apps/api
// O caminho é o mesmo da Meta (webhook assinado), mas o banco fica só na memória e nada sai para a internet.

const CUSTOMER = '552288887777'; // Sem o nono dígito, como a Meta costuma mandar.

const bot = await createFakeWhatsApp({ now: new Date(), restaurant: defaultRestaurantConfig });
let from = CUSTOMER;
let options: Option[] = [];

function show(messages: OutgoingMessage[]) {
  if (messages.length === 0) console.log('   (o bot ficou quieto)');
  for (const message of messages) {
    console.log(`\n🤖 ${message.text.replaceAll('\n', '\n   ')}`);
    if (message.kind === 'askContact') console.log('   [Compartilhar contato]');
    options = optionsOf(message);
    options.forEach((option, i) => console.log(`   ${i + 1}) ${option.title}`));
  }
  for (const notice of bot.notices.splice(0)) console.log(`\n🔔 Aviso para a dona:\n   ${notice.replaceAll('\n', '\n   ')}`);
}

console.log(`Simulador do bot. Escreva como se fosse o cliente; para tocar numa opção, digite o número dela.
  /dona       escrever do número da dona (teste "hoje" e "amanhã")
  /cliente    voltar para o cliente
  /callmebot  ligar ou desligar os avisos para a dona
  /passar 31  adiantar o relógio, em minutos
  /sair`);

const terminal = createInterface({ input: process.stdin, output: process.stdout });
const ask = () => void process.stdout.write('\n> ');
ask();
for await (const line of terminal) {
  const typed = line.trim();
  if (!process.stdin.isTTY) console.log(typed); // Conversa vinda de um arquivo: mostra o que foi escrito.
  const minutes = /^\/passar (\d+)$/.exec(typed)?.[1];
  const option = /^\d+$/.test(typed) ? options[Number(typed) - 1] : undefined;

  if (typed === '/sair') break;
  if (typed === '/dona' || typed === '/cliente') {
    from = typed === '/dona' ? OWNER : CUSTOMER;
    options = [];
    console.log(`   Agora você escreve como ${typed.slice(1)}.`);
  } else if (typed === '/callmebot') {
    const { env } = bot.ctx.app;
    env.CALLMEBOT_APIKEY = env.CALLMEBOT_APIKEY ? undefined : 'simulador';
    console.log(`   CallMeBot ${env.CALLMEBOT_APIKEY ? 'configurado' : 'sem configurar'}.`);
  } else if (minutes) {
    bot.ctx.clock.now = new Date(bot.ctx.clock.now.getTime() + Number(minutes) * 60_000);
    console.log(`   Passaram ${minutes} minutos.`);
  } else if (typed) {
    show(await (option ? bot.tap(from, option.id) : bot.write(from, typed)));
  }
  ask();
}
terminal.close();
await bot.ctx.close();
