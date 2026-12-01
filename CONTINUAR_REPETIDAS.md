# Continuar: repetidas com margem (parado em 01/12/2026, noite)

Branch local `claude/repetidas-com-margem` (worktree `ATLAS-C\worktrees\repetidas`), commit WIP. **Nada publicado, nada enviado ao GitHub.**
Mockup aprovado: `ATLAS-C\mockups-visual-novo\decisoes\repetidas.png`. Regra: memória `repetidas-margem-decisao`.

## Feito
- `_cloudflare/atlas-api/semelhanca.js` (regra; validada no banco real: 340 repetidas, 34 novas, 5 pares no banco).
- `migrations/0025_repetidas_margem.sql` + `schema.sql` v25 (colunas busca, suspeita_id, suspeita, repetida_de_id; tabela repetidas_ignoradas; backup inclui a tabela).
- `worker.js`: repetidasDe/preencherIndices/candidatosDe com margem em todos os envios (ADM, digitador, lote, grupos, professor);
  fila com `tem_repetida`, `suspeita`, `suspeita_codigo`, `repetida_de`; detalhe com `repetidas[0].dados` para comparar;
  decisão `descartar` com `repetida_de` (e-mail "envie outra"); rota `POST /api/supervisor/itens/:cod/nao-repetida {outra}`;
  apagar questão limpa duplas; desfazer descarte limpa repetida_de_id.

## Falta
1. Testes que mudam de propósito: `teste-textos` ("Texto II diferente" agora é repetida), `teste-grupos` (4 de 5 alternativas iguais agora é repetida),
   `teste-semdisciplina` (fixture `C()` com as mesmas 5 alternativas curtas + comandos curtos → ver por que vira repetida), `teste-lote` (tela).
2. Telas: `atlas/atlas-repetidas.js` (comparação lado a lado com grifo), `professor.html` (alerta + Minhas questões "Enviar outra questão"),
   `atlas-envio-simples.js`, `supervisor.html` (selo, comparação, "Descartar por repetição", "Não é repetida"), `admin-enviar-lote.html` (% e parecidas).
3. Teste novo `teste-repetidas.mjs` + teste da migração 0025 + "Schema 25" nas suítes listadas no CONTINUIDADE §2.
4. `nova-versao.py`, suíte completa, `importar-provas/semelhanca.py` igual ao JS (Levenshtein/trigramas), CONTINUIDADE.
5. Mostrar ao Marinho e só publicar com o "pode fazer".

Testes no Windows: `export NODE_PATH=C:/ATLAS/pw/node_modules ATLAS_TESTE_TMP="$(cygpath -m /tmp)/atlas-testes"`.
