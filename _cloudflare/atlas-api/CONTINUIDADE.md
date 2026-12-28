# ATLAS — continuidade (para o assistente que pegar o trabalho)

**Atualização de 22/12/2026.** O Ideal Olímpico saiu do `atlas-api`: portal do aluno, alunos, "Meu desempenho", olimpíadas, pedidos e certificados agora são do servidor próprio dele (`olimpico-api`, repositório `ideal-olimpico`). Aqui não existem mais os módulos `alunos.js`, `desempenho.js`, `gabarito.js`, `certificados.js`, `olimpiadas.js` e `portal-*.js`, as rotas `/api/portal/*`, `/api/adm/alunos`, `/api/adm/desempenho` e `/api/adm/olimpiadas`, as telas `alunos-admin.html` e `desempenho-admin.html` nem as tabelas `alunos`, `desempenho_*`, `olimp_*` e `portal_*` (migração 0039, **schema 39**). A única origem aceita é `https://atlas.provasideal.com.br`. O que ficou: a entrada interna `PonteOlimpico` (`entrada.js`, `ponte-olimpico.js`), o redirecionamento de `atlas.provasideal.com.br/alunos-admin.html` e `/desempenho-admin.html` para `https://idealolimpico.com.br/adm/` e o teste de conexão do SharePoint em Administração. Onde o texto abaixo citar essas peças, as suítes `teste-alunos`, `teste-desempenho*`, `teste-cartao`, `teste-olimpiadas`, `teste-portal-*` e `teste-certificados`, ou o endereço `idealolimpico.com.br/atlas`, leia como histórico.

**Atualização de 21/12/2026.** O Portal Olímpico saiu deste repositório; o histórico dessa saída está no histórico do git (arquivo `MIGRACAO-PORTAL.md`, retirado em 25/12/2026). As notas datadas abaixo registram o histórico.

Atualizado em **30/11/2026**, depois do PR #197 (Claude). Responsável: **Marinho (João Marinho Malcher), Grupo Ideal**. O ADM é só ele.

Estado no ar em 30/11/2026:
- site na versão `20261130i`;
- API com `schema 24`;
- **52 suítes** passando (`testes/rodar.sh`);
- banco de questões zerado em 29/11 e sendo abastecido pelas provas antigas (103 questões até agora).

O que mudou de 15/11 a 28/11 está resumido na seção **5.1**. As decisões e sugestões do Marinho ficam fora do repositório, em `C:\ATLAS\SUGESTOES_VISUAL_ATLAS.md` e `C:\ATLAS\PONTAS_SOLTAS.md`.

Leia isto inteiro antes de mexer. Converse com o Marinho **sempre em português**, passo a passo, em linguagem simples e com **link direto**. Explique os termos técnicos: "branch" é o ramo separado do código, "PR" é o pedido de junção e "merge" é juntar à versão oficial. Ele gosta de **respostas curtas**.

## 1. O que é e onde está

ATLAS = banco de questões (BQI) do Grupo Ideal + módulo de **Redação** (correção das redações das turmas).
- **BQI:** o Professor cadastra a questão, o Supervisor da disciplina analisa, e a questão aprovada vai para as seleções de provas.
- **Redação:** o digitalizador envia o PDF da turma, a professora corrige na tela e as notas ficam guardadas.

| Peça | Onde |
|---|---|
| Telas | https://idealolimpico.com.br/atlas/ (GitHub Pages; pasta `atlas/`) |
| Servidor | Cloudflare Worker `atlas-api` (`worker.js`, `redacao-*.js`, `pessoas.js`), publicado sozinho a cada merge na `main` |
| Banco | Cloudflare D1 `atlas-teste` (será o oficial). **Schema v25** |
| Arquivos | R2 `atlas-imagens`: `img/` (imagens das questões), `redacao/` (PDFs originais, privados), `backups/` (cópia diária do D1 às 3h17 de Brasília, guarda 5 desde 28/12/2026; a manual anda em etapas com barra de progresso, `copia-seguranca.js`, e usa `copia-andamento/` enquanto roda) |
| E-mails | Microsoft Graph e Cloudflare Email Service, conforme o remetente |
| Portal de inscrições | mesmo repositório (`index.html`, `inscricoes/`; a homologação `teste-inscricoes/` foi apagada em 28/11/2026) — **NÃO MEXER** (exceção futura: só o "MEU DESEMPENHO", §7) |

