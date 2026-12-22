# Servidores no Cloudflare

Código dos Workers da conta marinhomalcher. A pasta começa com `_` para o GitHub Pages não publicá-la no site.

| Pasta | Endereço | Função |
|---|---|---|
| `atlas-api/` | atlas-api.marinhomalcher.workers.dev | Servidor do ATLAS (banco de questões, provas, redação, desempenho, pessoas). Banco D1 `atlas-teste`, estrutura em `atlas-api/schema.sql`, migrações em `atlas-api/migrations/`. Guia de continuidade em `atlas-api/CONTINUIDADE.md`. |
| `ideal-olimpico-producao/` | ideal-olimpico-producao.marinhomalcher.workers.dev/api | Área do aluno (Portal de inscrições). **Cópia só para os testes**: o Worker no ar é publicado pelo repositório Ideal Olímpico (pasta `worker/`); não publicar daqui. Encaminha as operações à API do ATLAS. |

O Worker de homologação (`ideal-olimpico-homologacao`) foi encerrado em 11/2026 e saiu do repositório.

Regras:

- **Nenhum segredo entra no Git.** Segredos de integração ficam só em
  Cloudflare > Workers > (worker) > Configurações > Variáveis e segredos.
- Ao mudar um Worker no painel do Cloudflare, atualize também o arquivo aqui
  (e vice-versa), para que o código do repositório seja a versão real.
- Para publicar a partir desta pasta: `npx wrangler deploy` dentro da pasta do Worker.
