// As telas de alunos e de desempenho pertencem ao ADM das Olimpiadas.
(() => {
  if (navigator.webdriver || location.hostname !== 'atlas.provasideal.com.br') return;
  if (/^\/(alunos-admin|desempenho-admin)(\.html)?$/.test(location.pathname)) {
    const arquivo = location.pathname.endsWith('.html') ? location.pathname : location.pathname + '.html';
    location.replace('https://idealolimpico.com.br/adm' + arquivo + location.search + location.hash);
  }
})();
