# Migração do Portal Ideal Olímpico

## Nota de 22/12/2026: o Olímpico saiu do atlas-api

O Ideal Olímpico passou a ter servidor e banco próprios (`olimpico-api`, pasta `api/` do repositório `ideal-olimpico`). O `atlas-api` não atende mais `idealolimpico.com.br/api/*` nem aceita essa origem; as rotas `/api/portal/*`, `/api/adm/alunos`, `/api/adm/desempenho` e `/api/adm/olimpiadas`, os módulos do portal e as tabelas `alunos`, `desempenho_*`, `olimp_*` e `portal_*` foram retirados (migração `0039_tira_olimpico.sql`). Os segredos `PORTAL_ATLAS_SECRET`, `PORTAL_RPC_SECRET` e `PORTAL_TESTE_ALUNO` do `atlas-api` ficaram sem uso (a variável `EMAIL_ALUNOS_CLOUDFLARE` saiu do `wrangler.toml`). A única ligação que ficou é a entrada interna `PonteOlimpico` (o Olímpico chama o ATLAS; lista de alunos da Redação e redações corrigidas). Tudo o que vem abaixo é o registro das fases anteriores.

## Publicação concluída em 21/12/2026

O site `idealolimpico.com.br` é publicado pelo Worker `ideal-olimpico-site`, a partir do repositório privado `marinhomalcher/ideal-olimpico`. `atlas.provasideal.com.br` continua sendo o endereço do ATLAS. `idealolimpico.com.br/atlas` e `www.idealolimpico.com.br/atlas` respondem HTTP 410. As telas de alunos e desempenho do Portal estão em `/adm/`.

A migração 0038 subiu no D1 de produção. A API publicada é a versão `3a2c5121-a4fc-4503-ac8c-57aa8b4dc674`. O proxy olímpico usa o vínculo interno `ATLAS_API` com a API do ATLAS. O segredo `PORTAL_RPC_SECRET` da API e o `PORTAL_ATLAS_SECRET` do proxy autenticam essa conexão. A API conserva seu próprio `PORTAL_ATLAS_SECRET` para sessões existentes de alunos. Foram verificados a consulta de catálogo, a saúde do banco e a recusa de Ghost sem sessão ADM. O login Google do ADM foi mantido. A checagem de acesso com a conta real do ADM fica para a operação.

A versão implantada da API parte do ramo `codex/portal-sem-appsscript`. Leve o ramo em conta ao preparar a próxima publicação do ATLAS. O histórico abaixo descreve a fase anterior ao corte. Os arquivos antigos do GitHub Pages estão guardados na origem anterior para recuperação e já não servem o domínio olímpico pela rota pública.

## Estado local antes do corte em 21/12/2026

O repositório Git independente está em `D:/OneDrive - Grupo Educacional Ideal GEI/Ideal Olimpico/desenvolvimento/ideal-olimpico`. O README desse repositório contém o passo a passo do corte. A origem estática em produção continua como estava.

- O aluno entra por código enviado ao e-mail institucional. O Worker do Portal usa apenas `/api/portal/rpc` do `atlas-api`.
- Catálogo, alunos, sessões e pedidos ficam no D1. Comprovantes e conquistas ficam no R2. O SharePoint continua servindo arquivos de desempenho e certificados.
- O ADM mantém login Google. A nova coordenação apresenta comprovantes, aceita ou rejeita pedidos e gera CSV por competição. Ela usa a API e a sessão ADM restrita à origem olímpica.
- O modo Ghost abre a área do aluno pelo RA em leitura. A migração `0038_portal_ghost.sql` acrescenta o vínculo com a sessão ADM, preservando sessões dos alunos. A operação se encerra quando a sessão do ADM é revogada ou quando o prazo de até 30 minutos termina.
- E-mails passam por Microsoft Graph ou Cloudflare Email Service. A API usa `ATLAS_LOGIN_SECRET` no login do ATLAS, separado do segredo de integração do Portal. A configuração de produção e o corte continuam pendentes.
- O material de 2026 não foi importado. A ponte legada foi guardada em `Ideal Olimpico/material-transferido/coordenador-google-bridge`.

O código de front-end que ainda aparece no ramo de transição do ATLAS é uma cópia de trabalho da migração. A origem de desenvolvimento do Portal é o novo repositório. Os roteamentos `/api/*` e `/atlas*` continuam sob responsabilidade da API do ATLAS na troca de origem estática.

## Registro anterior à migração

# Migração do Portal de inscrições para o ATLAS — começar em dezembro/2026

Texto para abrir a conversa com o assistente quando a migração começar (decisão do Marinho em 21/11/2026).
Cole o bloco abaixo como primeira mensagem.