O repositório é **público**: nada de segredo no código, **nenhuma planilha nem PDF real de aluno**. PDFs e planilhas reais só podem ser usados localmente, fora do repositório, e apagados depois.

## 2. Como entregar uma mudança

0. **Nada é implementado nem publicado sem autorização do Marinho.**
   - Antes, apresente as opções com prós e contras, de preferência como **perguntas de marcar**, com a recomendada primeiro e marcada "(Recomendado)".
   - Espere o "pode fazer" (ou "faça", "bora", "pode").
   - Se ele pedir para **ver antes** ("me mostre uns PNGs"), gere imagens da tela real com a mudança desenhada por cima, usando folha ou dados fictícios.
1. **Só um assistente por vez** (Claude ou ChatGPT/Codex).
   - Puxe a `main` atualizada e confira se há PR aberto de outro assistente. Não mexa nos mesmos arquivos.
   - Branches: Claude usa `claude/...` e o Codex usa `codex/...`.
   - Se houver conflito, atualize a branch a partir da `main` e rode os testes de novo. Nunca force.
2. **Fluxo:** branch nova a partir da `main` → commit → PR → testes passando (local e GitHub Actions) → **o próprio assistente faz o merge** (autorizado em 13/11/2026) → confere que está no ar → conta ao Marinho, passo a passo.
3. **Mudou algo em `atlas/`:** rode `python3 _cloudflare/atlas-api/nova-versao.py AAAAMMDDx` (nova letra a cada entrega no dia). As páginas abertas se recarregam sozinhas.
4. **Mudou o banco:**
   - crie `migrations/00NN_*.sql`; a última é a **0025**, então a próxima é a 0026;
   - acrescente o mesmo bloco no fim de `schema.sql` (`-- ---------- vN ----------`);
   - suba `meta.schema_versao`;
   - atualize as verificações "Schema N" em `teste-adm`, `teste-adm-hub`, `teste-alunos`, `teste-avaliacao-professor`, `teste-desempenho`, `teste-login`, `teste-provas`, `teste-selecoes`, `teste-redacao-cadastros`, `teste-redacao-encerrar-ano` e `teste-redacao-lotes`;
   - crie um teste que aplique a migração sobre o schema anterior (ex.: `teste-avaliacao-professor`, migrações 0023, 0024 e 0025).

   **Aplicação:** o SQL entra sozinho no merge. O comando de implantação na Cloudflare é `npx wrangler d1 migrations apply atlas-teste --remote && npx wrangler deploy`. Se a migração falhar, nada é publicado.

   **Cuidados:**
   - nunca edite uma migração já mergeada;
   - prefira acrescentar coluna ou tabela.

   **Antes de juntar:** antes do merge de qualquer migração que altere ou apague tabela, peça ao Marinho para fazer uma cópia: área do ADM → **Cópias de segurança** → **"Fazer cópia agora"**. Junte só depois de **"cópia feita"** (ou de um print mostrando a "Última cópia" com o horário daquele momento).
5. **Depois do merge:**
   - confira a versão em `https://idealolimpico.com.br/atlas/versao.json`;
   - confira o schema em `/api/saude` (com o cabeçalho `Origin: https://idealolimpico.com.br`).
6. **Este arquivo (`CONTINUIDADE.md`) só é atualizado quando o Marinho pedir** (regra de 15/11/2026: atualizar a cada entrega gastava muito).

## 3. Testes

`_cloudflare/atlas-api/testes/`, com **26 suítes**:
- **Como funcionam:** SQLite real (`node:sqlite`) no lugar do D1. R2 falso que recusa fluxo sem tamanho como a Cloudflare (`r2-cloudflare.mjs`, `r2Rigoroso`). Playwright com Chromium nas telas. Nenhum e-mail real sai.
- **Folha de redação:** a folha de teste é **fictícia**, desenhada por `folha-ficticia.mjs` (`FOLHA_JS`, `pdfDeJpegs`).
- **Falhas:** quando uma suíte falha, `rodar.sh` mostra 60 linhas do erro. O GitHub Actions roda tudo em Linux em cada PR.

```
cd _cloudflare/atlas-api/testes && ./rodar.sh            # todas
./rodar.sh selecoes redacao-correcao                     # só algumas
```

**Ambiente:**
- Node 22 ou mais novo.
- Playwright **fora do repositório** (`npm install --prefix /tmp/pw playwright`; `export NODE_PATH=/tmp/pw/node_modules`).
- `preparar.sh` baixa KaTeX, ExcelJS e pdf.js para `/tmp/atlas-testes`.

