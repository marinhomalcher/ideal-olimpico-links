# Servidores no Cloudflare

Código dos Workers da conta marinhomalcher. A pasta começa com `_` para o GitHub Pages não publicá-la no site.

| Pasta | Endereço | Função |
|---|---|---|
| `atlas-api/` | atlas-api.marinhomalcher.workers.dev | Servidor do ATLAS (banco de questões, provas, redação, pessoas). Banco D1 `atlas-teste`, estrutura em `atlas-api/schema.sql`, migrações em `atlas-api/migrations/`. Guia de continuidade em `atlas-api/CONTINUIDADE.md`. |
| `atlas-www/` | www.atlas.provasideal.com.br | Só redireciona para atlas.provasideal.com.br. |

O Worker de homologação (`ideal-olimpico-homologacao`) foi encerrado em 11/2026 e saiu do repositório.

**22/12/2026.** O Ideal Olímpico (portal do aluno e ADM das Olimpíadas) tem servidor e banco próprios (`olimpico-api`, no repositório `ideal-olimpico`). Saíram daqui a cópia do proxy antigo (`ideal-olimpico-producao/`) e, do `atlas-api`, os módulos, as rotas e as tabelas do Olímpico (migração `0039_tira_olimpico.sql`). A única ligação que ficou é a entrada interna `PonteOlimpico` (`atlas-api/entrada.js` e `ponte-olimpico.js`): o Olímpico chama o ATLAS para atualizar a lista de alunos da Redação e ler as redações corrigidas.

Regras:

- **Nenhum segredo entra no Git.** Segredos de integração ficam só em
  Cloudflare > Workers > (worker) > Configurações > Variáveis e segredos.
- Ao mudar um Worker no painel do Cloudflare, atualize também o arquivo aqui
  (e vice-versa), para que o código do repositório seja a versão real.
- Para publicar a partir desta pasta: `npx wrangler deploy` dentro da pasta do Worker.
