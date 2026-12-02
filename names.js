const YAML_PATH = 'names.yaml';
const STORAGE_KEY = 'names_elo_state_v3';
const MAX_HISTORY = 100;

const ui = {
  progress: document.getElementById('progress'),
  gameScreen: document.getElementById('game-screen'),
  resultScreen: document.getElementById('result-screen'),
  errorScreen: document.getElementById('error-screen'),
  cardLeft: document.getElementById('card-left'),
  cardRight: document.getElementById('card-right'),
  rankingList: document.getElementById('ranking-list'),
  btnDraw: document.getElementById('btn-draw'),
  btnUndo: document.getElementById('btn-undo'),
  btnShowResults: document.getElementById('btn-show-results'),
  btnReset: document.getElementById('btn-reset'),
  btnBack: document.getElementById('btn-back'),
  btnRestart: document.getElementById('btn-restart'),
};

let namesMap = new Map();
let allIds = [];
let state = null;

// --- 1. Парсинг YAML ---
function parseNamesYaml(text) {
  const list = [];
  const lines = text.split(/\r?\n/);

  for (const line of lines) {
    const clean = line.replace(/#.*$/, '').trim();
    if (!clean || clean === 'names:') continue;

    const match = clean.match(/^(\d+)\s*:\s*(.+)$/);
    if (match) {
      const id = match[1];
      const name = match[2].trim().replace(/^["']|["']$/g, '');
      list.push({ id, name });
    }
  }
  return list;
}

// --- 2. Вспомогательные функции ---
function pairKey(idA, idB) {
  return idA < idB ? `${idA}:${idB}` : `${idB}:${idA}`;
}

// --- 3. Подбор следующей пары (швейцарская система) ---
function pickNextPair() {
  const played = new Set(state.playedPairs);

  const available = allIds.filter((id) =>
    allIds.some((other) => other !== id && !played.has(pairKey(id, other)))
  );

  if (available.length < 2) return null;

  const minMatches = Math.min(...available.map((id) => state.stats[id].matches));
  const leastPlayed = available.filter((id) => state.stats[id].matches === minMatches);
  const playerA = leastPlayed[Math.floor(Math.random() * leastPlayed.length)];

  const opponents = allIds.filter(
    (id) => id !== playerA && !played.has(pairKey(playerA, id))
  );

  const ratingA = state.stats[playerA].rating;
  opponents.sort((b1, b2) => {
    const score1 =
      Math.abs(state.stats[b1].rating - ratingA) +
      (state.stats[b1].matches - minMatches) * 40;
    const score2 =
      Math.abs(state.stats[b2].rating - ratingA) +
      (state.stats[b2].matches - minMatches) * 40;
    return score1 - score2;
  });

  const topCandidates = opponents.slice(0, Math.min(3, opponents.length));
  const playerB = topCandidates[Math.floor(Math.random() * topCandidates.length)];

  return Math.random() < 0.5 ? [playerA, playerB] : [playerB, playerA];
}

// --- 4. Расчёт рейтинга (адаптивный Эло с поддержкой ничьей) ---
function getKFactor(matches) {
  if (matches < 5) return 64;
  if (matches < 15) return 32;
  return 16;
}

function updateElo(leftId, rightId, outcome) {
  const left = state.stats[leftId];
  const right = state.stats[rightId];

  const expectedLeft = 1 / (1 + Math.pow(10, (right.rating - left.rating) / 400));
  const expectedRight = 1 - expectedLeft;

  const scoreLeft = outcome === 'left' ? 1 : outcome === 'draw' ? 0.5 : 0;
  const scoreRight = 1 - scoreLeft;

  left.rating += getKFactor(left.matches) * (scoreLeft - expectedLeft);
  right.rating += getKFactor(right.matches) * (scoreRight - expectedRight);

  left.matches += 1;
  right.matches += 1;

  if (outcome === 'left') {
    left.wins += 1;
  } else if (outcome === 'right') {
    right.wins += 1;
  } else {
    left.draws += 1;
    right.draws += 1;
  }
}

// --- 5. Оценка точности ---
function getAccuracyPercent() {
  const totalPossible = (allIds.length * (allIds.length - 1)) / 2;
  if (state.totalComparisons >= totalPossible) return 100;

  const avgMatches = (state.totalComparisons * 2) / allIds.length;
  const percent = (1 - Math.exp(-avgMatches / 6)) * 100;
  return Math.min(99, Math.round(percent));
}

// --- 6. Состояние и сохранение ---
function createNewState(signature) {
  const stats = {};
  for (const id of allIds) {
    stats[id] = { rating: 1500, matches: 0, wins: 0, draws: 0 };
  }

  state = {
    signature,
    stats,
    playedPairs: [],
    history: [],
    currentPair: null,
    totalComparisons: 0,
  };

  state.currentPair = pickNextPair();
  return state;
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function loadState(expectedSignature) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed.signature !== expectedSignature) return null;
    return parsed;
  } catch {
    return null;
  }
}

// --- 7. Отрисовка ---
function showScreen(screen) {
  ui.gameScreen.classList.add('hidden');
  ui.resultScreen.classList.add('hidden');
  ui.errorScreen.classList.add('hidden');
  screen.classList.remove('hidden');
}

function renderGame() {
  if (!state.currentPair) {
    renderResults();
    return;
  }

  const [leftId, rightId] = state.currentPair;
  ui.cardLeft.textContent = namesMap.get(leftId);
  ui.cardRight.textContent = namesMap.get(rightId);

  ui.btnUndo.disabled = state.history.length === 0;

  const accuracy = getAccuracyPercent();
  const round = Math.floor((state.totalComparisons * 2) / allIds.length) + 1;
  ui.progress.textContent = `Сравнений: ${state.totalComparisons} · Раунд ${round} · Точность ~${accuracy}%`;

  showScreen(ui.gameScreen);
}

function renderResults() {
  const isFinished = !state.currentPair;
  const accuracy = getAccuracyPercent();

  ui.progress.textContent = isFinished
    ? `Пройдены все возможные пары (${state.totalComparisons}) · Точность 100%`
    : `Сравнений: ${state.totalComparisons} · Ориентировочная точность ~${accuracy}%`;

  ui.btnBack.classList.toggle('hidden', isFinished);

  const ranking = allIds
    .map((id) => ({
      id,
      name: namesMap.get(id),
      ...state.stats[id],
    }))
    .sort((a, b) =>
      b.rating - a.rating ||
      b.wins - a.wins ||
      a.name.localeCompare(b.name, 'ru')
    );

  ui.rankingList.innerHTML = '';
  ranking.forEach((item, index) => {
    const li = document.createElement('li');

    const num = document.createElement('span');
    num.className = 'rank-num';
    num.textContent = String(index + 1);

    const main = document.createElement('span');
    main.className = 'rank-main';

    const name = document.createElement('span');
    name.className = 'rank-name';
    name.textContent = item.name;

    const drawsText = item.draws > 0 ? ` · ничьих ${item.draws}` : '';
    const meta = document.createElement('span');
    meta.className = 'rank-meta';
    meta.textContent = `побед ${item.wins}/${item.matches}${drawsText}`;

    main.append(name, meta);

    const rating = document.createElement('span');
    rating.className = 'rank-rating';
    rating.textContent = String(Math.round(item.rating));

    li.append(num, main, rating);
    ui.rankingList.appendChild(li);
  });

  showScreen(ui.resultScreen);
}

// --- 8. Выбор, отмена и сброс ---
function choose(outcome) {
  if (!state.currentPair) return;

  const [leftId, rightId] = state.currentPair;

  // Сохраняем снимок до хода для кнопки "Отменить"
  state.history.push({
    pair: [leftId, rightId],
    leftBefore: { ...state.stats[leftId] },
    rightBefore: { ...state.stats[rightId] },
  });
  if (state.history.length > MAX_HISTORY) {
    state.history.shift();
  }

  updateElo(leftId, rightId, outcome);
  state.playedPairs.push(pairKey(leftId, rightId));
  state.totalComparisons += 1;
  state.currentPair = pickNextPair();

  saveState();
  renderGame();
}

function undo() {
  if (state.history.length === 0) return;

  const last = state.history.pop();
  const [leftId, rightId] = last.pair;

  state.stats[leftId] = last.leftBefore;
  state.stats[rightId] = last.rightBefore;
  state.playedPairs.pop();
  state.totalComparisons -= 1;
  state.currentPair = last.pair;

  saveState();
  renderGame();
}

function resetGame(signature) {
  if (!confirm('Сбросить весь текущий прогресс и начать заново?')) return;
  state = createNewState(signature);
  saveState();
  renderGame();
}

// --- 9. Инициализация ---
async function init() {
  try {
    const response = await fetch(YAML_PATH);
    if (!response.ok) {
      throw new Error(`Не удалось загрузить ${YAML_PATH} (статус ${response.status})`);
    }

    const yamlText = await response.text();
    const namesList = parseNamesYaml(yamlText);

    if (namesList.length < 2) {
      throw new Error('В файле names.yaml должно быть минимум 2 имени.');
    }

    namesMap = new Map(namesList.map((item) => [item.id, item.name]));
    allIds = namesList.map((item) => item.id);
    const signature = namesList.map((item) => `${item.id}:${item.name}`).join('|');

    state = loadState(signature) || createNewState(signature);
    saveState();

    ui.cardLeft.addEventListener('click', () => choose('left'));
    ui.cardRight.addEventListener('click', () => choose('right'));
    ui.btnDraw.addEventListener('click', () => choose('draw'));
    ui.btnUndo.addEventListener('click', undo);

    document.addEventListener('keydown', (event) => {
      if (ui.gameScreen.classList.contains('hidden')) return;
      if (event.key === 'ArrowLeft') choose('left');
      if (event.key === 'ArrowRight') choose('right');
      if (event.key === 'ArrowDown') choose('draw');
      if (event.key === 'Backspace') undo();
    });

    ui.btnShowResults.addEventListener('click', renderResults);
    ui.btnBack.addEventListener('click', renderGame);
    ui.btnReset.addEventListener('click', () => resetGame(signature));
    ui.btnRestart.addEventListener('click', () => resetGame(signature));

    renderGame();
  } catch (err) {
    ui.progress.textContent = 'Ошибка';
    ui.errorScreen.textContent = err.message;
    showScreen(ui.errorScreen);
  }
}

init();