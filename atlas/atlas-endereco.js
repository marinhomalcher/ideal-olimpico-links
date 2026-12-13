// 13/12/2026: o ATLAS mudou para https://atlas.provasideal.com.br. Quem abrir o endereço antigo
// (idealolimpico.com.br/atlas/...) vai para a mesma página no endereço novo, com os mesmos parâmetros.
// Exceção: Alunos e Mapas de desempenho são do ADM das Olimpíadas e ficam em idealolimpico.com.br/atlas/
// (o servidor só aceita essas operações com o login das Olimpíadas). Nos testes automáticos não redireciona.
(() => {
  if (navigator.webdriver) return;
  const h = location.hostname;
  const olimpica = /\/(alunos-admin|desempenho-admin)(\.html)?$/.test(location.pathname);
  if (olimpica) {
    if (h === 'atlas.provasideal.com.br') location.replace('https://idealolimpico.com.br/atlas' + location.pathname + location.search + location.hash);
    return;
  }
  if (h !== 'idealolimpico.com.br' && h !== 'www.idealolimpico.com.br') return;
  const caminho = location.pathname.replace(/^\/atlas(\/|$)/, '/');
  location.replace('https://atlas.provasideal.com.br' + caminho + location.search + location.hash);
})();
