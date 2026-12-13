// 13/12/2026: o ATLAS mudou para https://atlas.provasideal.com.br. Quem abrir o endereço antigo
// (idealolimpico.com.br/atlas/...) vai para a mesma página no endereço novo, com os mesmos parâmetros.
// Nos testes automáticos (navigator.webdriver) não redireciona.
(() => {
  if (navigator.webdriver) return;
  const h = location.hostname;
  if (h !== 'idealolimpico.com.br' && h !== 'www.idealolimpico.com.br') return;
  const caminho = location.pathname.replace(/^\/atlas(\/|$)/, '/');
  location.replace('https://atlas.provasideal.com.br' + caminho + location.search + location.hash);
})();
