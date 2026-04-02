// ============================================================
//  CONFIGURAÇÃO
//  Gere sua chave em: https://steamcommunity.com/dev/apikey
// ============================================================
const STEAM_API_KEY = 'Aqui_vai_sua_chave'; // <-- substitua pela sua chave de API Steam

// Proxy para contornar CORS da API Steam no browser
const PROXY = 'https://corsproxy.io/?';
// ============================================================
//  ESTADO DA APLICAÇÃO
// ============================================================
let todosJogos = [];      // lista completa (com duplicatas entre contas)
let ultimoSorteado = null;

// ============================================================
//  INICIALIZAÇÃO
// ============================================================
document.getElementById('btnSortear').addEventListener('click', sortear);
document.getElementById('btnNovo').addEventListener('click', sortearNovo);

// ============================================================
//  UTILITÁRIOS
// ============================================================

/**
 * Tenta identificar o tipo de entrada do usuário e retorna
 * { type: 'steamid' | 'vanity', value: string } ou null.
 */
function parsearEntrada(raw) {
  const s = raw.trim();

  // SteamID64 puro (17 dígitos)
  if (/^\d{17}$/.test(s)) return { type: 'steamid', value: s };

  // URL com /profiles/STEAMID64
  const mProfiles = s.match(/steamcommunity\.com\/profiles\/(\d{17})/);
  if (mProfiles) return { type: 'steamid', value: mProfiles[1] };

  // URL com /id/vanityname
  const mId = s.match(/steamcommunity\.com\/id\/([^\/\s?#]+)/);
  if (mId) return { type: 'vanity', value: mId[1] };

  // Texto livre sem barra — assume vanity se parecer um nome de usuário
  if (/^[a-zA-Z0-9_-]{2,32}$/.test(s) && !/^\d+$/.test(s)) {
    return { type: 'vanity', value: s };
  }

  return null;
}

/**
 * Faz chamada à API Steam passando pelo proxy.
 */
async function chamarAPI(url) {
  const proxyUrl = PROXY + encodeURIComponent(url);
  const resp = await fetch(proxyUrl);
  if (!resp.ok) throw new Error('Erro de rede');

  return await resp.json(); // <-- remove o JSON.parse
}
/**
 * Converte um vanity URL no SteamID64 correspondente.
 */
async function resolverVanity(vanity) {
  const url =
    `https://api.steampowered.com/ISteamUser/ResolveVanityURL/v0001/` +
    `?key=${STEAM_API_KEY}&vanityurl=${encodeURIComponent(vanity)}`;
  const data = await chamarAPI(url);
  if (data?.response?.steamid) return data.response.steamid;
  throw new Error(`Perfil não encontrado: "${vanity}"`);
}

/**
 * Busca a lista de jogos de um SteamID64.
 * Retorna um array de objetos de jogo.
 */
async function buscarJogos(steamId) {
  const url =
    `https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/` +
    `?key=${STEAM_API_KEY}&steamid=${steamId}` +
    `&include_appinfo=true&include_played_free_games=true&format=json`;
  const data = await chamarAPI(url);
  return data?.response?.games ?? [];
}

/**
 * Busca o nome de exibição (persona name) de um SteamID64.
 */
async function buscarNomeUsuario(steamId) {
  const url =
    `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v0002/` +
    `?key=${STEAM_API_KEY}&steamids=${steamId}`;
  const data = await chamarAPI(url);
  return data?.response?.players?.[0]?.personaname ?? steamId;
}

/**
 * Formata o tempo total de jogo (em minutos) em texto legível.
 */
function formatarTempo(minutos) {
  if (!minutos || minutos === 0) return 'Nunca jogado';
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  if (h === 0) return `${m} min jogados`;
  if (m === 0) return `${h}h jogadas`;
  return `${h}h ${m}min jogadas`;
}

// ============================================================
//  UI — HELPERS
// ============================================================

function setStatus(msg, isError = false) {
  const el = document.getElementById('status');
  el.textContent = msg;
  el.className = 'status-msg' + (isError ? ' error' : '');
}

function setLoading(ativo) {
  const btn     = document.getElementById('btnSortear');
  const spinner = document.getElementById('spinner');
  const btnText = document.getElementById('btnText');
  btn.disabled        = ativo;
  spinner.style.display = ativo ? 'block' : 'none';
  btnText.textContent = ativo ? 'Carregando...' : 'Sortear Jogo';
}

function adicionarPill(nome, jogos, tipo = 'ok') {
  const el = document.createElement('span');
  el.className = 'pill' + (tipo === 'error' ? ' pill-error' : '');
  if (tipo === 'ok') {
    el.innerHTML =
      `<span>✓</span> ${escapeHtml(nome)} <span class="pill-count">(${jogos} jogos)</span>`;
  } else {
    el.innerHTML = `<span>✕</span> ${escapeHtml(nome)}`;
  }
  document.getElementById('pills').appendChild(el);
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function exibirJogo(jogo) {
  const original = todosJogos.find(g => g.appid === jogo.appid);

  document.getElementById('gameName').textContent    = jogo.name || 'Jogo desconhecido';
  document.getElementById('gameOwner').textContent   = 'biblioteca de ' + (original?._owner ?? '?');
  document.getElementById('gamePlaytime').textContent = formatarTempo(jogo.playtime_forever);
  document.getElementById('gameLink').href           = `https://store.steampowered.com/app/${jogo.appid}`;

  // Capa oficial (capsule 184×69)
  const coverUrl =
    `https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/${jogo.appid}/capsule_184x69.jpg`;

  const coverWrap = document.getElementById('coverWrap');
  coverWrap.innerHTML = '';

  const img = document.createElement('img');
  img.className = 'game-cover';
  img.alt       = jogo.name || 'Capa do jogo';
  img.src       = coverUrl;

  const placeholder = document.createElement('div');
  placeholder.className = 'cover-placeholder';
  placeholder.textContent = '🎮';
  placeholder.style.display = 'none';

  img.addEventListener('error', () => {
    img.style.display = 'none';
    placeholder.style.display = 'flex';
  });

  coverWrap.appendChild(img);
  coverWrap.appendChild(placeholder);

  // Reinicia animação
  const card = document.getElementById('resultCard');
  card.style.animation = 'none';
  void card.offsetHeight; // reflow
  card.style.animation = '';
  card.classList.add('show');

  ultimoSorteado = jogo;
}

function sortearDaPool(pool) {
  if (pool.length === 0) return null;
  if (pool.length === 1) return pool[0];

  let escolhido;
  let tentativas = 0;
  do {
    escolhido = pool[Math.floor(Math.random() * pool.length)];
    tentativas++;
  } while (
    ultimoSorteado &&
    escolhido.appid === ultimoSorteado.appid &&
    tentativas < 30
  );
  return escolhido;
}

// ============================================================
//  AÇÃO PRINCIPAL — SORTEAR
// ============================================================
async function sortear() {
  const ids = ['acc1','acc2','acc3','acc4','acc5','acc6'];
  const entradas = ids
    .map(id => document.getElementById(id).value.trim())
    .filter(v => v !== '');

  // Validação mínima
  const acc1 = document.getElementById('acc1');
  if (!acc1.value.trim()) {
    acc1.classList.add('error');
    setStatus('Adicione pelo menos a Conta 1.', true);
    return;
  }
  acc1.classList.remove('error');

  // Verifica chave de API
  if (!STEAM_API_KEY || STEAM_API_KEY === 'SUA_CHAVE_AQUI') {
    setStatus('Configure sua chave de API Steam no arquivo app.js.', true);
    return;
  }

  setLoading(true);
  setStatus('Carregando bibliotecas...');
  document.getElementById('resultCard').classList.remove('show');
  document.getElementById('pills').innerHTML = '';
  todosJogos = [];

  let erros = 0;

  for (const raw of entradas) {
    const parsed = parsearEntrada(raw);
    if (!parsed) {
      setStatus(`Entrada inválida: "${raw}"`, true);
      adicionarPill(raw, 0, 'error');
      erros++;
      continue;
    }

    try {
      let steamId;
      if (parsed.type === 'vanity') {
        steamId = await resolverVanity(parsed.value);
      } else {
        steamId = parsed.value;
      }

      const [jogos, nome] = await Promise.all([
        buscarJogos(steamId),
        buscarNomeUsuario(steamId),
      ]);

      // Marca cada jogo com o dono
      const taggedJogos = jogos.map(g => ({ ...g, _owner: nome, _ownerSteamId: steamId }));
      todosJogos.push(...taggedJogos);
      adicionarPill(nome, jogos.length, 'ok');

    } catch (err) {
      console.error(err);
      adicionarPill(raw, 0, 'error');
      erros++;
    }
  }

  if (todosJogos.length === 0) {
    setStatus('Nenhum jogo encontrado. Verifique se os perfis são públicos.', true);
    setLoading(false);
    return;
  }

  // Deduplica: cada appid aparece uma vez no pool (preservando o dono da primeira ocorrência)
  const mapaJogos = new Map();
  for (const jogo of todosJogos) {
    if (!mapaJogos.has(jogo.appid)) {
      mapaJogos.set(jogo.appid, jogo);
    }
  }
  const pool = [...mapaJogos.values()];

  const escolhido = sortearDaPool(pool);
  exibirJogo(escolhido);

  const msg = `${pool.length} jogos únicos em ${entradas.length - erros} conta(s).`;
  setStatus(msg);
  setLoading(false);
}

// ============================================================
//  AÇÃO SECUNDÁRIA — SORTEAR OUTRO
// ============================================================
function sortearNovo() {
  if (todosJogos.length === 0) return;

  const mapaJogos = new Map();
  for (const jogo of todosJogos) {
    if (!mapaJogos.has(jogo.appid)) {
      mapaJogos.set(jogo.appid, jogo);
    }
  }
  const pool = [...mapaJogos.values()];
  const escolhido = sortearDaPool(pool);
  if (escolhido) exibirJogo(escolhido);
}