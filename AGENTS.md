<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Gerenciador de Despesas — regras de trabalho (para qualquer agente de IA)

App de gastos de uma família e projeto de portfólio. O roteiro por etapas e as decisões ficam fora deste repositório, num cofre do Obsidian privado: o dono diz onde, no começo da sessão (o caminho nunca vai para este repositório, que é público).

## Ao começar uma sessão

1. `git pull` aqui e no cofre; `npm install` aqui.
2. Leia este arquivo, o README e, no cofre, o roteiro ("Etapas do Desenvolvimento.md") e a nota principal ("Gerenciador de Despesas.md"). A próxima etapa é a primeira sem `[x]`; as "Notas da etapa" das anteriores dizem o que ficou pendente.

## Jeito de trabalhar

- Responda em português do Brasil, curto e direto.
- Uma etapa do roteiro por vez. Ao terminar: testes verdes, commit, push, e pare.
- Antes de programar uma etapa que tenha decisão em aberto, apresente o plano e espere a resposta.

## Duas versões do mesmo código (`NEXT_PUBLIC_MODO`)

- **família:** Supabase, dados reais, privada.
- **demo:** pública, sem backend, dados fictícios no navegador.
- As telas só falam com a interface `Repositorio` (`src/lib/dados/`).
- Toda funcionalidade nova entra nos dois repositórios, com casos na suíte de contrato (`tests/contrato`).

## Regras de código

- Regras em funções puras em `src/lib`, com teste.
- Totais sempre do `src/lib/resumo.ts`.
- Dinheiro em centavos (inteiro).
- O dia do lançamento é `date`, sem fuso (America/Sao_Paulo).

## Banco

- Só por migração (`supabase/migrations`).
- RLS por família, FKs compostas `(id, familia_id)` e privilégios de coluna.
- Funções no schema `privado`, com `search_path` vazio.
- Testes de RLS no Postgres em memória (`tests/banco`). O contrato no Supabase local e o modo família rodam no CI.

## Demo

- Se o que ela guarda mudar, suba o `VERSAO_DEMO` (`src/lib/dados/estado-demo.ts`).
- A família de exemplo (`src/lib/dados/exemplo.ts`) usa uma semente por mês: cada mês sai igual em qualquer dia.

## Antes de cada commit

Rode, nesta ordem, e só siga com tudo verde:

```bash
npx tsc --noEmit
npm run lint        # zero avisos
npm test
npm run build
npx playwright test
```

Se faltar o navegador: `npx playwright install chromium`.

- O aceite da etapa vira teste.
- Plante um defeito de propósito, confira que o teste certo falha e desfaça.

## Telas

- Tela nova ou mudada: tire prints com o Playwright (Pixel 7, tema claro e escuro, relógio parado) e olhe antes de dar por pronto.
- Os prints do README saem só da demo (`npm run prints`).

## README

- Cada funcionalidade ganha uma seção com o aceite.
- Atualize o status e a estrutura.

## Commits

- Em português, com prefixo (`feat:`, `fix:`, `docs:`), sem `Co-Authored-By`.
- Confira que `git config user.email` termina em `@users.noreply.github.com`.
- Depois do push, acompanhe o CI (`gh run watch`, se o `gh` estiver instalado).

## Migração em produção

Projeto "Gerenciador de Despesas" no Supabase, em São Paulo.

- Só depois do CI verde e com a confirmação do dono.
- Aplique o mesmo arquivo do repositório e confira que a versão em `supabase_migrations.schema_migrations` é a do arquivo.
- Rode os advisors de segurança e de desempenho. Hoje eles mostram só a proteção de senha vazada (é do plano Pro) e índices sem uso.

## Segurança (o repositório é público)

- Nunca commitar `.env`, chave, senha, e-mail ou dado real.
- A chave secreta do Supabase nunca vai em variável `NEXT_PUBLIC_`.
- O endereço da versão da família não vai para lugar público nenhum (nem README, nem commit).
- Cartão e conta: só apelido, nunca número.
- Chave ou token: diga onde colocar (`.env.local` ou variáveis da Vercel), e o dono coloca. Nunca peça para colar no chat.

## Fim de cada etapa: atualizar o roteiro

O cofre é um repositório Git com um `AGENTS.md` e um `CLAUDE.md` próprios — o fluxo de sincronização (`git status`, `git pull --rebase`, `add`, `commit` em português, `push`) está no `CLAUDE.md` de lá. Siga esse fluxo e leia cada nota antes de editar.

- **Roteiro** ("Etapas do Desenvolvimento.md"): marque os `[x]` e escreva a seção `### Notas da etapa` (decisões, desvios, testes, produção).
- **Nota principal** ("Gerenciador de Despesas.md"): funcionalidades, decisões e uma linha em "Progresso cronológico".
- **Nota do dia** em `Diario/AAAA-MM-DD.md`, no modelo das anteriores.