**Datas:**
- as regras de férias usam a data fixa 13/11/2026 (`ATLAS_HOJE_TESTE`);
- relatórios, seleções e cópias usam o ano e o mês atuais (constante `ANO`).

## 4. Regras do Marinho (valem sempre)

- **Acesso:**
  - só e-mail `@grupoideal.com.br`, sem exceção;
  - o ADM entra com Google (`ADMIN_EMAIL`);
  - os demais entram com código de 6 dígitos;
  - o **digitalizador entra pelo cartão "Redação" → "Entrar na Redação"**.
- **Telas:**
  - sem `confirm()`, `alert()` nem `prompt()`;
  - **botões não podem mudar de lugar** quando se clica (larguras fixas, linha própria);
  - todas as páginas usam **até 1.920 px de largura**, com o topo alinhado ao conteúdo;
  - a prioridade é o **PC**; no celular, só não pode quebrar;
  - manter as cores do ATLAS: vinho no BQI e no ADM, azul-marinho na Redação.
- **Excel:** números centralizados; arquivos revisados mantêm o mesmo nome.
- **O banco está em TESTE.** **Zerado em 29/11/2026** (o Marinho antecipou): saíram as questões, os grupos, as provas, as seleções, a Redação e os 1.976 alunos, e o Marinho apagou à mão os arquivos do R2 para não ficar imagem órfã. Ficaram usuários, `meta`, `d1_migrations` e `backups/`. Desde 30/11 o banco só tem o que entrou pelo lote das provas antigas.
- **BQI:**
  - o Supervisor edita texto, tags, assunto, subtema e Bloom;
  - a dificuldade é da escola (só se preenche quando vazia);
  - só o ADM desfaz descarte (30 dias), faz consertos e **edita questão em qualquer situação** (desde 28/11: "Salvar sem mudar a situação" ou "Salvar e aprovar");
  - o Supervisor vê o autor pelo **código P-xxxx** (HMAC com `SUPERVISOR_CODIGO_SECRET`), nunca pelo nome; nomes só para o ADM.
