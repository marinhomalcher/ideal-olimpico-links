-- Sessão presa ao portal (13/12/2026): 'atlas' (atlas.provasideal.com.br) ou 'olimpiadas' (idealolimpico.com.br).
-- Sessões antigas ficam sem portal e deixam de valer: todos fazem login de novo.
ALTER TABLE sessoes ADD COLUMN portal TEXT CHECK (portal IN ('atlas','olimpiadas'));
