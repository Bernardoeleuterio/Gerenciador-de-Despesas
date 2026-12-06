# Gerenciador de Despesas

App para a família lançar gastos em segundos — digitando `50 ifood` — e ver, no fim do mês, quanto foi gasto, em quê, por quem e quanto sobrou.

**Demonstração:** <https://gerenciador-de-despesas-demo.vercel.app> — uma família de exemplo, com dados fictícios que ficam só no seu navegador.

<p align="center">
  <img src="docs/prints/mes.png" width="250" alt="O mês na demo: gasto total, saldo com o previsto e as contas a pagar">
  <img src="docs/prints/lancamento.png" width="250" alt="O lançamento rápido: 600 geladeira 10x cartão digitado, e a prévia em chips com o valor, as 10 parcelas de R$ 60,00, a categoria Moradia e o cartão">
  <img src="docs/prints/relatorios.png" width="250" alt="Os relatórios: o gasto do mês contra o mesmo dia do mês anterior e a evolução dos últimos seis meses em colunas">
</p>
<p align="center">
  <img src="docs/prints/orcamento.png" width="250" alt="O orçamento do mês: a renda com destino e o limite de cada categoria, com a barra e o ritmo">
  <img src="docs/prints/cartoes.png" width="250" alt="A fatura do cartão no mês, com o total, o vencimento e as compras do período">
  <img src="docs/prints/busca-escuro.png" width="250" alt="A busca pela tag #viagem-praia, no tema escuro: sete gastos de categorias diferentes, com o total e a lista dia a dia">
</p>

<p align="center"><sub>Prints da demo, com dados fictícios.</sub></p>

> 🚧 **Em desenvolvimento.** O MVP está pronto e no ar nas duas versões: o lançamento rápido, o mês na tela em tempo real, o login por convite, a demo pública com uma família de exemplo e o app instalável no celular. O controle do mês também: as receitas e o saldo, as contas fixas, o cartão de crédito com as parcelas e o orçamento por categoria, com as metas de economia. A análise também: os relatórios — os gráficos do mês, a evolução e a visão por semana —, o resumo do dia 1, a exportação em CSV e a busca, com filtros e tags. A automação também está completa: bot no Telegram com o mesmo parser do app, simulador completo na demo, fallback de LLM (Gemini) para texto livre e áudio, importação de extrato e fatura (CSV/OFX) com detecção de duplicados e previsão do mês com registro de erro mês a mês. A seguir, a fase de robustez (auditoria e backup).

## Duas versões do mesmo código

| | Família | Demo (portfólio) |
| :--- | :--- | :--- |
| **Dados** | Reais, no Supabase | Fictícios, no navegador de quem visita |
| **Entrada** | E-mail e senha, que só o admin cria | "Entrar como visitante", sem conta |
| **Backend** | Supabase (Auth, RLS, Realtime) | Nenhum |

O modo vem da variável `NEXT_PUBLIC_MODO`. Sem ela, o app sobe em **demo** — o modo que nunca toca em dado real. Um valor inválido derruba o build na hora, em vez de cair num modo que ninguém escolheu.

### A tela não sabe de onde vêm os dados

As telas só conhecem a interface `Repositorio` (`src/lib/dados/`), e `obterRepositorio()` entrega a implementação do modo atual:

- **`RepositorioSupabase`** — família: lê e grava no Supabase; quem garante as regras é o banco (RLS, FKs compostas, checks).
- **`RepositorioDemo`** — portfólio: guarda tudo no `localStorage` de quem visita e aplica, em código, as mesmas regras do banco.

Cada modo carrega só o próprio código: a demo nunca baixa o cliente do Supabase. Os totais do mês saem de uma função pura (`resumo.ts`), a mesma nos dois modos, em centavos inteiros.

Para os dois se comportarem igual, a **mesma suíte de testes de contrato** roda contra os dois: a demo no `npm test`, e o Supabase no CI, contra um Supabase local com login de verdade.

### A família de exemplo

Quem abre a demo encontra a Família Demo com seis meses que parecem de verdade: os dois salários no dia 5 e um freela de vez em quando, aluguel e condomínio no dia 10, mercado todo sábado, padaria várias vezes por semana, delivery no fim de semana e a conta de luz mudando de um mês para o outro. Na maioria dos meses sobra um pouco; num deles, falta. Quem gera é `familiaDeExemplo()` (`src/lib/dados/exemplo.ts`), a partir de uma semente fixa:

- **A mesma semente e o mesmo dia dão os mesmos dados.** Cada mês tem a sua semente, então outubro é sempre o mesmo outubro, em qualquer dia em que a demo abrir — inclusive as parcelas que chegam de compras dos meses de antes.
- **Os testes conferem que parece de verdade:** salário no dia 5, aluguel uma vez por mês, mercado só aos sábados, delivery só de sexta a domingo, o mês entre R$ 4.500 e R$ 9.000, mês que sobra e mês que falta — e que o parser, lendo cada descrição, chega na mesma categoria.
- **"Restaurar dados de exemplo"** volta tudo ao começo, com "Desfazer" no aviso.
- **Os prints deste README saem da demo,** com o relógio parado em 11/12/2026: `npm run prints` refaz os prints sempre com os mesmos dados.

As contas que se repetem são contas fixas: no mês de hoje, as que ainda não venceram aparecem a pagar. No cartão entram compras parceladas — uma roupa em 3x, as passagens da viagem em 10x, uma geladeira em 12x —, com as parcelas seguindo pelos meses. As categorias principais têm limite (o do mercado subiu no meio do caminho), e duas metas — a viagem de férias e a reserva de emergência — recebem todo dia 6 o que cabe nelas.

### A demo pública

