# Quando um cliente pede os dados dele (LGPD)

A política do site promete cópia, correção e exclusão. Quem reserva pelo site não tem conta, e o painel só muda o
status da reserva. Por isso o pedido é atendido no banco, à mão, com este passo a passo.

**Quem faz:** a Gigi é quem responde pelos pedidos (decidido por ela em 28/12/2026). Ela recebe o pedido no WhatsApp e confere quem pediu.
Quem cuida do sistema, hoje o Pedro, mexe no banco e avisa quando terminar. Só depois ela responde ao cliente.

**Prazo:** a resposta simples ("temos ou não temos dados seus") é na hora. A cópia completa vai em até 15 dias (art. 19).
Correção e exclusão: fazer junto, sem deixar pra depois.

## 1. Conferir quem pediu

- O pedido tem que vir do **mesmo número** da reserva.
- Se vier de outro número, pedir o telefone usado na reserva e mandar uma mensagem **pra ele** pedindo a confirmação.
  Saber o nome, o dia ou o telefone não basta: outra pessoa pode saber. O cliente não recebe código, então não pedir.
- Não mandar dado nenhum antes disso. Não pedir CPF nem foto de documento.

## 2. Abrir o banco

Neon → projeto do Empório → **SQL Editor**, na branch de produção. É o banco de verdade: rodar um bloco por vez, na
ordem, e ler o resultado antes do próximo. O Neon grátis só volta até 6 horas atrás, e voltar perde as reservas novas.

## 3. Achar

O telefone fica só com números, com DDD e sem o 55. Buscar pelos 8 últimos números acha com e sem o nono dígito:

```sql
select id, code, name, phone, email, party_size, notes, status, user_id,
       starts_at  at time zone 'America/Sao_Paulo' as dia,
       created_at at time zone 'America/Sao_Paulo' as feita_em
from reservations
where right(phone, 8) = '99991234'   -- 8 últimos números do telefone
order by starts_at;
```

Pelo dia, se o telefone foi digitado errado: trocar a linha do `where` por
`where (starts_at at time zone 'America/Sao_Paulo')::date = '2027-01-02'` e procurar o nome.

Conferir na lista o DDD e o nome: números de cidades diferentes podem terminar igual. **Anotar o `id` de cada reserva
da pessoa.** Os próximos passos usam o `id`, nunca o telefone, pra não pegar a reserva de outra pessoa.

Se `user_id` vier preenchido em alguma linha, a pessoa tem conta: parar, porque conta tem outro caminho (`/api/me`).

O sistema também sabe guardar pedidos de entrega, que o site ainda não oferece. Conferir se veio vazio:

```sql
select id, code, customer_name, customer_phone, status from orders where right(customer_phone, 8) = '99991234';
```

Se vier alguma linha, parar: pedido tem endereço e valor de venda, e este passo a passo não cobre.

## 4. Copiar

Mandar pra pessoa, em texto, o que a busca mostrou: nome, telefone, e-mail, número de pessoas, dia, observação,
situação e quando a reserva foi feita. Mandar só pro número conferido no passo 1. Não mandar `id` nem reserva de outra pessoa.

## 5. Corrigir

Nome, telefone, e-mail ou observação. No `update`, deixar só a linha que muda. Trocar o `id` nos **dois** lugares e rodar o
bloco inteiro de uma vez, uma reserva por vez:

```sql
begin;

update reservations
set name = 'Nome Certo',
    phone = '22999991234',        -- só números, com DDD, sem 55
    email = 'certo@exemplo.com',  -- ou null
    updated_at = now()
where id = 'COLE-O-ID-AQUI'
returning code, name, phone, email;

-- registra que foi feito, sem dado pessoal
insert into audit_logs (action, entity, entity_id)
select 'lgpd.update', 'reservation', id::text from reservations
where id = 'COLE-O-ID-AQUI';

commit;
```

Tem que voltar **uma** linha. Dia, horário e número de pessoas **não** se mudam aqui, porque o banco não confere a
lotação: cancelar no painel e fazer outra reserva.

## 6. Apagar

Se a pessoa tem reserva que ainda vai acontecer, avisar antes: apagar os dados **cancela** essa reserva.

O bloco tira os dados pessoais e deixa a linha anônima ("4 pessoas no dia 10"), igual ao que o sistema faz com quem tem
conta. Trocar o `id` nos **dois** lugares e rodar o bloco inteiro de uma vez, uma reserva por vez:

```sql
begin;

update reservations
set status = case when starts_at > now() and status = 'confirmed' then 'cancelled'::reservation_status else status end,
    name = 'Titular removido',
    phone = '00000000000',
    email = null,
    notes = null,
    updated_at = now()
where id = 'COLE-O-ID-AQUI' and user_id is null
returning code, name, phone, status;

-- registra que foi feito, sem dado pessoal
insert into audit_logs (action, entity, entity_id)
select 'lgpd.delete', 'reservation', id::text from reservations
where id = 'COLE-O-ID-AQUI' and name = 'Titular removido';

commit;
```

Conferir: repetir a busca do passo 3 com o telefone. Não pode voltar nenhuma linha da pessoa.

Falta o que está fora do banco:

- **WhatsApp da Gigi:** se a pessoa tocou no botão do site, a mensagem está na conversa com ela (nome,
  dia, número de pessoas e observações). Apagar a mensagem e, se a pessoa pedir, a conversa inteira.
- **Anotação fora do sistema:** caderno, print, planilha ou cópia que alguém tenha feito.
- **Histórico do Neon:** a versão antiga some sozinha quando passa o prazo de restauração (6 horas no plano grátis). Se o
  banco for restaurado nesse meio-tempo, apagar de novo.
- **Outra branch no Neon:** abrir a lista de branches do projeto. Uma branch criada a partir da produção guarda uma cópia dos
  dados de quando foi criada. Se existir, repetir nela os passos 3 e 6, ou apagar a branch se ninguém usa mais.
- **Logs do Render:** quando uma gravação no banco falha, a API registra o erro inteiro, e ele pode levar nome, telefone,
  e-mail e observação. No plano Hobby o log some sozinho em 7 dias. A documentação do Render não mostra como apagar antes.
- **CallMeBot:** desligado hoje. Se um dia for ligado, o aviso passa por esse serviço, que é de fora, e o sistema não tem
  como apagar nada lá. Nesse caso, apagar também o aviso "Nova reserva" no WhatsApp da Gigi.

## 7. O que não apagar

- A **linha** da reserva (nada de `delete`): sem ela a contagem de pessoas e o histórico da casa ficam errados.
- `audit_logs`: não tem dado pessoal e é a prova de que o pedido foi atendido.
- Reserva de outra pessoa que apareceu na mesma busca.
- As tabelas `users`, `menu_*`, `dining_tables` e `settings`.

## 8. Responder

Só depois de conferir. Sugestão: "Pronto, apagamos seu nome, telefone, e-mail e observações das suas reservas. Ficou só o
registro anônimo do dia e do número de pessoas."

Anotar a data do pedido, a data da resposta e o que foi feito, sem copiar os dados da pessoa.

## Pendências

- [ ] Botão "apagar dados" no painel, pra não depender do banco.
- [x] Reservas com mais de 1 ano: o sistema apaga os dados sozinho (ver [LGPD.md](LGPD.md)). Este passo a passo é pra quem pede antes.
- [x] Política: a Gigi responde pelos pedidos, e o CNPJ não aparece. Decidido por ela em 28/12/2026.