```
MIGRAÇÃO DO PORTAL DE INSCRIÇÕES PARA O ATLAS — começar em dezembro/2026

Contexto
- Repositório: C:\ATLAS\ATLAS (público; nada de segredo nem dado real de aluno no código).
- Leia antes de tudo: _cloudflare/atlas-api/CONTINUIDADE.md e as memórias do projeto. Fale comigo sempre em português, em respostas curtas, e só implemente depois do meu "pode fazer".
- Hoje o Portal do aluno (inscricoes/) usa como banco uma planilha do Google + Apps Script (código fora do repositório). O Worker _cloudflare/ideal-olimpico-producao repassa as chamadas do portal.js ao Apps Script. A coordenação (inscricoes/coordenador/) abre o Apps Script numa ponte em iframe e pede um segundo login Google.
- O ATLAS (Cloudflare Worker atlas-api + banco D1, telas em atlas/ e painel em adm/) já é a base do cadastro de alunos desde 21/11/2026 (PR #151): tabela alunos (schema 19, _cloudflare/atlas-api/alunos.js), tela atlas/alunos-admin.html, rotas /api/portal/aluno e /api/portal/aluno/confirmar. O Worker do portal, com o segredo PORTAL_ATLAS_SECRET, lê e grava o cadastro do aluno no ATLAS.
- O cadastro de alunos do ano novo só acontece em fevereiro/2027. Dezembro e janeiro são a janela da migração.

Objetivo
Aposentar a planilha e o Apps Script como banco do Portal. No fim: um login, um servidor (atlas-api) e um banco (D1). A coordenação vira uma aba normal do /adm/, sem segundo login.

Etapas sugeridas (confirme a ordem comigo com perguntas de marcar antes de começar; uma etapa por PR)
1. Catálogo e edições: trazer para o ATLAS as abas OLIMPIADAS, COMPETICOES, GRUPOS_PORTAL, ELEGIVEIS e CONFIGURACOES (olimpíadas, edições, fases, datas, prazo no portal, valores por grupo, quem pode se inscrever). Tela no /adm/ > Olimpíadas para cadastrar, abrir, encerrar e retirar competições. O portal passa a ler o catálogo do ATLAS.
2. Login do aluno direto no ATLAS: matrícula + código de 6 dígitos no e-mail RA@aluno.grupoideal.com.br (o ATLAS já envia esse e-mail), sessão e "acesso lembrado" de 5 dias no ATLAS. A tela "Confira seus dados" do portal grava direto no ATLAS.
3. Inscrições, pedidos e comprovantes: carrinho, pedido por competição, Pix (valores separados por competição, nunca somados), envio de comprovante, avisos ao aluno por e-mail (o ATLAS já envia como olimpiadas@grupoideal.com.br). Meu desempenho, Conquistas e Certificados já leem do ATLAS/SharePoint; conferir o que ainda passa pelo Apps Script.
4. Coordenação dentro do /adm/: conferir comprovantes, aprovar pagamento + inscrição oficial, rejeitar, CSV de inscritos, backup, solicitações cadastrais. Sem a ponte em iframe e sem segundo login.
5. Desligar o Apps Script e o Worker ideal-olimpico-producao (ou deixá-lo só como redirecionamento), apagar a planilha do fluxo, atualizar CONTINUIDADE.md.

Regras que valem sempre
- Branch claude/..., PR, todas as suítes passando (cd _cloudflare/atlas-api/testes && ./rodar.sh; no Windows: export ATLAS_TESTE_TMP=/c/tmp/atlas-testes NODE_PATH=/c/ATLAS/pw/node_modules), eu confiro, depois o merge. Mudou atlas/: python _cloudflare/atlas-api/nova-versao.py AAAAMMDDx e converter CRLF para LF.
- Mudou o banco: nova migração (a próxima é a 0020), mesmo bloco no fim de schema.sql, subir meta.schema_versao, atualizar os testes que conferem "Schema N", teste aplicando a migração sobre o schema anterior. Antes do merge de migração que altere ou apague tabela, me peça a cópia de segurança.
- Telas: sem confirm/alert/prompt, botões não mudam de lugar, até 1.920 px, prioridade no PC. Cores: vinho no BQI/ADM, azul-marinho na Redação. Excel: números centralizados, arquivos sem data no nome.
- Nenhum dado real de aluno no repositório; testes com alunos fictícios (matrícula 99999).
- A cada etapa, me apresente primeiro o desenho (telas e o que muda para o aluno e para a coordenação), com prós e contras, e espere o "pode fazer".

Comece lendo o CONTINUIDADE.md, o alunos.js, o worker do portal e o portal.js, e me traga o plano da etapa 1 com as perguntas para eu marcar.
```