Quem chega vê uma tela de entrada, como o login da família, e entra como visitante — sem conta nem senha: o navegador só lembra que a pessoa já passou por ali, e "Sair" volta para a entrada. No alto de toda tela, uma faixa avisa: *Modo demonstração — dados fictícios, nada sai do seu navegador*.

- **Nada sai do navegador mesmo:** um teste de tela usa a demo de ponta a ponta — entra, lança, edita, muda de mês, restaura o exemplo, abre os membros — e falha se qualquer requisição sair do próprio app.
- **Nem a URL do Supabase vai junto:** uma trava no fim do build derruba o build da demo se houver variável do Supabase, do Telegram ou de LLM no ambiente, ou URL de projeto Supabase ou chave em qualquer arquivo gerado (veja [Segurança](#segurança)).

## Lançamento rápido

Um campo só: o texto vira um lançamento. Quem faz isso é `interpretar()` (`src/lib/lancamento-rapido/`), uma função pura — sem banco e sem tela, igual nos dois modos.

| Digitado | Vira |
| :--- | :--- |
| `50 ifood` | R$ 50,00 · Delivery e restaurantes · hoje |
| `32,90 farmácia ontem` | R$ 32,90 · Saúde · ontem |
| `120 luz pix` | R$ 120,00 · Contas da casa · Pix |
| `600 geladeira 10x nubank` | R$ 600,00 · Moradia · 10 parcelas de R$ 60,00, no cartão Nubank |
| `tênis em 3x de 99,90` | R$ 299,70 · Compras e cuidados · 3 parcelas de R$ 99,90 |
| `+3500 salário` | Receita de R$ 3.500,00 · Salário |
| `120 restaurante #viagem-praia` | R$ 120,00 · Delivery e restaurantes · com a tag *viagem-praia* |
| `2 pizzas 80` | Não chuta: pergunta se o valor é 2 ou 80 |

Ponto é milhar e vírgula é centavo, como no Brasil. "Dia 12", "12/11" e "sexta" são os mais recentes que não passam de hoje. A categoria vem primeiro das regras que a família ensinou e, depois, de palavras-chave — só entre as do tipo do lançamento: `+1500 aluguel` é renda extra, e `1500 aluguel` é moradia. Os casos do dia a dia ficam em `casos.test.ts`, um por linha.

Na tela, o campo fica fixo embaixo e já abre com o foco. Enquanto se digita, a prévia aparece em chips — valor, tipo, categoria, dia, conta, quem pagou (ou recebeu), na compra parcelada as parcelas e, com `#`, as tags — e cada um troca com um toque (a tag, não: ela é o que está escrito). O chip de tipo é o caminho da receita para quem não sabe do `+`: um toque troca gasto por receita, e a categoria vem junto. Enter salva, o gasto entra na lista na hora e um "Desfazer" fica 5 segundos à vista. Quem corrige a categoria vê a pergunta "sempre que aparecer *seu zé*?": com o sim, nasce uma regra da família. Sem valor, o Enter abre o campo de valor em vez de chutar.

## O mês na tela

A tela inicial mostra o mês: o gasto total em destaque, o saldo, os gastos por categoria e por pessoa, e a lista dia a dia ("Hoje", "Ontem", "Sábado, 21 de novembro"), cada dia com o seu gasto. A receita aparece na lista com `+` e em verde. As setas passam de mês em mês; o mês de hoje é o último (as parcelas dos meses que vêm aparecem nos *Cartões* e nos *Relatórios*).

- **O saldo é uma conta de recibo:** entrou, gastou e o que sobrou (ou faltou). É o realizado; o previsto — uma conta fixa ainda não paga, um salário que ainda não caiu — vem embaixo, à parte, com o saldo contando ele. Não é a previsão do mês: o dia a dia não entra. Mês sem nenhuma receita não mostra saldo (seria só o gasto com o sinal trocado): no lugar, a tela ensina a lançar o que entrou.

- **Nenhum total guardado.** Tudo sai do `resumir()` (`src/lib/resumo.ts`), na hora, a partir dos lançamentos do mês. Os testes sorteiam meses inteiros e conferem que dias, categorias e pessoas fecham com o total, centavo por centavo.
- **Editar e excluir** sem confirmação: tocar num gasto abre uma folha com tudo o que dá para mudar, e o aviso depois de salvar ou excluir tem "Desfazer".
- **Tempo real.** O que uma pessoa lança, a outra vê sem recarregar. Na família, pelo Supabase Realtime: inclusão e alteração chegam filtradas pela família, e o Realtime confere o RLS de quem ouve. Exclusão chega só com o id (é uma limitação do Realtime), então o aviso nunca traz dado: quem recebe busca o mês de novo, e o RLS decide o que volta. Na demo, o mesmo vale entre abas do navegador, pelo evento `storage`.
- **O aceite:** no CI, um mês com mais lançamentos do que cabem numa resposta da API (1.000), com centavos quebrados, valores enormes, receitas e previstos, e o total e o saldo do `resumir()` — o realizado e o previsto — são conferidos contra um `select sum(...)` direto no Postgres.

## Contas fixas

O que se repete todo mês — aluguel, luz, internet, uma assinatura, o salário — é uma conta fixa, cadastrada na tela *Contas fixas*. Todo mês, cada uma vira um lançamento **previsto** no dia do vencimento, e a tela do mês mostra o que falta pagar e receber logo abaixo do saldo, da conta que vence primeiro para a última.

- **Aparecem sozinhas.** A primeira abertura do app no mês cria os previstos, com a função `gerar_previstos_do_mes()` do banco. Cada conta fixa guarda o último mês em que já gerou, então abrir de novo não repete nada, duas pessoas abrindo juntas não geram em dobro (um teste no Supabase local chama as duas ao mesmo tempo), e um previsto apagado não volta no mesmo mês.
- **O lembrete fica dentro do app:** o que venceu, vence hoje ou vence amanhã ganha um selo. Notificação no celular, com o app fechado, fica para depois.
- **Marcar como paga, com o valor que veio.** Tocar na conta abre a folha de pagar, com o valor esperado para conferir, porque a conta de luz nunca vem igual. Paga, ela sai do previsto e entra no gasto do mês, e o aviso tem "Desfazer".
- **Mudar a conta fixa muda a do mês, se ainda não foi paga; excluir tira a do mês e deixa o que já foi pago.** No banco, quem faz isso são gatilhos; na demo, o código, conferido pela mesma suíte de contrato.
- **Dia 31 num mês mais curto vence no último dia,** e o mês é o de São Paulo: vira à meia-noite de lá, não à das 21h, quando vira em UTC.

## Cartão de crédito e parcelas

`600 geladeira 10x` vira dez lançamentos, um por mês, ligados pelo mesmo `parcelamento_id`: R$ 60,00 neste mês, R$ 60,00 no que vem, e assim por diante. Cada parcela conta no gasto do mês dela, e a lista marca qual é: `geladeira 3/10`. Receita não entra parcelada: a prévia oferece salvar de uma vez.

- **Os centavos fecham.** R$ 100,00 em 3x vira R$ 33,34 + R$ 33,33 + R$ 33,33: a sobra vai na primeira parcela, e um teste sorteia compras e confere que as parcelas somam o total. A parcela de uma compra feita no dia 31 cai no último dia dos meses mais curtos.
- **Editar a parcela ou a compra.** Tocar numa parcela abre a folha dela, com "Mudar também nas outras 9 parcelas" já marcado: a descrição, a categoria, a conta e quem pagou mudam em todas; o valor e o dia, só nesta. Dá para excluir só a parcela ou a compra inteira, e nos dois casos o aviso tem "Desfazer".
- **A fatura é uma visão à parte.** Na tela *Cartões*, cada cartão tem o dia em que a fatura fecha e o dia em que vence, e a fatura de dezembro é a que vence em dezembro: a soma das compras do período dela, menos os estornos (`faturaDoMes()`, em `src/lib/cartao.ts`). A compra feita no dia do fechamento já entra na fatura seguinte, como nos bancos. O gasto do mês não muda por causa disso: lá, a compra conta no dia em que foi feita.
- **No banco,** as parcelas entram num `insert` só — ou todas, ou nenhuma —, e um índice único em `(parcelamento_id, parcela_num)` impede a mesma parcela duas vezes.

## Orçamento e metas

Na tela *Orçamento*, cada categoria de gasto pode ter um limite por mês. O limite definido num mês vale dele em diante, até alguém mudar — os meses que passaram ficam com o limite que tinham. Para ajudar a escolher, a folha mostra a média dos três meses anteriores, com um "Usar".

- **Aviso em 80% e em 100%, na hora.** Salvar um gasto que leva a categoria a 80% do limite (ou além dele) mostra o aviso junto com o "Gasto salvo.": *Mercado chegou a 84% do limite.* A tela do mês mostra o total do orçamento e as categorias que pedem atenção. Verde, âmbar e vermelho vêm sempre com ícone e texto, nunca só a cor.
- **O ritmo do mês:** quanto já foi gasto contra quanto era esperado até hoje — *O gasto está R$ 600,00 abaixo do ritmo: até o dia 16 de 31, o esperado era R$ 1.600,00.* Dividir o limite igual pelos dias erraria feio na categoria do aluguel, então cada conta fixa conta inteira a partir do vencimento, e só o resto do limite se espalha pelo mês. Na barra, uma marca fina mostra onde o gasto estaria hoje.
- **Renda com destino,** o jeito "envelope": da renda do mês (a que entrou e a que ainda vai entrar), quanto já tem destino — os limites e o que vai para as metas — e quanto ainda não tem. É uma conta de recibo, como o saldo.
- **Metas de economia:** quanto juntar, quanto guardar por mês e, a cada "Guardar" ou "Tirar", quanto já foi e quanto falta — e em que mês chega lá, no ritmo de agora. A meta que chega lá sai do plano no mês seguinte. O dinheiro continua onde a família guarda: o app só faz a conta.
- **Nada de total guardado:** o gasto de cada categoria e o guardado em cada meta saem, na hora, dos lançamentos e dos movimentos (`src/lib/orcamento.ts`, uma função pura com teste). No banco, as três tabelas novas seguem as regras de sempre — e a FK do limite leva o tipo da categoria junto: orçamento é só de gasto.

## Relatórios

Na tela *Relatórios*, o mês em gráficos, feitos em HTML e CSS, sem biblioteca de gráficos. Uma cor só, sem bom nem ruim, e todo valor escrito: a barra ilustra, o número diz.

- **Por categoria, em barras deitadas,** da maior para a menor — com muitas categorias, leem melhor que uma pizza.
- **A comparação com o mês anterior é justa:** no mês que ainda não acabou, os dois lados vão até o mesmo dia — *Até hoje, R$ 161,16 a menos que até o dia 11 de novembro (−4%)* —, senão todo começo de mês pareceria econômico. Em cada categoria, uma marca fina mostra onde o mês anterior estava, na mesma escala.
- **A evolução de 6 a 12 meses,** em colunas, desde o primeiro mês com lançamento. Tocar numa coluna leva a tela inteira para aquele mês, e "Ver os números" abre a mesma evolução em tabela.
- **Por semana, de segunda a domingo,** cortadas no começo e no fim do mês, para as semanas somarem o mês. Cada uma se compara com os mesmos dias da semana anterior e, com um toque, abre os gastos dela, dia a dia.
- **Por pessoa e por conta ou cartão.**
- **O que tem data depois de hoje** — as parcelas que vêm — conta no gasto do mês, como na tela inicial, mas fica listrado nas barras e fora da comparação. Um mês que ainda não chegou mostra só isso, sem comparar.

**O aceite:** os números dos relatórios são os mesmos da tela do mês, porque os dois saem do `resumo.ts`. Um teste de tela lê o total, as categorias e as pessoas na tela do mês da família de exemplo e confere os mesmos valores nos relatórios, com as semanas somando o mês; os testes do `resumo.ts` sorteiam meses e conferem a mesma soma, centavo por centavo.

## Resumo do mês e exportação

- **O resumo do dia 1 aparece sozinho.** Na primeira semana do mês, a tela inicial abre com o resumo do mês que fechou: o gasto, a variação contra o mês anterior, as três categorias onde mais saiu e quanto somam as contas fixas do mês novo, com um link para aquele mês nos relatórios. Vale também para quem está com o app aberto na virada do mês. Fechado, não volta naquele aparelho — o celular só lembra até que mês fechou, como lembra a conta de sempre. Os números saem do `resumo.ts`, e a mesma função pura (`src/lib/fechamento.ts`) serve ao bot do Telegram, quando ele vier.
- **Exportar em CSV,** nos relatórios: o mês na tela ou tudo, gastos e receitas, também os previstos. O arquivo é montado no próprio navegador, nos dois modos, do jeito que o Excel em português abre direto: ponto e vírgula entre as colunas, vírgula nos centavos, a data em `AAAA-MM-DD` e o BOM do UTF-8 na frente (sem ele, os acentos saem trocados). A parcela sai como "3 de 10", porque "3/10" viraria data.
- **Sem fórmula escondida (CSV injection):** texto que começa como fórmula (`=`, `+`, `-`, `@`) ganha um apóstrofo na frente. Sem isso, uma descrição como `=HIPERLINK(...)` viraria fórmula ao abrir o arquivo no Excel.

**O aceite:** o resumo do dia 1 chega sem ninguém pedir. Os testes de tela param o relógio: no dia 1, a tela inicial abre com o resumo de novembro e os números do `resumo.ts`, os mesmos dos relatórios de novembro; no dia 8, ele já não aparece; e, com o app aberto na virada do mês, ele aparece sem ninguém recarregar. Outro teste baixa o CSV do mês e o de tudo, e confere que os gastos do arquivo somam o mesmo que a tela.

## Busca e tags

- **A tag junta o que a categoria separa.** Numa viagem, a pousada vai para Lazer, o restaurante para Delivery e restaurantes e o pedágio para Transporte; com `#viagem-praia` em cada um, a busca junta tudo, de qualquer mês, com o total. A tag entra pelo lançamento rápido (`120 restaurante #viagem-praia`) ou pela edição, vale para todas as parcelas de uma compra e sai no CSV.
- **A tela *Busca*:** parte da descrição — sem diferença de acento nem de maiúscula — ou uma `#tag`, e os filtros de categoria, quem pagou, conta e período (este mês, mês passado, os últimos 3 meses, este ano ou as datas que quiser). As tags da família ficam embaixo do campo, cada uma com quantos lançamentos tem. O total sai do `resumo.ts`, e o resultado baixa em CSV.
- **Uma função pura, no navegador:** a tela busca os lançamentos da família uma vez e filtra na hora (`src/lib/busca.ts`). Com o tamanho de uma família, é instantâneo, e igual nos dois modos.
- **No banco, uma lista de textos no próprio lançamento** (`tags text[]`), sem tabela à parte, com um `check` que exige o formato — minúscula, sem acento, hífen entre as partes, sem repetir e até dez. A tela e a demo normalizam do mesmo jeito: `#Viagem Praia` vira `viagem-praia`.

**O aceite:** achar todos os gastos de uma viagem numa busca só. Um teste de tela lança uma viagem de quatro categorias, em dois meses, com uma padaria no meio, e confere que a busca por `#viagem-praia` traz os quatro gastos, com o total, e que os filtros apertam a busca. Na demo, a família de exemplo passa um fim de semana na praia todo janeiro e todo julho — é só tocar na tag.

## Bot no Telegram

Na versão da família, dá para lançar sem abrir o app: `50 ifood` para o bot da família, no Telegram, e um toque em ✅ Confirmar. O gasto entra no app na hora, em nome de quem mandou — e quem está com o app aberto vê chegar, pelo tempo real.

- **O mesmo jeito de escrever:** o bot usa o mesmo `montarPrevia()` do campo de lançamento — valor, data, conta, parcelas, receita com `+` e tags. A resposta é a prévia, com ✅ Confirmar e ✏️ Corrigir; nada é gravado sem o ✅. O ✏️ descarta e pede de novo; com dois valores possíveis (`2 pizzas 80`), o bot pergunta em vez de chutar.
- **Ligar o Telegram:** na tela *Telegram*, cada pessoa gera um código de 6 dígitos, que vale 10 minutos e serve uma vez só, e manda `/vincular 123456` ao bot. Quem não ligou o Telegram é ignorado. O `/vincular` só vale na conversa com o bot (no grupo, o código ficaria à vista) e tem limite de tentativas — por pessoa e de todo mundo junto, para ninguém adivinhar um código entre um milhão.
- **No grupo da família:** com o *privacy mode* desligado, o bot lê o grupo, mas só responde ao que parece um lançamento — que começa pelo valor (`50 ifood`) ou diz a categoria (`ifood 50`). "Chego em 10 minutos" não vira gasto. O ✅ de cada prévia é só de quem a mandou.
- **Rate limit por chat:** 20 mensagens por minuto; passou disso, o bot fica quieto até a janela virar.
- **Um webhook na própria app,** sem servidor a mais: o Telegram chama `/api/telegram` com um segredo no header `X-Telegram-Bot-Api-Secret-Token`, e sem ele nada é lido (a comparação é em tempo constante). Na demo, a rota nem existe (responde 404).
- **No banco:** o webhook não tem a sessão de ninguém, então fala com o banco pela chave secreta — só no servidor — e só chama as funções `bot_*`, que só ela executa. Cada uma parte do usuário do Telegram e chega na família pelo vínculo; o ✅ grava como qualquer lançamento, com as FKs compostas e os `check` valendo. A prévia guarda os lançamentos prontos e vence em um dia; desligar o Telegram leva as que esperavam.

**O aceite:** `50 ifood` mandado no Telegram aparece no app em menos de 5 segundos. No CI, contra o Supabase local, um teste gera o código no app, liga um Telegram de mentira pelo `/vincular`, manda `50 ifood`, aperta ✅ e cronometra até o lançamento aparecer no mês, buscado pelo app com o login da pessoa — só o Telegram é simulado; o banco e as funções do bot são os de verdade. Para quem está com o app aberto, ele chega pelo tempo real, como qualquer lançamento.

### Bot simulado na demo

Na demo, a tela *Telegram* abre um painel que imita o chat do Telegram rodando direto no navegador (`src/lib/telegram/simulador.ts`):

- **O mesmo motor do bot real:** chama o próprio `tratarAtualizacao()` de `bot.ts`, trocando apenas o banco e a API do Telegram por uma implementação em memória ligada ao `RepositorioDemo`. Gastos, receitas, compras parceladas, tags, regras aprendidas e o filtro do grupo da família (alternando entre **Privado** e **Grupo da família**) se comportam do mesmo jeito.
- **Lançamento real na demonstração:** ao apertar ✅ Confirmar, o lançamento entra no `RepositorioDemo`, aparece em *Lançados pelo bot* com link para o mês e passa a compor a lista e os relatórios da demo; ✏️ Corrigir descarta sem gravar.

**O aceite:** o fluxo do bot dá para demonstrar sem bot, sem servidor e sem chave. Um teste de tela manda `50 ifood` no simulador, aperta ✅ Confirmar, confere o lançamento no mês da demo e falha se qualquer requisição sair do próprio app.

### Texto livre e áudio via LLM

Quando alguém escreve solto (*"paguei 89 e 90 de luz ontem no pix"*, *"gastei oitenta reais no mercado"*) ou manda um áudio no Telegram, o bot recorre a um LLM (`src/lib/llm/`) — **sempre como fallback**, nunca no lugar do parser:

- **Parser primeiro:** `50 ifood` continua sendo resolvido pelo parser determinístico na hora, offline e de graça, sem chamar o LLM. O modelo só entra quando o parser bloqueia por falta de valor ou ambiguidade (no grupo da família, apenas quando a mensagem responde ao bot — conversa comum nunca vai ao LLM).
- **Schema fechado + Zod + confirmação:** a saída vem por *function calling* (`registrar_lancamento` ou `nao_entendi`) com a lista fechada de categorias e contas da família, e passa por validação estrita com Zod (`validarSaidaDoLlm()`) antes de virar prévia. Categoria inventada, categoria do tipo errado ou receita parcelada são recusadas. O texto do usuário vai isolado como dado (`<mensagem_do_usuario>`), nunca instrução, e **nada é gravado sem ✅ Confirmar**.
- **Áudio do Telegram:** áudios de até 60 s e 2 MB são baixados via `getFile`, transcritos no Gemini (que aceita OGG/Opus nativamente) e passam pelo mesmo fluxo (parser → LLM se precisar → prévia mostrando `🎤 "<transcrição>"` e `✅`/`✏️`).
- **Privacidade e plano gratuito:** usa a Gemini API via `fetch` puro (`GEMINI_API_KEY`, opcional e só no servidor). Como o plano gratuito do Google pode usar entradas para melhorar modelos, enviamos **apenas a frase/áudio, a data de hoje e os nomes das categorias e apelidos de contas** — zero nome da família, e-mail ou histórico. A chave vai no header (`x-goog-api-key`), nunca na URL nem nos logs.
- **Na demo, LLM desligado:** sem chave, sem custo e sem abuso — o simulador em `/telegram` traz frases soltas e áudios de exemplo com respostas gravadas (`src/lib/llm/exemplos-demo.ts`), passando pelo mesmo validador Zod e pela mesma confirmação `✅`.
- **Bench de frases reais:** `npm run bench:llm -- --rodadas 3` (`scripts/bench-llm.mjs`) mede o placar por campo (**tipo, valor, data e categoria**) e barreiras contra conversa comum e prompt injection.

**O aceite:** 10 frases soltas viram 10 lançamentos corretos, nenhum gravado sem confirmação. Os testes em `src/lib/telegram/bot.test.ts` e `src/lib/llm/llm.test.ts` rodam as 10 frases soltas pelo fluxo real do bot e conferem que o banco fica vazio antes do `✅ Confirmar` e recebe os 10 lançamentos corretos depois; na demo, `e2e/telegram.spec.ts` testa texto livre e áudio gravados com zero requisições externas.

## Importar extrato e fatura

Na tela *Importar*, dá para subir um extrato bancário ou uma fatura de cartão em **CSV** ou **OFX** (`src/lib/importar/`), tudo lido no próprio navegador — o arquivo nunca vai para nenhum servidor antes de virar lançamentos confirmados:

- **CSV flexível com mapeamento salvo por banco:** detecta separador (`;`, `,`, `\t`), BOM UTF-8, aspas, datas (`AAAA-MM-DD`, `DD/MM/AAAA`) e valores nos padrões BR (`-1.250,90`) e americano (`89.90`, como na fatura do Nubank), com escolha de sinal (*extrato*: negativo = gasto; *fatura*: positivo = gasto). O mapeamento de colunas fica salvo por banco no navegador (`localStorage`), pronto para a próxima importação.
- **OFX 1.x e 2.x:** lê arquivos SGML (padrão dos bancos brasileiros) e XML, extraindo data, valor com sinal, descrição e instituição (`<ORG>`).
- **Prévia com regras de categoria e detecção de duplicados:** aplica as mesmas regras aprendidas e palavras-chave da família para sugerir a categoria de cada linha (editável na prévia). Compara contra os lançamentos já existentes na janela do arquivo ± 2 dias: **mesmo valor, datas a até 2 dias e descrição parecida** (ex.: `IFOOD *IFOOD BR` vs. `ifood`, em correspondência 1-para-1) vêm **marcados como possível duplicado e desmarcados por padrão**, mostrando o lançamento existente para o usuário decidir. Os totais da seleção saem do `resumo.ts`.
- **Na demo:** um botão *Testar com fatura de exemplo* carrega uma fatura CSV em memória com um duplicado real contra os gastos da família de exemplo, para demonstrar sem precisar preparar arquivo.

**O aceite:** importar uma fatura real sem duplicar o que já tinha sido lançado à mão. Em `e2e/importar.spec.ts`, o teste lança `50 ifood` à mão, importa uma fatura CSV com `IFOOD *IFOOD BR` (+1 dia, mesmo valor) e duas compras novas, salva o mapeamento do banco e confere que só as duas compras novas entram no mês — sem duplicar o iFood e sem requisições externas.

## Previsão do mês

No mês em andamento, a tela inicial mostra logo abaixo do gasto atual: ***"No ritmo atual, dezembro fecha em R$ X"***, com link direto para a seção *Previsão do mês* nos Relatórios (`src/lib/previsao.ts`):

- **Projeção simples:** separa as contas fixas já vencidas (das `recorrencias`, como no ritmo do orçamento) dos gastos variáveis do dia a dia. Projeta apenas os variáveis pelo ritmo diário `(variáveis / dia) × dias restantes` e soma com o já pago, as parcelas futuras já lançadas no mês e as contas fixas ainda previstas — tudo calculado na hora em centavos inteiros, com os totais base saindo do `resumo.ts`.
- **Modelo de série temporal (com 6+ meses fechados):** suavização exponencial dupla de Holt combinada com o perfil intra-mês (fração média gasta até o dia atual nos meses anteriores), puro em TypeScript e sem biblioteca externa, para comparar o erro contra a projeção simples nos mesmos meses.
- **Erro do dia 15 mês a mês (sem vazamento futuro):** para cada mês fechado do histórico, reconstrói o que o app via no dia 15 (escondendo os gastos variáveis da segunda quinzena) e compara a previsão do dia 15 com o fechamento real em R$ e %, junto com o erro médio absoluto (MAE e MAPE).

**O aceite:** o erro da previsão do dia 15 contra o fechamento real fica registrado mês a mês. Os testes em `src/lib/previsao.test.ts` provam o cálculo da projeção simples, o comparativo com série temporal a partir de 6 meses e o isolamento anti-vazamento do dia 15; em `e2e/previsao.spec.ts`, a tela inicial exibe a projeção exata e a tela *Relatórios* mostra a tabela mês a mês dos erros da família de exemplo.

## No celular, como app

O app se instala direto do navegador, sem loja (é um PWA): ganha ícone na tela inicial e abre sem a barra do navegador.

- **Android (Chrome):** menu ⋮ › *Instalar app* (ou *Adicionar à tela inicial*).
- **iPhone (Safari):** Compartilhar › *Adicionar à Tela de Início*.

O manifest (`src/app/manifest.ts`) e os ícones saem de um desenho só — um recibo com as barras do "por categoria" —, e `npm run icones` gera todos os tamanhos: favicon, iPhone, Android e o *maskable*, que o Android recorta no formato do aparelho. Não há service worker: a família usa com internet, e o Chrome e o Safari instalam sem ele.

Os testes de tela pedem ao próprio Chrome a lista do que impede a instalação, e ela precisa vir vazia — na demo e na tela de login da família. O manifest fica fora do login: o navegador o busca sem os cookies da sessão, e um redirecionamento para `/entrar` impediria a instalação. Um teste garante isso.

## Login só por convite

Na versão da família, cada pessoa entra com e-mail e senha — e ninguém cria a própria conta: o cadastro do Supabase Auth fica desligado, e quem cria os logins é o admin.

1. O admin convida, na tela de membros, o e-mail e o apelido da pessoa.
2. O admin cria o login dela no painel do Supabase, com esse e-mail e uma senha. E se o cadastro um dia for ligado por engano, o hook *Before User Created* ainda barra quem não tem convite: a conta nem nasce.
3. Com a conta criada, um gatilho no banco transforma o convite em membro da família, com o apelido e o papel combinados. A pessoa entra uma vez no celular, e a sessão fica.

O app não insere membro direto, e o admin não remove a si mesmo nem perde o próprio papel. A família e o convite do primeiro admin nascem de um seed que lê o e-mail do `.env.local` — e-mail de verdade não entra no repositório. Na tela de entrar, senha errada e e-mail sem conta dão a mesma mensagem: a tela não conta quem tem conta.

A sessão fica em cookies (`@supabase/ssr`): o `proxy.ts` renova o token e manda para `/entrar` quem não entrou. É uma conferência de conveniência; quem protege os dados é o RLS.

## Stack

Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Supabase · Telegram Bot API · Vitest · Playwright · GitHub Actions

## Rodando localmente

Requisito: Node.js 22.12 ou mais novo (recomendado: a versão do `.nvmrc`).

```bash
npm install
npm run dev
```

Abre em <http://localhost:3000>, em modo demo. Para o modo família, veja [Configurando a versão da família](#configurando-a-versão-da-família).

| Comando | O que faz |
| :--- | :--- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm test` | Testes (Vitest) |
| `npm run test:tela` | Testes de tela no navegador (Playwright), depois de um build em modo demo |
| `npm run test:tela:familia` | Os do modo família antes do login (redirecionamento, manifest, headers), depois de um build em modo família |
| `npm run prints` | Refaz os prints do README a partir da demo, num dia fixo (também depois do build) |
| `npm run lint` | ESLint |
| `npm run build` | Build de produção, com a trava do build no fim |
| `npm run icones` | Refaz os ícones do app a partir do desenho em `scripts/icones.mjs` |
| `npm run criar-familia` | Cria a família e o convite do admin (uma vez, no modo família) |
| `npm run bench:llm` | Mede o placar do LLM por campo (tipo, valor, data e categoria) com `GEMINI_API_KEY` |

## Configurando a versão da família

Uma vez, para o projeto de verdade:

1. **Supabase:** crie um projeto e aplique as migrações: `npx supabase login`, `npx supabase link --project-ref <ref>` e `npx supabase db push`.
2. **Supabase › Authentication:**
   - *Sign In / Providers:* desligue **Allow new users to sign up** (só o admin cria contas) e deixe o **Email** ligado (é o login com senha).
   - *URL Configuration:* *Site URL* com o endereço do app (`http://localhost:3000`, até ele ir para o ar).
   - *Hooks:* adicione o **Before User Created**, do tipo Postgres, com a função `public.antes_de_criar_usuario`.
3. **`.env.local`:** copie o `.env.example`, ponha `NEXT_PUBLIC_MODO=familia` e preencha as variáveis do Supabase e do seed.
4. **Seed:** `npm run criar-familia`. Depois, apague a `SUPABASE_SECRET_KEY` do `.env.local`.
5. **Seu login:** em *Authentication › Users › Add user › Create new user*, o `ADMIN_EMAIL` e uma senha, com *Auto Confirm User* marcado.
6. `npm run dev` e entre. Os outros, você convida pela tela de membros e cria o login de cada um do mesmo jeito.

## Colocando a família no ar (Vercel)

Com a família configurada e testada no `npm run dev`:

1. **Vercel:** *Add New › Project* e importe este repositório (o Next.js é detectado sozinho), com um nome que não dê para adivinhar a partir do endereço da demo.
2. **Variáveis**, só no ambiente *Production*: `NEXT_PUBLIC_MODO=familia`, `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — e, para o bot, as três [do Telegram](#ligando-o-bot-do-telegram). O e-mail do admin fica no `.env.local`, só para o seed. Sem essas variáveis, os previews de branch sobem em demo.
3. **Deploy.** Com o endereço de produção em mãos, volte em *Supabase › Authentication › URL Configuration*: o *Site URL* passa a ser esse endereço.
4. **No celular de cada um:** abrir o endereço, entrar com o e-mail e a senha da pessoa e [instalar](#no-celular-como-app). O celular pode guardar a senha, e a sessão fica.

O endereço da família não vai para o README nem para o portfólio: sem convite ninguém entra, mas também não precisa saber onde fica.

### Ligando o bot do Telegram

Uma vez, com a família no ar:

1. **No Telegram, com o [@BotFather](https://t.me/BotFather):** `/newbot` cria o bot e dá o token. Para o grupo da família, `/setprivacy` › o bot › *Disable* — senão, no grupo, o bot só recebe comandos e respostas a ele.
2. **Um segredo para o webhook:** um texto aleatório só seu, de letras, números, `_` e `-` (por exemplo, a saída de `openssl rand -hex 32`).
3. **Vercel › o projeto da família › Settings › Environment Variables**, só em *Production* e sem `NEXT_PUBLIC_`: `TELEGRAM_BOT_TOKEN` (o token), `TELEGRAM_WEBHOOK_SECRET` (o segredo) e `SUPABASE_SECRET_KEY` (*Supabase › Project Settings › API Keys*, a *secret*). Depois, um *Redeploy*.
4. **Avisar o Telegram de onde fica o webhook**, no terminal do seu computador, com o endereço da família, o token e o segredo no lugar dos `<...>`:

   ```bash
   curl -s "https://api.telegram.org/bot<TOKEN>/setWebhook" -d "url=https://<endereço-da-família>/api/telegram" -d "secret_token=<SEGREDO>" -d 'allowed_updates=["message","callback_query"]'
   ```

5. **No app, tela *Telegram* › Gerar código**, e mande `/vincular` e o código ao bot. Cada pessoa liga o seu; no grupo, ponha o bot depois.

## Pondo a demo no ar (Vercel)

Um segundo projeto na Vercel, apontando para o mesmo repositório:

1. *Add New › Project* e importe este repositório de novo, agora com o nome da demo.
2. **Uma variável só:** `NEXT_PUBLIC_MODO=demo`. Nenhuma do Supabase, do Telegram ou de LLM — se aparecer uma, a trava do build derruba o deploy.
3. **Deploy.** Daí em diante, cada push na `main` atualiza as duas versões.

## Banco de dados

O schema vive em `supabase/migrations/` e só muda por migração. Tudo pertence a uma família, e o RLS só libera o que é da família de quem está logado. O que o RLS não cobre fica no próprio schema:

- **Chaves estrangeiras compostas** impedem apontar para dado de outra família — uma FK simples passaria, porque FK ignora o RLS. A da categoria leva o tipo junto: receita só vai para categoria de receita, e uma categoria com lançamentos não troca de tipo por baixo deles.
- **A função que gera os previstos roda com os privilégios de quem chama** (`security invoker`): o RLS vale lá dentro também, e ela só alcança as contas fixas da família de quem abriu o app.
- **Privilégios de coluna** impedem mover um lançamento para outra família ou trocar o autor num `UPDATE`.
- **As tags têm formato garantido pelo banco:** um `check` confere cada tag da lista, numa função do schema `privado`.
- **O bot do Telegram só alcança o banco pelas funções `bot_*`,** que só a chave secreta executa e que chegam na família pelo vínculo do Telegram. O código de ligar o Telegram, cada um só vê o seu, e quem escolhe o código e a validade é o banco; o app não alcança as prévias nem o rate limit.
- **Sem login, nada:** o papel `anon` não tem nem permissão de tabela.

Os testes em `tests/banco/` sobem um Postgres em memória ([PGlite](https://pglite.dev)), aplicam as migrações e provam o isolamento com duas famílias e as regras dos convites. Rodam no `npm test`, sem Docker. No CI, as mesmas migrações também sobem num Supabase local (banco, Auth, API e Realtime), seguidas do advisor de segurança, dos testes de contrato do `RepositorioSupabase`, do login por convite de ponta a ponta, do tempo real entre duas pessoas de famílias diferentes, do aceite do total do mês, das contas fixas geradas por duas pessoas ao mesmo tempo e do bot do Telegram, do código gerado no app ao lançamento aparecendo no mês (`tests/supabase/`).

## Estrutura

```text
src/app/          telas (App Router): início, entrar, membros, contas fixas, cartões, orçamento, relatórios, busca, Telegram e importar; o manifest e os ícones
src/app/api/telegram  o webhook do bot do Telegram (só no modo família)
src/app/_inicio/  a tela do dia a dia: o resumo do dia 1, o mês em números, a lista dia a dia, a edição e o campo de lançamento
src/componentes/  pedaços de tela usados em mais de um lugar
src/proxy.ts      renova a sessão e manda para o login (modo família)
src/lib/          regras e configuração, sem tela (modo.ts, resumo.ts, relatorios.ts, fechamento.ts, exportar.ts, busca.ts, tags.ts, cartao.ts, orcamento.ts, previsao.ts, seguranca.ts)
src/lib/dados/    a interface Repositorio, as duas implementações e a família de exemplo da demo
src/lib/lancamento-rapido/  o parser do campo de lançamento ("50 ifood")
src/lib/importar/ parsers de CSV e OFX, prévia com detecção de duplicados e mapeamentos salvos por banco
src/lib/llm/      fallback de LLM (Gemini, validação Zod, respostas gravadas da demo e bench)
src/lib/telegram/ o bot: o que fazer com cada mensagem e botão, o que ele escreve, o banco (funções bot_*), a API do Telegram, o webhook e o simulador da demo
src/lib/supabase/ os clientes do Supabase: navegador (cookies) e servidor
scripts/          o seed da família (npm run criar-familia), os prints do README (npm run prints), os ícones (npm run icones) e a trava do build
supabase/         configuração e migrações do banco (Supabase CLI)
tests/banco/      testes do schema, do RLS, dos convites e do banco do bot num Postgres em memória
tests/contrato/   a suíte que demo e Supabase precisam passar igual
tests/supabase/   login por convite, tempo real, o total contra o banco, as contas fixas e o bot do Telegram, no Supabase local do CI
tests/build/      a trava do build, contra builds de mentira
e2e/              testes de tela no navegador (Playwright): a demo e, em e2e/familia, o modo família antes do login e o webhook do bot
public/icones/    os ícones do Android, gerados por npm run icones
docs/prints/      os prints do README, tirados da demo
.github/workflows CI: lint, testes, auditoria, build e testes de tela nos dois modos, e o Supabase local
```

## Segurança

- `.env.local` nunca vai para o Git; o `.env.example` lista as variáveis sem valor.
- A chave secreta do Supabase nunca usa o prefixo `NEXT_PUBLIC_`, que vai para o navegador, e só serve ao seed.
- Cadastro fechado: o cadastro do Supabase Auth fica desligado (só o admin cria logins); mesmo ligado, o hook barra quem não tem convite; e quem tem conta sem família não vê nada (RLS).
- O CI barra dependência de produção com vulnerabilidade alta ou crítica (`npm audit`).
- O RLS tem teste automatizado: a família A não lê, não cria e não altera nada da família B.
- **Headers em toda resposta** (`src/lib/seguranca.ts`, aplicados no `next.config.ts`): uma CSP em que o navegador só conversa com o próprio app — e, na família, com o Supabase do projeto, API e tempo real —, sem script de fora; `frame-ancestors 'none'`, para ninguém pôr o app dentro de um iframe; e `Referrer-Policy: same-origin`, para o endereço não vazar para outros sites.
- **CSP sem nonce, de propósito:** as páginas saem prontas do build (`cacheComponents`), e um nonce obrigaria a montar cada página a cada visita. Por isso o script inline do próprio Next passa com `'unsafe-inline'`. Um teste de tela usa o app de ponta a ponta e falha se a CSP bloquear qualquer coisa — foi ele que achou o teste de `new Function` do Zod, desligado com `jitless`.
- A versão da família não aparece em busca (`noindex`, no header e na página).
- **O webhook do Telegram** (`/api/telegram`) fica fora do login, porque quem chama é o Telegram, e barra quem não manda o segredo combinado no header (comparação em tempo constante); o erro no log nunca leva o token, que vai no endereço da API do Telegram. A chave secreta do Supabase só existe no servidor, para o bot, e um teste confere que nem ela nem o token vão parar no que o build gera.
- **Trava no build** (`scripts/verificar-build.mjs`, no fim do `npm run build` — no CI e na Vercel também): o build da demo falha se o ambiente tiver variável do Supabase, do Telegram ou de LLM, ou se qualquer arquivo gerado tiver URL de projeto Supabase ou chave. Não é cuidado à toa: com a URL e a chave no ambiente, o build da demo as colava em três arquivos que vão para o navegador, mesmo sem nunca chamá-las. No build da família, a trava procura chave secreta no que vai para o navegador. O log diz onde achou, nunca o valor.
