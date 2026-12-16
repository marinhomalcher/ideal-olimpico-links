// Redireciona www.atlas.provasideal.com.br para atlas.provasideal.com.br (mesmo caminho).
export default {
  fetch(req) {
    const u = new URL(req.url);
    return Response.redirect('https://atlas.provasideal.com.br' + u.pathname + u.search, 301);
  },
};
