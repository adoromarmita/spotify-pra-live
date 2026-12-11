// A origem permitida aparece uma única vez, na política do próprio HTML.
const policy = document.querySelector('meta[http-equiv="Content-Security-Policy"]').content;
const origin = policy.match(/frame-src (https:\/\/[a-z0-9.-]+)/)[1];
const query = new URLSearchParams(location.search);
if (query.get('obs') === 'true') {
  const widget = new URL('/', origin);
  widget.searchParams.set('obs', 'true');
  widget.searchParams.set('tema', query.get('tema') || 'glass');
  // O fragmento nunca é enviado ao GitHub ou ao servidor como parte da URL.
  widget.hash = location.hash;
  const frame = document.createElement('iframe');
  frame.title = 'Faixa atual do Spotify';
  frame.referrerPolicy = 'no-referrer';
  frame.src = widget.href;
  document.body.append(frame);
} else {
  const note = document.createElement('p');
  note.textContent = 'Para configurar a fonte, abra o painel privado do seu Cloudflare Worker.';
  document.body.append(note);
}