- **Férias:**
  - professor, supervisor e classificador: julho e de 22/12 a 04/01 (voltam em **05/01**, regra de 09/12/2026; antes 15/12 a 09/01, PR #133);
  - digitador e digitalizador: só julho;
  - ADM: entra sempre.
- **Redação:**
  - o **EF1 está fora** (decisão de 15/11);
  - segmentos: EF2 e EM;
  - unidades: BC (Batista Campos), AM (Augusto Montenegro) e CN (Cidade Nova).

## 5. Funcionalidades prontas

### BQI (questões)
- **Professor:**
  - questão única ou grupo/testlet;
  - editor com imagens (R2) e LaTeX;
  - vários textos de apoio, fonte por alternativa e formato na prova;
  - colar alternativas;
  - aviso de repetida;
  - Meu resumo;
  - cartão "Força-tarefa" (classificador → `classificar.html`).
- **Supervisor:**
  - fila com os selos "possível repetida", "CLASSIFICAR" e "pronta para aprovar";
  - decisões, edição, conserto e "Devolver ao ADM";
  - "Aviso da importação" (o que o ATLAS encontrou de estranho ao ler a prova) e a caixa "Primeira conferência" (quem conferiu e o que achou).
- **Importar provas antigas do Word** (`atlas/admin-enviar-lote.html`, só ADM, 29 e 30/11/2026):
  - o `.docx` é lido pelo `gerar_lote.py` (pasta do Marinho, fora do repositório) e vira um `.lote.json`; o padrão do Word está em `PADRAO_PROVA_WORD.md` e na skill `importar-prova`;
  - gabarito pelo grifo amarelo, "Questão N" como marca, "TEXTO PARA AS QUESTÕES X E Y" vira grupo/testlet, referências no padrão ENEM;
  - equação (MathType) sempre vai para a lista de inserção manual;
  - o ADM vê questão por questão e usa Aprovar, Aprovar com ressalva, Editar (mesmo editor do professor, com "+ Adicionar outro texto") ou Reprovar;
  - repetidas são detectadas antes e ficam escondidas, só no contador;
  - o que o ATLAS estranhou vira **aviso**, que segue para o supervisor decidir — o Marinho não decide conteúdo.
- **Primeira conferência pelo professor** (30/11/2026, PRs #196 e #197; tabela `conferencias`, schema 24):
  - vale **só para questão sem classificação** (lote de provas antigas ou digitador); a escrita pelo professor continua indo direto ao supervisor;
  - o ADM distribui em `atlas/admin-conferir.html`, **em roda** (um para cada professor e recomeça), sem prazo, nunca para quem escreveu a questão; o giro fica em `meta.giro_conferencia_<disciplina>`;
  - o professor usa `atlas/professor-conferir.html`: está certa · corrigir e mandar · tem problema · pedir para descartar (com motivo). **Ele nunca descarta**: quem decide é o supervisor;
  - enquanto está com o professor, a questão não aparece na fila do supervisor;
  - disciplina sem professor (hoje Sociologia) vai direto ao supervisor;
  - professor desativado, virado digitador ou mudado de disciplina devolve sozinho o que não conferiu; é só distribuir de novo;
  - **não há aviso nem e-mail** para os professores (decisão de 30/11).
- **Seleções para provas (`supervisor-selecoes.html`, PR #111), em três colunas com a questão exatamente no centro da tela.** Na edição, o menu lateral some e aparece "← Voltar às seleções".
  - **Centro:**
    - ⏮ ← "Questão N de M" → ⏭;
    - teclado: ← → e **A** (adiciona ou remove);
    - "+ Adicionar questão" (vira "Remover da prova"; no grupo, "Adicionar o grupo (N questões)");
    - a questão inteira (`/api/itens/:codigo`) e, embaixo, "Resposta e resolução".
  - **Esquerda (a prova):**
    - série, tipo e título;
    - total, **Ver escolhidas** (janela com ↑ ↓ e Retirar) e **Finalizar prova** (envia ao ADM);
    - termômetro de dificuldade: Fácil = 1, Média = 2, Difícil = 3, pela média;
    - barras do gabarito A–E (aviso se uma letra tiver 40% ou mais, com 5 ou mais questões);
    - assuntos cobertos e níveis de Bloom;
    - "Excluir esta seleção".
  - **Direita:**
    - filtros (busca, assunto, dificuldade, origem, Bloom);
    - dados da questão: código, autor, classificação, tags clicáveis, histórico de uso e espaço reservado para o "% de acerto dos alunos".
- **ADM → Questões (`admin-questoes.html`, PR #112):** duas abas.
  - **Navegar**, com três colunas e a questão no centro. O menu do ADM vira uma faixa no topo.
    - **Direita, filtros:** disciplina, professor, situação (começa em Aprovadas; tem Em análise, Aguardando ajuste, Descartadas e Todas), etapa, assunto, dificuldade, origem, Bloom e busca. Código completo na busca acha a questão em qualquer situação.
    - **Esquerda:** dados da questão, uso nas provas, versões, histórico e consertos.
    - **Centro:** setas e teclado; botão **Editar questão** (só aprovadas; vira "Fazer o conserto" quando há pedido); a questão vira o formulário de correção já existente.
    - **Rota:** `GET /api/adm/banco` (só o ADM) é **paginada** desde 04/12/2026 (meta: 40 mil questões): 50 por página (`pagina=N`), com `total`, `paginas`, `resumo` (situação, dificuldade e assuntos contados no banco, da lista inteira), `usos` só das questões da página, `disciplinas`, `professores` e `assuntos`. `so_pagina=1` pula resumo e listas de filtro (usado ao virar de página). A tela troca o seletor "Questão N" por um campo numérico e busca a página certa sozinha. **Desde 05/12/2026 a disciplina deixou de ser obrigatória** (regra de 28/11 desfeita a pedido do Marinho): a tela abre na questão 1 de todo o banco (padrão: situação "Aprovadas"); professor, assunto e subtema continuam desligados até escolher a disciplina. Pontos que ainda dependem do tamanho do banco: a busca por texto (`LIKE` no JSON) e os filtros de assunto/subtema (`json_extract`); com dezenas de milhares de questões, indexar.
  - **Pendências:** sem disciplina, consertos e imagens antigas, com a contagem na aba.
- **ADM (outras páginas):**
  - Enviar questões ("Acervo Ideal", código provisório X);
  - Relatório de produção (+ Excel);
  - Seleções recebidas;
  - Questões retiradas (`admin.html?secao=retiradas`);
  - Cópias de segurança (`admin.html?secao=copias`).
- **Menu do ADM**, igual em todas as `admin*.html`: Cadastros e funções, Alunos, Redação, Questões, Enviar questões, Relatório de produção, Seleções recebidas, Questões retiradas, Cópias de segurança.

### Cadastros e funções (`admin.html`, schema v15, PR #107)
- **Cadastro único de pessoas** (`pessoas.js`):
  - `GET/POST /api/adm/pessoas`, `PUT /api/adm/pessoas/:id`;
  - uma pessoa pode acumular funções: **Banco de questões** (professor da disciplina, que pode ser supervisor ou classificador, ou digitador), **Professor de redação** (turmas), **Digitalizador** (unidades) e **Coordenador** (unidade/segmento/série; por enquanto só vai receber o Excel das notas).
- **Lista:**
  - busca por nome (ignora acentos e filtra enquanto digita);
  - filtros por função e disciplina;
  - selos de cada função.
- **Banco:** `redacao_equipe` ganhou os campos `professor` e `digitalizador` (0/1); há a tabela `coordenadores`. Quem sai do banco ou muda de disciplina deixa de ser supervisor.
- **Pessoas pela planilha** (`pessoas-planilha.js`, 20/11/2026): o quadro "Pessoas pela planilha" em `admin.html` baixa um .xlsx com todas as pessoas atuais (abas PESSOAS, LISTAS e INSTRUÇÕES, montado no navegador com ExcelJS) e recebe a planilha editada: `POST /api/adm/pessoas/previa` só confere (erros por linha, novos/atualizados/iguais, supervisores) e `POST /api/adm/pessoas/importar` grava pelo mesmo `salvarPessoa` da tela e define os supervisores (um por disciplina). A pessoa é reconhecida pelo e-mail; quem não está na planilha não é apagado (ATIVO = NÃO para desligar). Serve também de backup e de recadastro depois de zerar o banco. Teste: `teste-pessoas-planilha.mjs`.

### Alunos (`alunos-admin.html`)
- Importação da planilha `NOME COMPLETO, RA, FILIAL, SÉRIE, CODTURMA, SEGMENTO`, com prévia. Linhas do EF1 são ignoradas (`ignorados_ef1`).
- Consulta em cascata Unidade → Segmento → Série → Turma (`?turma=ID` já preenche).

### Redação
1. **ADM → Redação (`redacao-admin.html`)**, em abas:
   - **Lotes** (link para `redacao-lotes-admin.html`);
   - **Turmas**: filtros por unidade e segmento, lembrados no navegador;
   - **Equipe**: "Mapa da equipe" por unidade, com digitalizadores, coordenadores por série e professor por turma (mostra só o código da turma). Para editar, vai a "Cadastros e funções".
2. **Envio (digitalizador, `redacao.html`):**
   - escolhe bimestre → unidade → segmento → série → turma;
   - o navegador lê o RA de cada folha (Code 128) e mostra um relatório **antes** do envio;
   - a conferência é feita por `POST /api/redacao/lotes/conferir`;
   - **bloqueia** se mais da metade das folhas for de outra turma ou unidade;
   - o upload usa `FixedLengthStream` (o R2 exige tamanho conhecido); limite de 50 MB; um lote ativo por ano/bimestre/turma; o digitalizador pode cancelar em até 2 h;
   - depois do upload, envia o índice das páginas.
3. **Alinhamento (`atlas/atlas-alinhamento.js`):**
   - acha os 4 marcadores em "L" (canal vermelho, abertura 3×3 contra traços finos);
   - ajusta giro, escala e deslocamento sem deformar;
   - detecta folha de cabeça para baixo pela tinta do cabeçalho;
   - tem decodificador próprio de Code 128 para o RA;
   - usa pdf.js 4.10.38 (jsDelivr), conferido por SHA-384 antes de carregar.
   - **Validado com PDF real escaneado da turma ITAIME:** 168/168 RAs certos, todos da turma da planilha. O PDF real não está no repositório.
4. **Índice por página (schema v12, `redacao_paginas`):** o servidor decide a situação de cada página: aluno, avulsa, dúvida ou descartada.
   - **"Folhas e dúvidas" (ADM):** atribuir, descartar ou devolver; "Ver folha"; "Refazer leitura" (bloqueado quando já há correção); botão "Corrigir" nas páginas identificadas; condenadas aparecem primeiro.
5. **Correção (professora, `redacao-corrigir.html?lote=ID`, schema v13 + v16):**
   - **Rotas** (`redacao-correcao.js`):
     - `GET /api/redacao/correcao/turmas`;
     - `GET …/lotes/:id`;
     - `GET …/lotes/:id/pdf`;
     - `POST …/lotes/:id/paginas/:n`.
   - **Folha:**
     - aparece **já alinhada**, com Página inteira, zoom e ajuste −0,25°/+0,25°/Auto;
     - **marca-texto amarelo** em faixas retas (Marca-texto, Borracha, Desfazer), sem comentário em cada destaque.
   - **Notas:**
     - **por botões** (0/40/80/120/160/200; a C2 não tem o 0): clicar marca, clicar de novo desmarca, clicar em outro troca;
     - total recalculado no servidor (`conferirNota`);
     - zerar a redação inteira (11 motivos);
     - C5 = 0 exige motivo.
   - **Outros:** observação opcional; condenar página (motivos; ela vai ao ADM); cronômetro sem pausa (guarda o tempo da 1ª correção); lista do lote; revisão.
   - **Destaques:**
     - ficam em `redacao_correcoes.marcacoes`, como JSON `[{x,y,w,h}]` em frações da folha alinhada;
     - revisão sem o campo mantém os destaques; lista vazia apaga;
     - **o PDF original nunca é alterado**.
   - **Minhas turmas (`redacao.html`):**
     - a professora vê os lotes com progresso e Corrigir/Continuar/Revisar;
     - quem tem as duas funções vê as duas áreas (`funcoes`);
     - botão "← Voltar ao início".
   - **Teste real:** o Marinho corrigiu a turma ITAIME inteira em produção; as 8 páginas foram identificadas certas.
6. **Backup diário:** inclui `redacao_paginas`, `redacao_correcoes` e `coordenadores`. As cópias guardam os metadados, não os PDFs.

### 5.1 Novidades de 16/11 a 28/11/2026
- **Fluxo de preparo** (schema 47, 28/12/2026): aba em Avaliações bimestrais (`atlas/atlas-fluxo.js`), com as datas de `provas` e os feriados de `dias_nao_uteis`. Os dias de cada etapa ficam em `provas.fluxo` (`fluxo.js`; a conta é a mesma na tela e no servidor, e `teste-fluxo.mjs` compara as duas). O prazo dos professores na aprovação sai do fluxo; se o envio atrasar, valem os dias úteis da etapa contados do envio. 2ª chamada não passa pelos professores.
- **Militar e EF2 ficam fora do ATLAS por enquanto** (28/12/2026, decisão do Marinho): a migração 0048 tirou as provas só do Militar e deixou as semanais só com o MED. Não cadastrar provas deles até ele pedir. As telas continuam aceitando MIL. As discursivas do ITA/IME também são feitas fora.
- **O ATLAS começa em 2027** (migração 0047, só dados, 28/12/2026, pedido do Marinho): apaga provas, seleções, avaliações e conteúdos marcados de 2026 e cria as 38 provas do 1º bimestre de 2027 (2.052 questões; 1ª e 2ª séries) com as datas e quantidades dos calendários. As questões, a catalogação e os eventos ficam. As telas não oferecem 2026 (`?ano=2026` em Avaliações e Relatório ainda mostra, para manutenção e testes). Com mais de 12 provas no bimestre, a lista ganha filtro por série e turma.
- **Tipos de prova e quantidades** (schema 46, 27/12/2026): `provas` ganhou `formato` ('' simulado, SEMANAL, PROPRIA), `nome_prova`, `chamada`, `tambem` (outras turmas da mesma prova) e `travada`. ENEM travado = 45 por área, dividido pelo ADM nos botões "Mudar quantidades"; particular travado = quantidades do calendário. O nome da prova sai de `nomeProva` (`prova-word.js`). **Regra única (28/12/2026):** usou uma vez, não usa mais, em qualquer prova, série, turma ou ano, inclusive nos particulares (`SQL_ITEM_BLOQUEADO`). A questão fica presa desde que o professor revisor finaliza a seleção e volta quando sai dela, quando a seleção é devolvida ou a prova é excluída; rascunho não prende. O "Reaproveitar seleção" saiu. As Avaliações começam em 2027; 2026 só aparece enquanto houver prova dele. A turma REG aparece como **VEST** (`nomeTurma`); no banco continua REG.
- **Diagramador** (schema 21, PR #155): provas do bimestre em Avaliações (`admin-avaliacoes.html`, `provas.js`); quando todas as disciplinas finalizam, o Word vai por e-mail ao Diagramador (sem login). "Colaborador" é o antigo digitador.
- **Marca e visual:** logomarca do ATLAS em todas as páginas (`atlas-marca.css`); visual novo por função em `atlas-visual.css` (`body.vn` + `vn-professor`, `vn-supervisor`, `vn-adm`); painel do ADM com cartões coloridos (`adm/adm.css`).
- **Professor:** tela "Inserir questão" refeita (seções coloridas); sem versos e sem "Formato na prova"; referência escondida; aviso de **alternativas idênticas** (no navegador e no servidor); tags sem acento.
- **Supervisor:** quadro de dados resumido; "Minhas provas" (era "Seleções para provas") e "+ Nova prova".
- **Aprovação das provas pelos professores — etapa A** (schema 22, PR #164): `professor_series`, colunas de fase em `selecoes`, `dias_nao_uteis` (calendário de Belém; tela `admin-calendario.html`), tabelas `avaliacao_*` ainda sem uso. Desenho completo em `C:\ATLAS\DESENHO_APROVACAO_PROVAS.md`. Etapas B a D: ver §6.
- **ADM (PRs #166 a #175):** visual novo nas páginas internas; Enviar questões com o layout do Professor; "Relatório de produtividade"; coluna **SÉRIES** na planilha de pessoas; Questões com filtros em cascata (disciplina obrigatória → assunto → subtema) e no layout do Supervisor; **Excluir questão** (bloqueia se em uso; questão de grupo só com "Excluir o grupo inteiro"), **Excluir prova** até ir ao Diagramador (apaga as seleções e avisa o supervisor); "Seleções recebidas" aposentada (a tela de uma seleção continua, aberta por Avaliações).

## 6. Próximos passos (confirmar a ordem com o Marinho antes)

0. **Aprovação das provas pelos professores, etapas B a D** (desenho em `C:\ATLAS\DESENHO_APROVACAO_PROVAS.md`): B = tela do professor com imagens e marca-d'água + e-mail de aviso (**fazer com o Fable**, segurança); C = painel do supervisor, tréplica e botão verde ao diagramador; D = rotina de hora em hora (aceite automático, liberação por prazo, lembretes, relatórios).

1. **Espelho do aluno + integração com o portal de inscrições:** o Marinho disse em 15/11 que esta será a **próxima implementação**.
   - **Formato decidido:** cada página vira um **PNG** já alinhado, com os destaques amarelos, as notas C1–C5 e as observações. O PDF original fica intacto.
   - Mockup aprovado: espelho com a folha à esquerda e, à direita, a nota final, as competências com barras e as observações.
   - Decisões sobre a integração: §7.
2. **Mapa da turma + "Concluir turma" + Excel por e-mail** (combinado, ainda não feito):
   - **Mapa da turma:** aba dentro da tela de correção e botão em Minhas turmas, com linha de médias, cores nas notas e filtro de situação. **Sem mapa no ADM.**
   - **"Editar"** no mapa volta para a redação.
   - **"Concluir turma"** envia o Excel (formato da planilha de alunos + notas) aos coordenadores (por unidade/série; cada um só os seus alunos), ao ADM e à professora.
   - Se a nota mudar depois, o Excel corrigido é reenviado.
3. **Bloco B da correção:**
   - avulsa: a professora escolhe o aluno entre os não identificados;
   - "não fez a prova";
   - condenar o lote inteiro;
   - relatório de tempo no ADM (por professor: turmas, tempo total e média).
4. **BQI:**
   - **abastecer o banco com as provas antigas** (em andamento desde 29/11): 1MED e 1REG já entraram (103 questões, distribuídas aos professores em 30/11); seguir prova a prova com a skill `importar-prova`;
   - as questões que precisam de MathType ficam numa lista para o Marinho inserir à mão;
   - piloto de Matemática (ainda não começou).
   - **Ideias:** `api.idealolimpico.com.br`; organização GitHub; BQI etapa 2 (resultados por planilha, taxa de acerto, que vai preencher o "% de acerto" já reservado nas telas).
5. **"Ver como supervisor"** (pedido de 28/11, ainda não feito): o ADM entra como supervisor, professor ou Redação de qualquer área, **só leitura**, sem precisar se cadastrar na disciplina. É mexida em segurança: **fazer com o Fable**.
6. **Diagramador, 2ª entrega:** PDF para os professores + gabarito (a 1ª, o Word do bimestre por e-mail, foi publicada em 24/11, PR #155).
7. **Auditoria final** (o Marinho dispara, numa conversa nova): segurança com o Fable; limpeza com a lista `C:\ATLAS\PONTAS_SOLTAS.md`.

## 7. Histórico da integração com o portal de inscrições — decisões de 15/11/2026

- O aluno entra no portal (`inscricoes/`) com **matrícula de 5 dígitos (= RA do ATLAS) + data de nascimento**. O servidor `ideal-olimpico-producao` repassa ao Google Apps Script (código fora do repositório).
- Decidido:
  - integrar só **depois que houver notas**;
  - o **servidor do portal** confirma a sessão do aluno e pede ao ATLAS as notas daquela matrícula, com um segredo entre servidores guardado só na Cloudflare (o ATLAS **nunca** aceita uma matrícula vinda do navegador);
  - a planilha importada no ATLAS é a lista oficial;
  - "NÃO MEXER no portal" fica liberado **só para o "MEU DESEMPENHO"**, com autorização e teste (a homologação `teste-inscricoes/` foi encerrada; testar com a matrícula fictícia 00000).
- A decidir na época: reforço do login do portal (matrícula + nascimento é fraco para notas de menores); LGPD e retenção das notas e dos espelhos entre anos.
- **Gabarito por cima do cartão-resposta (21/11/2026, v20).** O aluno abre o cartão dele no visor do "Meu desempenho" e vê o gabarito oficial desenhado por cima (verde onde acertou, vermelho com X onde errou mais o anel verde na certa, âmbar na certa quando deixou em branco, roxo nas anuladas), com um botão "Gabarito" que liga e desliga e o resumo (acertos, erros, em branco, anuladas) no cabeçalho. Peças:
  - `atlas/atlas-cartao.js`: acha a grade das bolhas na página digitalizada pelos retângulos de registro (deitados em cima e embaixo de cada bloco → coluna da alternativa; em pé nas laterais → linha da questão; o cruzamento dos centroides é o centro da bolha) e pelos quatro ArUco. Três fontes de grade e fica a que encosta melhor nas marcas da página: as próprias marcas (quando vieram todas), um modelo calibrado na melhor página do lote posto pelos ArUco (homografia) e encaixado nas marcas, ou o modelo encostado pelo retângulo das marcas quando faltam ArUco. Cartão da escola: 6 blocos × 15 linhas × 5 alternativas (90 posições; a prova usa as primeiras). Com 120 cartões reais de 2026 (20, 60 e 90 questões) a leitura das bolhas bateu 99,7% com a planilha de correção; as diferenças eram marcações fracas. `lerRespostas` existe só para conferência (teste): o oficial vem da planilha.
  - `desempenho-admin.html`: no envio dos cartões, lê a grade de cada página (`medir` → `melhorModelo` → `escolherGrade` → `serializar`), aceita a planilha .xlsx da correção (colunas Matrícula e Respostas) e pede série e trilha da prova (sugeridas pela turma do primeiro aluno: 1MED/1MIL → MED, 2EMA/6EFA → REG). Quadro "Gabaritos": um por bimestre, prova, série e trilha; cola-se o texto da coordenação (`Q.91: A`, uma por linha; `X`/"anulada"; `A/C`) ou a sequência de letras com a primeira questão.
  - `gabarito.js` (API): `lerGabarito` (formatos e recusas), validação de série/trilha/respostas/grades, `corrigir`. Rotas: `GET/POST /api/adm/desempenho/gabaritos`, `DELETE …/gabaritos/:id`; `POST …/documentos` aceita `serie`, `trilha`, `respostas` e `cartoes` (até 256 KB). `POST /api/portal/desempenho/paginas` devolve `cartao` (inicio, gabarito, respostas, paginas com a grade, resumo) só quando o documento tem grade e existe gabarito da série e trilha dele; senão `null` e o aluno vê a imagem como antes.
  - Banco (migração 0020): `desempenho_documentos` + `serie`, `trilha`, `respostas`, `cartoes`; tabela `desempenho_gabaritos` (única por ano, bimestre, prova, série, trilha). O encerramento do ano apaga os gabaritos; o backup inclui a tabela.
  - Apps Script `Desempenho.js`: `paginasDesempenho` repassa `cartao` depois de `cartaoDesempenho_` conferir a forma. Portal (`inscricoes/portal.js`): `cartaoValido` confere de novo e `desenharMascara` desenha numa camada SVG (`#visorMascara`) dentro de `#visorFolha`, que agora carrega as classes de zoom.
  - Testes: `teste-cartao.mjs` (cartão sintético limpo, torto e estragado; gabarito.js), `teste-desempenho.mjs`, `teste-desempenho-tela.mjs`, `teste-portal-desempenho.mjs`.
