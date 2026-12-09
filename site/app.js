// Monta os cartões a partir de produtos.js e acha o instalador mais novo no GitHub.
(function () {
  'use strict';

  // Contato: troque pelo e-mail da empresa quando houver domínio (ex.: contato@korvane.com.br).
  var CONTATO = '';

  var ICONES = {
    jarvis:
      '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="7" fill="currentColor"/><circle cx="24" cy="24" r="14" fill="none" stroke="currentColor" stroke-width="2" opacity=".6"/><circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".3" stroke-dasharray="4 5"/></svg>',
    zap:
      '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 5a19 19 0 0 0-16.4 28.6L5 43l9.7-2.5A19 19 0 1 0 24 5Z" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/><path d="M26 13 17 27h7l-2 9 9-14h-7l2-9Z" fill="currentColor"/></svg>',
    bola:
      '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="19" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="m24 15 8 6-3 9.5h-10L16 21l8-6Z" fill="currentColor"/><path d="M24 15V6M32 21l8.5-3M29 30.5l5 7.5M19 30.5l-5 7.5M16 21l-8.5-3" stroke="currentColor" stroke-width="2"/></svg>',
  };

  function esc(t) {
    return String(t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function cartao(p) {
    var disponivel = p.status === 'disponivel';
    var destaques = (p.destaques || [])
      .map(function (d) { return '<li>' + esc(d) + '</li>'; })
      .join('');
    var botao = disponivel
      ? '<a class="botao baixar" data-produto="' + esc(p.id) + '" href="#" aria-disabled="true">Preparando o download…</a>'
      : '<span class="botao desligado" aria-disabled="true">Em breve</span>';
    return (
      '<article class="produto' + (disponivel ? '' : ' em-breve') + '" id="produto-' + esc(p.id) + '" style="--cor:' + esc(p.cor) + '">' +
        '<div class="produto-topo">' +
          '<div class="produto-icone">' + (ICONES[p.icone] || '') + '</div>' +
          '<span class="etiqueta">' + (disponivel ? 'Disponível' : 'Em breve') + '</span>' +
        '</div>' +
        '<h3>' + esc(p.nome) + '</h3>' +
        '<p class="produto-resumo">' + esc(p.resumo) + '</p>' +
        '<p class="produto-desc">' + esc(p.descricao) + '</p>' +
        (destaques ? '<ul class="destaques">' + destaques + '</ul>' : '') +
        '<div class="produto-rodape">' +
          botao +
          '<span class="plataforma">' + esc(p.plataforma) + '<span class="versao" data-versao="' + esc(p.id) + '"></span></span>' +
        '</div>' +
        (p.aviso && disponivel ? '<p class="aviso">' + esc(p.aviso) + '</p>' : '') +
      '</article>'
    );
  }

  function liberar(botao, url, rotulo) {
    botao.href = url;
    botao.textContent = rotulo;
    botao.removeAttribute('aria-disabled');
  }

  function semLink(botao) {
    botao.removeAttribute('href');
    botao.textContent = 'Download em breve';
    botao.classList.add('desligado');
  }

  // Pergunta ao GitHub qual é a versão mais nova e aponta direto para o instalador.
  // Se a consulta falhar (limite da API, sem internet), cai na página de releases.
  function doGithub(p, botao) {
    var pagina = 'https://github.com/' + p.download.repo + '/releases/latest';
    fetch('https://api.github.com/repos/' + p.download.repo + '/releases/latest', {
      headers: { Accept: 'application/vnd.github+json' },
    })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (rel) {
        var arquivo = (rel.assets || []).filter(function (a) {
          return a.name.slice(-p.download.extensao.length) === p.download.extensao;
        })[0];
        if (!arquivo) throw new Error('sem instalador');
        var mb = Math.round(arquivo.size / 1048576);
        liberar(botao, arquivo.browser_download_url, 'Baixar para Windows');
        var v = document.querySelector('[data-versao="' + p.id + '"]');
        if (v) v.textContent = ' · ' + rel.tag_name + (mb ? ' · ' + mb + ' MB' : '');
      })
      .catch(function () { liberar(botao, pagina, 'Baixar para Windows'); });
  }

  var lista = document.getElementById('lista-produtos');
  var produtos = window.KORVANE_PRODUTOS || [];
  // Disponíveis primeiro, na ordem do catálogo.
  var ordenados = produtos.filter(function (p) { return p.status === 'disponivel'; })
    .concat(produtos.filter(function (p) { return p.status !== 'disponivel'; }));
  lista.innerHTML = ordenados.map(cartao).join('');

  produtos.forEach(function (p) {
    if (p.status !== 'disponivel') return;
    var botao = lista.querySelector('.baixar[data-produto="' + p.id + '"]');
    if (!botao) return;
    if (p.download && p.download.tipo === 'github') doGithub(p, botao);
    else if (p.download && p.download.url) liberar(botao, p.download.url, 'Baixar para Windows');
    else semLink(botao);
  });

  var contato = document.getElementById('link-contato');
  if (CONTATO) contato.href = 'mailto:' + CONTATO;
  else contato.closest('.contato').hidden = true;

  document.getElementById('ano').textContent = new Date().getFullYear();

  // Cartões aparecem ao rolar.
  if ('IntersectionObserver' in window) {
    var obs = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('visivel'); obs.unobserve(e.target); }
      });
    }, { threshold: 0.15 });
    document.querySelectorAll('.produto, .pilares article').forEach(function (el) { obs.observe(el); });
  } else {
    document.querySelectorAll('.produto, .pilares article').forEach(function (el) { el.classList.add('visivel'); });
  }
})();
